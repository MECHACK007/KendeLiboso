/**
 * Webhook GitHub — point d'entrée HTTP public mais strictement vérifié.
 *
 * SÉCURITÉ : cette fonction est la SEULE exposée publiquement sans
 * authentification Firebase (GitHub ne peut pas s'authentifier avec
 * un ID token Firebase). La sécurité repose donc entièrement sur :
 *   1. La vérification de signature HMAC (voir utils/security.js)
 *   2. La validation stricte du schéma du payload
 *   3. Le rate limiting par dépôt
 *
 * Flux : événement GitHub -> vérifie signature -> retrouve le projet lié ->
 * applique les règles de utils/githubRules.js -> écrit dans Firestore ->
 * le trigger onTaskWrite recalcule la montagne.
 */
const express = require('express');
const { db, FieldValue } = require('../admin');
const { verifyGithubSignature, sanitizeText } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');
const {
  branchOfPush,
  pushOutcome,
  pullRequestOutcome,
  ignoredMessage,
  trackedBranchOf,
} = require('../utils/githubRules');
const { buildMergeEvent, mergeEventId } = require('../utils/mergeEvent');
const { GITHUB_WEBHOOK_SECRET } = require('../config');

const app = express();

// IMPORTANT : on capture le corps BRUT (rawBody) car la vérification HMAC
// doit se faire sur les octets exacts envoyés par GitHub, pas sur le JSON
// re-sérialisé (qui peut différer par les espaces/ordre des clés).
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; }
}));

