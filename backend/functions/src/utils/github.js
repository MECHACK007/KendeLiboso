/**
 * Appels à l'API REST GitHub au nom d'un utilisateur, avec son token
 * déchiffré côté serveur (jamais renvoyé au client).
 *
 * Partagé par l'écran GitHub : liste des dépôts, des branches, création
 * du webhook et changement de la branche suivie.
 */
const functions = require('firebase-functions');
const { db } = require('../admin');
const { decryptToken } = require('../http/linkGithubAccount');
const { DEFAULT_TRACKED_BRANCH } = require('./githubRules');
const { GITHUB_WEBHOOK_URL } = require('../config');

const API = 'https://api.github.com';

/**
 * Nom de dépôt, de propriétaire ou de branche acceptable : pas d'espace, pas
 * de « .. », rien qui puisse sortir du chemin d'URL de l'API GitHub.
 */
function isSafeOwnerOrRepo(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(value) && !value.includes('..');
}

function isSafeBranch(value) {
  return typeof value === 'string' &&
    value.length >= 1 && value.length <= 250 &&
    !/[\s~^:?*[\\]/.test(value) &&
    !value.includes('..') && !value.startsWith('/') && !value.endsWith('/') &&
    !value.startsWith('-') && !value.endsWith('.lock');
}

/** Token GitHub de l'utilisateur, ou erreur « compte à reconnecter ». */
async function getUserGithubToken(uid) {
  const snap = await db.collection('_secrets').doc(uid).get();
  const encrypted = snap.exists ? snap.data().githubEncryptedToken : null;
  if (!encrypted) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Compte GitHub non lié. Connecte ton compte GitHub d\'abord.',
      { reason: 'github-token-missing' }
    );
  }
  return decryptToken(encrypted);
}

/**
 * Appel à l'API GitHub. Traduit les réponses d'erreur en HttpsError lisibles
 * par l'écran (le token expiré ou révoqué demande une reconnexion).
 */
async function githubRequest(token, path, { method = 'GET', body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (response.status === 204) return null;
  if (response.ok) return response.json();

  const text = await response.text();
  console.error(`GitHub ${method} ${path} -> ${response.status}: ${text.slice(0, 500)}`);

  if (response.status === 401) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Ton accès GitHub a expiré. Reconnecte ton compte GitHub.',
      { reason: 'github-token-invalid' }
    );
  }
  if (response.status === 404) {
    throw new functions.https.HttpsError('not-found', 'Introuvable sur GitHub, ou accès refusé.');
  }
  if (response.status === 403) {
    throw new functions.https.HttpsError('permission-denied', 'GitHub refuse cette action pour ton compte.');
  }
  throw new functions.https.HttpsError('internal', 'GitHub a renvoyé une erreur. Réessaie dans un instant.');
}

/** Toutes les pages d'une liste GitHub, jusqu'à maxPages × 100 éléments. */
async function githubList(token, path, maxPages = 3) {
  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const items = await githubRequest(token, `${path}${sep}per_page=100&page=${page}`);
    if (!Array.isArray(items)) break;
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

/** URL publique de la fonction githubWebhook. */
function webhookUrl() {
  return GITHUB_WEBHOOK_URL.value()
    || `https://us-central1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/githubWebhook`;
}

module.exports = {
  DEFAULT_TRACKED_BRANCH,
  isSafeOwnerOrRepo,
  isSafeBranch,
  getUserGithubToken,
  githubRequest,
  githubList,
  webhookUrl,
};
