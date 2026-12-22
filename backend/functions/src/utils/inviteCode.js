/**
 * Code d'invitation — décisions du 22 décembre 2026.
 *
 * Rejoindre une montagne demande le lien reçu par e-mail ET un code à usage
 * unique, valable 30 minutes, limité à 5 essais. Après 5 essais faux, le code
 * est bloqué : il faut un nouveau code (renvoyé par le chef, ou demandé par
 * la personne invitée elle-même).
 *
 * Fonctions pures (seulement `crypto`), testées sans dépendance :
 *   node --test test/
 */
const crypto = require('crypto');

/** Sans 0/O, 1/I/L : rien qui se confonde à la lecture d'un e-mail sur téléphone. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODE_TTL_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;
/** Le lien reste valable 7 jours ; chaque nouveau code le prolonge. */
const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Codes envoyés au plus pour une invitation (le premier + les renvois). */
const MAX_CODES = 8;
/** Délai minimal entre deux envois de code pour une même invitation. */
const RESEND_DELAY_MS = 60 * 1000;

/** Code tiré au hasard, sans biais (crypto.randomInt). */
function generateCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/** « k7m-4qx », « K7M 4QX » → « K7M4QX ». */
function normalizeCode(input) {
  if (typeof input !== 'string') return '';
  return input.toUpperCase().replace(/[\s\-_.]/g, '').slice(0, 32);
}

/** Forme lisible dans l'e-mail : « K7M-4QX ». */
function formatCode(code) {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

function isWellFormedCode(code) {
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/** Seule l'empreinte du code est stockée, jamais le code lui-même. */
function hashCode(code, salt) {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function codeMatches(input, salt, expectedHash) {
  const code = normalizeCode(input);
  if (!isWellFormedCode(code) || typeof expectedHash !== 'string') return false;
  const a = Buffer.from(hashCode(code, salt), 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Comparaison d'adresses insensible à la casse (Amina@Mail.com = amina@mail.com). */
function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function sameEmail(a, b) {
  const x = normalizeEmail(a);
  return x !== '' && x === normalizeEmail(b);
}

/** « amina.mbemba@gmail.com » → « am•••@gmail.com » : assez pour se reconnaître. */
function maskEmail(email) {
  const [local, domain] = normalizeEmail(email).split('@');
  if (!local || !domain) return '';
  return `${local.slice(0, Math.min(2, local.length))}•••@${domain}`;
}

/**
 * Décide du sort d'un code saisi.
 *
 * @param {object} p
 * @param {{codeHash:string, codeSalt:string, attempts?:number, codeExpiresAt:number}|null} p.secret
 * @param {string} p.input  code saisi
 * @param {number} p.now
 * @returns {{ result: 'ok'|'wrong'|'locked'|'expired'|'no-code'|'malformed', attempts: number, attemptsLeft: number }}
 *   attempts : nombre d'essais faux APRÈS cette saisie (à enregistrer).
 */
function checkCode({ secret, input, now }) {
  if (!secret || !secret.codeHash) return { result: 'no-code', attempts: 0, attemptsLeft: 0 };
  const used = secret.attempts || 0;
  if (used >= MAX_ATTEMPTS) return { result: 'locked', attempts: used, attemptsLeft: 0 };
  if (now > secret.codeExpiresAt) return { result: 'expired', attempts: used, attemptsLeft: MAX_ATTEMPTS - used };

  // Une saisie qui ne peut pas être un code (trop courte, caractère inconnu)
  // ne coûte pas d'essai : c'est une faute de frappe, pas une tentative.
  if (!isWellFormedCode(normalizeCode(input))) {
    return { result: 'malformed', attempts: used, attemptsLeft: MAX_ATTEMPTS - used };
  }
  if (codeMatches(input, secret.codeSalt, secret.codeHash)) {
    return { result: 'ok', attempts: used, attemptsLeft: MAX_ATTEMPTS - used };
  }
  const attempts = used + 1;
  return {
    result: attempts >= MAX_ATTEMPTS ? 'locked' : 'wrong',
    attempts,
    attemptsLeft: MAX_ATTEMPTS - attempts,
  };
}

/**
 * Peut-on envoyer un nouveau code pour cette invitation ?
 * @returns {null | 'too-soon' | 'too-many'}
 */
function resendBlocker(invite, now) {
  if ((invite.codesSent || 0) >= MAX_CODES) return 'too-many';
  if (invite.lastSentAt && now - invite.lastSentAt < RESEND_DELAY_MS) return 'too-soon';
  return null;
}

module.exports = {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  LINK_TTL_MS,
  MAX_CODES,
  RESEND_DELAY_MS,
  generateCode,
  normalizeCode,
  formatCode,
  isWellFormedCode,
  newSalt,
  hashCode,
  codeMatches,
  normalizeEmail,
  sameEmail,
  maskEmail,
  checkCode,
  resendBlocker,
};
