/**
 * Liaison sécurisée d'un compte GitHub à un utilisateur KendeLiboso.
 *
 * SÉCURITÉ CRITIQUE : le token d'accès GitHub n'est JAMAIS stocké en clair
 * dans Firestore, et n'est JAMAIS renvoyé au client après son enregistrement.
 * Il est chiffré avec une clé gérée par Cloud KMS avant écriture.
 *
 * Le frontend appelle cette fonction juste après signInWithPopup(githubProvider),
 * en lui passant le token obtenu côté client (qui ne doit pas être persisté
 * côté client au-delà de cet appel).
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');

// Client KMS créé à la première utilisation : charger @google-cloud/kms prend
// plusieurs secondes et ralentirait le démarrage de TOUTES les fonctions
// (l'émulateur abandonne au-delà de 10 s).
let kmsClient;
function getKmsClient() {
  if (!kmsClient) {
    const { KeyManagementServiceClient } = require('@google-cloud/kms');
    kmsClient = new KeyManagementServiceClient();
  }
  return kmsClient;
}

// Paramètre KMS_KEY_NAME (voir src/config.js et README section KMS), lu à l'appel.
const { KMS_KEY_NAME } = require('../config');

exports.linkGithubAccount = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise');
  }

  const { githubAccessToken, githubUsername, githubId, githubAvatarUrl } = data;

  if (!githubAccessToken || typeof githubAccessToken !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'Token GitHub manquant');
  }
  if (!githubUsername || !githubId) {
    throw new functions.https.HttpsError('invalid-argument', 'Informations GitHub incomplètes');
  }

  let encryptedToken;
  try {
    encryptedToken = await encryptToken(githubAccessToken);
  } catch (err) {
    console.error('Erreur chiffrement token GitHub:', err);
    throw new functions.https.HttpsError('internal', 'Erreur lors de la sécurisation du token');
  }

  // Stocké dans une collection séparée, JAMAIS lisible par les règles
  // Firestore côté client (voir firestore.rules : _secrets est interdit en lecture)
  await db.collection('_secrets').doc(context.auth.uid).set({
    githubEncryptedToken: encryptedToken,
    updatedAt: FieldValue.serverTimestamp(),
  });

  // Les métadonnées NON sensibles peuvent être lisibles normalement
  await db.collection('users').doc(context.auth.uid).set({
    githubId,
    githubUsername,
    githubAvatarUrl: githubAvatarUrl || null,
    githubLinkedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  return { success: true };
});

/**
 * Chiffre le token via Cloud KMS (enveloppe simple, suffisant pour ce cas
 * d'usage). En production, envisager un chiffrement enveloppe complet
 * avec DEK locale si le volume de tokens devient important.
 */
function kmsKeyName() {
  const name = KMS_KEY_NAME.value();
  if (!name) {
    throw new Error('KMS_KEY_NAME non configuré — voir README section sécurité');
  }
  return name;
}

async function encryptToken(plaintext) {
  const [result] = await getKmsClient().encrypt({
    name: kmsKeyName(),
    plaintext: Buffer.from(plaintext).toString('base64'),
  });
  return result.ciphertext.toString('base64');
}

/**
 * Déchiffre un token GitHub stocké — utilisé UNIQUEMENT côté serveur
 * (ex: pour appeler l'API GitHub en arrière-plan, jamais exposé au client).
 */
async function decryptToken(ciphertextBase64) {
  const [result] = await getKmsClient().decrypt({
    name: kmsKeyName(),
    ciphertext: Buffer.from(ciphertextBase64, 'base64'),
  });
  return Buffer.from(result.plaintext.toString(), 'base64').toString('utf-8');
}

module.exports.decryptToken = decryptToken;
