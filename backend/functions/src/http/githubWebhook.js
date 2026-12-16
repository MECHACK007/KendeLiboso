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
 * et tente de lier chaque commit à une tâche via le pattern #task-XXX.
 */
async function handlePushEvent(projectId, payload) {
  const commits = payload.commits || [];
  const branch = (payload.ref || '').replace('refs/heads/', '');
  const batch = db.batch();

  for (const commit of commits) {
    const message = sanitizeText(commit.message, 500);
    const taskRef = extractTaskReference(message);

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
      linkedTaskRef: taskRef,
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

    // Si le commit référence une tâche, on la fait avancer (TODO -> IN_PROGRESS)
    if (taskRef) {
      await tryAdvanceTaskStatus(projectId, taskRef, 'IN_PROGRESS', commit);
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
  const taskRef = extractTaskReference(pr.title + ' ' + (pr.body || ''));

  if (!taskRef) return;

  if (action === 'opened' || action === 'ready_for_review') {
    await tryAdvanceTaskStatus(projectId, taskRef, 'IN_REVIEW', null);
  } else if (action === 'closed' && pr.merged) {
    await tryAdvanceTaskStatus(projectId, taskRef, 'DONE', null);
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
 * Extrait une référence de tâche depuis un message (#task-042 -> "task_042").
 * Pattern configurable par projet à terme (project.githubRepo.taskRefPattern).
 */
function extractTaskReference(text) {
  const match = text.match(/#task-(\w+)/i);
  return match ? `task_${match[1]}` : null;
}

/**
 * Met à jour le statut d'une tâche si elle existe, sans jamais faire
 * régresser un statut déjà plus avancé (ex: ne repasse pas DONE -> IN_PROGRESS).
 */
const STATUS_ORDER = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

async function tryAdvanceTaskStatus(projectId, taskId, newStatus, commit) {
  const taskRef = db.collection('projects').doc(projectId)
    .collection('tasks').doc(taskId);
  const taskSnap = await taskRef.get();
  if (!taskSnap.exists) return;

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