app.post('/', async (req, res) => {
  try {
    const signature = req.headers['x-hub-signature-256'];
    const event = req.headers['x-github-event'];
    const secret = GITHUB_WEBHOOK_SECRET.value();

    if (!secret) {
      console.error('GITHUB_WEBHOOK_SECRET non configuré côté serveur');
      return res.status(500).send('Server misconfigured');
    }

    // 1. Vérification de signature — rejet immédiat si invalide
    const isValid = verifyGithubSignature(req.rawBody, signature, secret);
    if (!isValid) {
      console.warn('Signature webhook GitHub invalide — requête rejetée');
      return res.status(401).send('Invalid signature');
    }

    const payload = req.body;
    const repoFullName = payload.repository?.full_name;
    if (!repoFullName) {
      return res.status(400).send('Payload invalide : repository manquant');
    }

    // 2. Rate limiting par dépôt (protège contre un repo compromis qui spam)
    // (« / » est interdit dans un identifiant de document Firestore)
    const allowed = await checkRateLimit(`github_webhook_${repoFullName.replace(/\//g, '__')}`, 60);
    if (!allowed) {
      return res.status(429).send('Trop de requêtes pour ce dépôt');
    }

    // 3. Résolution du projet KendeLiboso lié à ce dépôt GitHub : par
    //    l'identifiant numérique du dépôt (stable si le dépôt est renommé),
    //    sinon par son nom complet (liaisons faites avant l'écran GitHub).
    const projectDoc = await findLinkedProject(payload.repository);
    if (!projectDoc) {
      // Dépôt non lié à un projet — on ignore silencieusement (pas une erreur)
      return res.status(200).send('Repo non lié, événement ignoré');
    }

    const projectId = projectDoc.id;
    const project = projectDoc.data();

    // Montagne archivée par le chef : lecture seule, les fusions ne la font
    // plus monter (décision du 22 déc. 2026). Restaurée, elle repart.
    if (project.status === 'ARCHIVED') {
      return res.status(200).send('Projet archivé, événement ignoré');
    }

    // Seul le webhook créé par l'écran GitHub compte : un autre webhook du
    // même dépôt (même signé avec le même secret) est ignoré.
    const hookId = req.headers['x-github-hook-id'];
    if (project.githubRepo?.webhookId && hookId && String(hookId) !== String(project.githubRepo.webhookId)) {
      return res.status(200).send('Webhook non reconnu, événement ignoré');
    }

    // Compte GitHub du chef : lui seul fait monter la montagne.
    const chefGithubId = await chefGithubIdOf(project);
    const ctx = { projectId, project, chefGithubId };

    // 4. Traitement selon le type d'événement
    if (event === 'push') {
      await handlePushEvent(ctx, payload);
    } else if (event === 'pull_request') {
      await handlePullRequestEvent(ctx, payload);
    } else if (event === 'release') {
      await handleReleaseEvent(projectId, payload);
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('Erreur traitement webhook GitHub:', err);
    // On renvoie 200 même en erreur interne pour éviter que GitHub
    // désactive le webhook après trop d'échecs successifs (best practice)
    return res.status(200).send('Erreur traitée côté serveur');
  }
});

/** Projet lié au dépôt de l'événement, ou null. */
async function findLinkedProject(repository) {
  const projects = db.collection('projects');
  if (repository?.id) {
    const byId = await projects.where('githubRepo.repoId', '==', repository.id).limit(1).get();
    if (!byId.empty) return byId.docs[0];
  }
  if (repository?.full_name) {
    const byName = await projects.where('githubRepo.fullName', '==', repository.full_name).limit(1).get();
    // Un projet lié par identifiant à un AUTRE dépôt portant ce nom ne compte pas.
    const doc = byName.docs[0];
    if (doc && !(doc.data().githubRepo?.repoId && doc.data().githubRepo.repoId !== repository.id)) return doc;
  }
  return null;
}

/** Identifiant GitHub du chef (users/{ownerId}.githubId, posé par linkGithubAccount), ou null. */
async function chefGithubIdOf(project) {
  if (!project.ownerId) return null;
  const snap = await db.collection('users').doc(project.ownerId).get();
  return snap.exists ? (snap.data().githubId || null) : null;
}

/** Entrée d'activité quand GitHub a parlé mais que la montagne ne monte pas. */
async function logIgnored(projectId, reason, details) {
  const message = ignoredMessage(reason, details);
  if (!message) return;
  await db.collection('projects').doc(projectId).collection('activity').add({
    type: 'github_ignored',
    message,
    reason,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Traite un événement push : enregistre les commits, puis fait avancer les
 * tâches citées (#task-12). Branche de travail : En cours. Branche suivie
 * d'un projet solo, poussée par le chef : Terminée.
 */
async function handlePushEvent({ projectId, project, chefGithubId }, payload) {
  const branch = branchOfPush(payload);
  if (!branch) return; // tag ou branche supprimée

  const commits = payload.commits || [];
  const outcome = pushOutcome({ project, chefGithubId, payload });
  const batch = db.batch();
  const cited = new Map(); // numéro -> dernier commit qui le cite

  for (const commit of commits) {
    const message = sanitizeText(commit.message, 500);
    const taskNumbers = extractTaskNumbers(message);
    const taskRefs = taskNumbers.map(taskIdFor);

    const commitRef = db.collection('projects').doc(projectId)
      .collection('commits').doc(commit.id.substring(0, 12));

    batch.set(commitRef, {
      sha: commit.id.substring(0, 7),
      fullSha: commit.id,
      author: commit.author?.username || commit.author?.name || 'inconnu',
      authorEmail: commit.author?.email || null,
      message,
      url: commit.url,
      branch,
      // Identifiants des tâches citées (task_12 pour #task-12) : l'écran de
      // détail d'une tâche liste ses commits avec array-contains, et la
      // fusion d'une PR retrouve les tâches citées sur sa branche.
      linkedTaskRef: taskRefs[0] || null,
      linkedTaskRefs: taskRefs,
      createdAt: FieldValue.serverTimestamp(),
    });

    // Active l'activité projet (pour le feed temps réel du Dashboard)
    const activityRef = db.collection('projects').doc(projectId)
      .collection('activity').doc();
    batch.set(activityRef, {
      type: 'commit',
      author: commit.author?.username || 'inconnu',
      message: `a poussé un commit "${message.slice(0, 60)}"`,
      sha: commit.id.substring(0, 7),
      createdAt: FieldValue.serverTimestamp(),
    });

    for (const n of taskNumbers) cited.set(n, commit);
  }

  await batch.commit();

  const completed = [];
  for (const [n, commit] of cited) {
    const done = await tryAdvanceTaskStatus(projectId, n, outcome.status, {
      commit,
      doneBy: outcome.status === 'DONE'
        ? { kind: 'push', branch, sha: commit.id.substring(0, 7), url: commit.url, githubLogin: payload.sender?.login || null }
        : null,
    });
    if (done) completed.push(done);
  }

  // Push direct du chef en solo : même fenêtre qu'après une fusion.
  if (completed.length > 0) {
    const head = payload.head_commit || commits[commits.length - 1] || {};
    await recordMergeEvent(projectId, 'push', completed, {
      branch,
      sha: head.id ? head.id.substring(0, 7) : null,
      url: head.url || null,
      githubLogin: payload.sender?.login || null,
    });
  }

  if (cited.size > 0 && outcome.ignored) {
    await logIgnored(projectId, outcome.ignored, { who: payload.sender?.login, branch });
  }
}

/**
 * Traite l'ouverture et la fermeture d'une Pull Request.
 * Tâches visées : celles citées dans le titre ou la description, et à la
 * fusion, aussi celles citées par les commits déjà reçus sur sa branche.
 */
async function handlePullRequestEvent({ projectId, project, chefGithubId }, payload) {
  const pr = payload.pull_request;
  if (!pr) return;

  const outcome = pullRequestOutcome({ project, chefGithubId, payload });
  const numbers = new Set(extractTaskNumbers(`${pr.title || ''} ${pr.body || ''}`));

  if (payload.action === 'closed' && pr.merged) {
    const sameRepo = !pr.head?.repo?.id || pr.head.repo.id === payload.repository?.id;
    if (sameRepo && pr.head?.ref) {
      for (const n of await taskNumbersOnBranch(projectId, pr.head.ref)) numbers.add(n);
    }
  }

  if (numbers.size === 0) return;

  if (outcome.ignored) {
    await logIgnored(projectId, outcome.ignored, {
      who: pr.merged_by?.login,
      branch: trackedBranchOf(project),
      prNumber: pr.number,
    });
  }
  if (!outcome.status) return;

  const doneBy = outcome.status === 'DONE'
    ? { kind: 'merge', prNumber: pr.number, url: pr.html_url, branch: pr.base?.ref, githubLogin: pr.merged_by?.login || null }
    : null;

  const completed = [];
  for (const n of numbers) {
    const done = await tryAdvanceTaskStatus(projectId, n, outcome.status, { commit: null, doneBy });
    if (done) completed.push(done);
  }

  if (completed.length > 0) {
    await recordMergeEvent(projectId, 'merge', completed, {
      prNumber: pr.number,
      url: pr.html_url,
      branch: pr.base?.ref,
      githubLogin: pr.merged_by?.login || null,
    });
  }

  if (outcome.status === 'DONE') {
    await db.collection('projects').doc(projectId).collection('activity').add({
      type: 'merge',
      message: `PR #${pr.number} fusionnée dans ${pr.base?.ref} par le chef : ${numbers.size} tâche${numbers.size > 1 ? 's' : ''} terminée${numbers.size > 1 ? 's' : ''}`,
      url: pr.html_url,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
}

/** Plafond de tâches qu'une seule fusion peut terminer. */
const MAX_TASKS_PER_MERGE = 50;

/** Numéros des tâches citées par les commits reçus sur une branche. */
async function taskNumbersOnBranch(projectId, branch) {
  const snap = await db.collection('projects').doc(projectId)
    .collection('commits')
    .where('branch', '==', branch)
    .limit(200)
    .get();
  const numbers = new Set();
  for (const d of snap.docs) {
    for (const ref of d.data().linkedTaskRefs || []) {
      const n = parseInt(String(ref).replace('task_', ''), 10);
      if (n >= 1) numbers.add(n);
      if (numbers.size >= MAX_TASKS_PER_MERGE) return [...numbers];
    }
  }
  return [...numbers];
}

/**
 * Traite la publication d'une release GitHub — fait avancer le jalon
 * correspondant si son nom correspond au tag (convention : tag = milestone order).
 */
async function handleReleaseEvent(projectId, payload) {
  if (payload.action !== 'published') return;

  await db.collection('projects').doc(projectId)
    .collection('activity').add({
      type: 'release',
      message: `Release publiée : ${payload.release.tag_name}`,
      url: payload.release.html_url,
      createdAt: FieldValue.serverTimestamp(),
    });
}

/**
 * Numéros courts cités dans un message : « Fix #task-12 et #task-7 » -> [12, 7].
 * Les zéros de tête sont ignorés (#task-012 = #task-12). 5 tâches au plus par
 * message, pour qu'un commit ne puisse pas balayer tout un projet.
 * Pattern configurable par projet à terme (project.githubRepo.taskRefPattern).
 */
const MAX_TASKS_PER_MESSAGE = 5;

function extractTaskNumbers(text) {
  const numbers = new Set();
  for (const match of String(text || '').matchAll(/#task-(\d{1,9})\b/gi)) {
    const n = parseInt(match[1], 10);
    if (n >= 1) numbers.add(n);
    if (numbers.size >= MAX_TASKS_PER_MESSAGE) break;
  }
  return [...numbers];
}

/** Identifiant Firestore d'une tâche : le compteur du projet donne task_<numéro>. */
function taskIdFor(n) {
  return `task_${n}`;
}

/**
 * Retrouve une tâche par son numéro court : d'abord le document task_<n>
 * (cas normal, créé avec le compteur), sinon une requête sur le champ number.
 */
async function findTaskByNumber(projectId, n) {
  const tasks = db.collection('projects').doc(projectId).collection('tasks');
  const direct = await tasks.doc(taskIdFor(n)).get();
  if (direct.exists) return direct;
  const snap = await tasks.where('number', '==', n).limit(1).get();
  return snap.empty ? null : snap.docs[0];
}

/**
 * Écrit projects/{id}/merges/{auto} pour la fenêtre après fusion de la page
 * Montagne : tâches terminées par cet événement, progression avant/après,
 * camps franchis. Les compteurs sont relus ici (le trigger onTaskWrite
 * recalcule le projet en parallèle, on ne l'attend pas).
 */
async function recordMergeEvent(projectId, kind, completed, source) {
  const projectRef = db.collection('projects').doc(projectId);
  const tasks = projectRef.collection('tasks');
  const [totalSnap, doneSnap, milestonesSnap] = await Promise.all([
    tasks.count().get(),
    tasks.where('status', '==', 'DONE').count().get(),
    projectRef.collection('milestones').get(),
  ]);
  const total = totalSnap.data().count;
  const done = doneSnap.data().count;

  const event = buildMergeEvent({
    kind,
    completed,
    before: { done: Math.max(0, done - completed.length), total },
    after: { done, total },
    milestones: milestonesSnap.docs.map((d) => d.data()),
    source,
  });
  if (!event) return;

  // Identifiant stable (une PR fusionnée ne se rouvre pas, un commit est
  // unique) : si GitHub livre deux fois le même événement, create() échoue
  // sur le second et la fenêtre n'apparaît qu'une fois.
  const id = mergeEventId(event) || undefined;
  const ref = id ? projectRef.collection('merges').doc(id) : projectRef.collection('merges').doc();
  try {
    await ref.create({ ...event, createdAt: FieldValue.serverTimestamp() });
  } catch (err) {
    if (err?.code !== 6) throw err; // 6 = ALREADY_EXISTS : déjà enregistré
  }
}

/**
 * Met à jour le statut d'une tâche si elle existe, sans jamais faire
 * régresser un statut déjà plus avancé (ex: ne repasse pas DONE -> IN_PROGRESS).
 * Renvoie la tâche (id, numéro, titre, assignés) si elle vient de passer à
 * Terminée, sinon null.
 */
const STATUS_ORDER = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

async function tryAdvanceTaskStatus(projectId, taskNumber, newStatus, { commit = null, doneBy = null } = {}) {
  if (!newStatus) return null;
  const taskSnap = await findTaskByNumber(projectId, taskNumber);
  if (!taskSnap) return null;
  const taskRef = taskSnap.ref;

  const current = taskSnap.data().status || 'TODO';
  const currentIdx = STATUS_ORDER.indexOf(current);
  const newIdx = STATUS_ORDER.indexOf(newStatus);

  if (newIdx <= currentIdx) return null; // pas de régression

  const update = {
    status: newStatus,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (commit) update.lastGithubSync = { sha: commit.id.substring(0, 7), url: commit.url };
  if (newStatus === 'DONE') {
    update.doneBy = doneBy;
    update.doneAt = FieldValue.serverTimestamp();
  }
  await taskRef.update(update);
  // Le recalcul de la progression globale du projet est géré par le
  // trigger Firestore onTaskWrite (voir triggers/tasks.js)
  if (newStatus !== 'DONE') return null;
  const data = taskSnap.data();
  return {
    id: taskSnap.id,
    number: Number(data.number) || taskNumber,
    title: data.title || '',
    assignedTo: data.assignedTo || [],
  };
}

module.exports = { app };
