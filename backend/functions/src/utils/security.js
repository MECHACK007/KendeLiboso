/**
 * Utilitaires de sécurité partagés.
 * Centralise toute la logique sensible pour éviter la duplication
 * et faciliter les audits de sécurité (un seul fichier à revoir).
 */
const crypto = require('crypto');
const { db } = require('../admin');

/**
 * Vérifie la signature HMAC-SHA256 d'un webhook GitHub.
 * GitHub signe chaque payload avec le secret configuré sur le webhook.
 * Sans cette vérification, n'importe qui pourrait falsifier des commits.
 *
 * @param {Buffer|string} rawBody - Corps brut de la requête (PAS le JSON parsé)
 * @param {string} signatureHeader - Valeur du header "x-hub-signature-256"
 * @param {string} secret - Secret partagé configuré dans GitHub + Firebase config
 * @returns {boolean}
 */
function verifyGithubSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const sigBuffer = Buffer.from(signatureHeader);
  const expBuffer = Buffer.from(expected);

  // timingSafeEqual exige des buffers de même longueur, sinon il faut un check préalable
  if (sigBuffer.length !== expBuffer.length) return false;

  return crypto.timingSafeEqual(sigBuffer, expBuffer);
}

/**
 * Vérifie qu'un utilisateur est bien Admin (propriétaire) d'un projet.
 * Utilisé dans toutes les fonctions callable sensibles (création de tâche,
 * invitation, suppression, etc.) - défense en profondeur en plus des
 * règles Firestore.
 *
 * @param {string} uid
 * @param {string} projectId
 * @throws {Error} si l'utilisateur n'est pas admin du projet
 */
async function assertIsProjectAdmin(uid, projectId) {
  const snap = await db.collection('projects').doc(projectId).get();
  if (!snap.exists) {
    const err = new Error('Projet introuvable');
    err.code = 'not-found';
    throw err;
  }
  const project = snap.data();
  if (project.ownerId !== uid) {
    const err = new Error('Action réservée à l\'administrateur du projet');
    err.code = 'permission-denied';
    throw err;
  }
  return project;
}

/**
 * Vérifie qu'un utilisateur est membre (admin ou collaborateur) d'un projet.
 */
async function assertIsProjectMember(uid, projectId) {
  const snap = await db.collection('projects').doc(projectId).get();
  if (!snap.exists) {
    const err = new Error('Projet introuvable');
    err.code = 'not-found';
    throw err;
  }
  const project = snap.data();
  const isMember = project.ownerId === uid || (project.members || []).includes(uid);
  if (!isMember) {
    const err = new Error('Accès refusé : vous n\'êtes pas membre de ce projet');
    err.code = 'permission-denied';
    throw err;
  }
  return project;
}

/**
 * Sanitise une chaîne libre saisie par l'utilisateur (titres, descriptions,
 * messages d'invitation) avant stockage. Supprime les balises HTML/scripts
 * pour limiter le risque XSS si jamais le champ est un jour rendu sans
 * échappement côté client.
 *
 * @param {string} input
 * @param {number} maxLength
 */
function sanitizeText(input, maxLength = 2000) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<script[^>]*>.*?<\/script>/gis, '')
    .replace(/<[^>]+>/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Valide un format d'email simple côté serveur (la validation stricte
 * réelle se fait par Firebase Auth, ceci est un garde-fou avant écriture
 * Firestore, ex: pour les invitations).
 */
function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Génère un token d'invitation sécurisé (utilisé pour les liens Observateur
 * sans compte Firebase Auth requis).
 */
function generateSecureToken() {
  return crypto.randomBytes(24).toString('hex');
}

module.exports = {
  verifyGithubSignature,
  assertIsProjectAdmin,
  assertIsProjectMember,
  sanitizeText,
  isValidEmail,
  generateSecureToken,
};
