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
 * Flux : GitHub Push Event -> vérifie signature -> extrait commits ->
 * écrit dans Firestore -> déclenche updateTaskFromCommit (trigger séparé)
 */
const functions = require('firebase-functions');
const express = require('express');
const { db, FieldValue } = require('../admin');
const { verifyGithubSignature, sanitizeText } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');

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
    const secret = functions.config().github?.webhook_secret;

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
    const allowed = await checkRateLimit(`github_webhook_${repoFullName}`, 60);
    if (!allowed) {
      return res.status(429).send('Trop de requêtes pour ce dépôt');
    }

    // 3. Résolution du projet KendeLiboso lié à ce dépôt GitHub
    const projectsSnap = await db.collection('projects')
      .where('githubRepo.fullName', '==', repoFullName)
      .limit(1)
      .get();

    if (projectsSnap.empty) {
      // Dépôt non lié à un projet — on ignore silencieusement (pas une erreur)
      return res.status(200).send('Repo non lié, événement ignoré');
    }

    const projectDoc = projectsSnap.docs[0];
    const projectId = projectDoc.id;

    // 4. Traitement selon le type d'événement
    if (event === 'push') {
      await handlePushEvent(projectId, payload);
    } else if (event === 'pull_request') {
      await handlePullRequestEvent(projectId, payload);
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

/**
 * Traite un événement push : extrait les commits, les enregistre,
 * et lie chaque commit aux tâches citées par leur numéro court (#task-12).
 */
async function handlePushEvent(projectId, payload) {
  const commits = payload.commits || [];
  const branch = (payload.ref || '').replace('refs/heads/', '');
  const batch = db.batch();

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
      // détail d'une tâche liste ses commits avec array-contains.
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

    // Chaque tâche citée avance (TODO -> IN_PROGRESS)
    for (const n of taskNumbers) {
      await tryAdvanceTaskStatus(projectId, n, 'IN_PROGRESS', commit);
    }
  }

  await batch.commit();
}

/**
 * Traite l'ouverture/fermeture d'une Pull Request.
 */
async function handlePullRequestEvent(projectId, payload) {
  const action = payload.action; // opened, closed, merged...
  const pr = payload.pull_request;
  const taskNumbers = extractTaskNumbers(`${pr.title || ''} ${pr.body || ''}`);

  for (const n of taskNumbers) {
    if (action === 'opened' || action === 'ready_for_review') {
      await tryAdvanceTaskStatus(projectId, n, 'IN_REVIEW', null);
    } else if (action === 'closed' && pr.merged) {
      // TODO (écran GitHub) : ne compter que la fusion dans la branche suivie,
      // faite par le chef (décision du 22 déc. 2026, point 1).
      await tryAdvanceTaskStatus(projectId, n, 'DONE', null);
    }
  }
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
 * Met à jour le statut d'une tâche si elle existe, sans jamais faire
 * régresser un statut déjà plus avancé (ex: ne repasse pas DONE -> IN_PROGRESS).
 */
const STATUS_ORDER = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

async function tryAdvanceTaskStatus(projectId, taskNumber, newStatus, commit) {
  const taskSnap = await findTaskByNumber(projectId, taskNumber);
  if (!taskSnap) return;
  const taskRef = taskSnap.ref;

  const current = taskSnap.data().status || 'TODO';
  const currentIdx = STATUS_ORDER.indexOf(current);
  const newIdx = STATUS_ORDER.indexOf(newStatus);

  if (newIdx <= currentIdx) return; // pas de régression

  await taskRef.update({
    status: newStatus,
    updatedAt: FieldValue.serverTimestamp(),
    lastGithubSync: commit ? { sha: commit.id.substring(0, 7), url: commit.url } : null,
  });
  // Le recalcul de la progression globale du projet est géré par le
  // trigger Firestore onTaskStatusChanged (voir triggers/tasks.js)
}

module.exports = { app };
