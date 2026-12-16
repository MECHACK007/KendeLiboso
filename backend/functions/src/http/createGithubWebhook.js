/**
 * Crée automatiquement le webhook GitHub sur le dépôt choisi par l'utilisateur,
 * lors de la liaison projet <-> repo (Onboarding, étape 2).
 *
 * Utilise le token GitHub déchiffré de l'utilisateur (scope "repo" requis)
 * pour appeler l'API GitHub REST en son nom.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { assertIsProjectAdmin } = require('../utils/security');
const { decryptToken } = require('./linkGithubAccount');

exports.createGithubWebhook = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise');
  }

  const { projectId, owner, repo } = data;
  if (!projectId || !owner || !repo) {
    throw new functions.https.HttpsError('invalid-argument', 'Paramètres manquants');
  }

  await assertIsProjectAdmin(context.auth.uid, projectId).catch((err) => {
    throw new functions.https.HttpsError('permission-denied', err.message);
  });

  // Récupération du token GitHub chiffré de l'utilisateur
  const secretSnap = await db.collection('_secrets').doc(context.auth.uid).get();
  if (!secretSnap.exists || !secretSnap.data().githubEncryptedToken) {
    throw new functions.https.HttpsError(
      'failed-precondition',
      'Compte GitHub non lié. Connectez-vous avec GitHub d\'abord.'
    );
  }

  const githubToken = await decryptToken(secretSnap.data().githubEncryptedToken);
  const webhookSecret = functions.config().github?.webhook_secret;
  const functionUrl = functions.config().github?.webhook_url
    || `https://us-central1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/githubWebhook`;

  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/hooks`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${githubToken}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'web',
      active: true,
      events: ['push', 'pull_request', 'release'],
      config: {
        url: functionUrl,
        content_type: 'json',
        secret: webhookSecret,
      },
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    console.error('Erreur création webhook GitHub:', errBody);
    throw new functions.https.HttpsError('internal', 'Impossible de créer le webhook sur GitHub');
  }

  const webhookData = await response.json();

  await db.collection('projects').doc(projectId).update({
    githubRepo: {
      owner,
      name: repo,
      fullName: `${owner}/${repo}`,
      webhookId: webhookData.id,
      defaultBranch: 'main',
      taskRefPattern: '#task-',
      linkedAt: FieldValue.serverTimestamp(),
    },
  });

  return { success: true, webhookId: webhookData.id };
});
