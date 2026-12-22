/**
 * Tests du code d'invitation (décisions du 22 déc. 2026) : 30 minutes,
 * 5 essais, adresse comparée sans majuscules. Sans dépendance : node --test test/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_TTL_MS,
  MAX_ATTEMPTS,
  MAX_CODES,
  RESEND_DELAY_MS,
  generateCode,
  normalizeCode,
  formatCode,
  newSalt,
  hashCode,
  sameEmail,
  maskEmail,
  checkCode,
  resendBlocker,
} = require('../src/utils/inviteCode');

const NOW = 1_800_000_000_000;

function secretFor(code, { attempts = 0, issuedAt = NOW } = {}) {
  const salt = newSalt();
  return { codeHash: hashCode(code, salt), codeSalt: salt, attempts, codeExpiresAt: issuedAt + CODE_TTL_MS };
}

test('un code fait 6 caractères de l\'alphabet sans confusion', () => {
  for (let i = 0; i < 200; i++) {
    const code = generateCode();
    assert.equal(code.length, CODE_LENGTH);
    for (const c of code) assert.ok(CODE_ALPHABET.includes(c), c);
  }
  assert.ok(!/[01OIL]/.test(CODE_ALPHABET));
});

test('saisie souple : minuscules, tiret et espaces acceptés', () => {
  assert.equal(normalizeCode(' k7m-4qx '), 'K7M4QX');
  assert.equal(normalizeCode('K7M 4QX'), 'K7M4QX');
  assert.equal(formatCode('K7M4QX'), 'K7M-4QX');
});

test('bon code dans les 30 minutes : ok', () => {
  const r = checkCode({ secret: secretFor('K7M4QX'), input: 'k7m-4qx', now: NOW + CODE_TTL_MS - 1 });
  assert.equal(r.result, 'ok');
});

test('bon code après 30 minutes : expiré, sans compter d\'essai', () => {
  const r = checkCode({ secret: secretFor('K7M4QX'), input: 'K7M4QX', now: NOW + CODE_TTL_MS + 1 });
  assert.equal(r.result, 'expired');
  assert.equal(r.attempts, 0);
});

test('code faux : un essai de moins', () => {
  const r = checkCode({ secret: secretFor('K7M4QX'), input: 'K7M4QY', now: NOW });
  assert.deepEqual(r, { result: 'wrong', attempts: 1, attemptsLeft: MAX_ATTEMPTS - 1 });
});

test('cinquième essai faux : code bloqué', () => {
  const r = checkCode({ secret: secretFor('K7M4QX', { attempts: 4 }), input: 'AAAAAA', now: NOW });
  assert.deepEqual(r, { result: 'locked', attempts: 5, attemptsLeft: 0 });
});

test('code bloqué : même le bon code est refusé', () => {
  const r = checkCode({ secret: secretFor('K7M4QX', { attempts: 5 }), input: 'K7M4QX', now: NOW });
  assert.equal(r.result, 'locked');
});

test('faute de frappe (longueur, caractère impossible) : pas d\'essai perdu', () => {
  const secret = secretFor('K7M4QX');
  assert.equal(checkCode({ secret, input: 'K7M4Q', now: NOW }).result, 'malformed');
  assert.equal(checkCode({ secret, input: 'K7M40X', now: NOW }).result, 'malformed');
  assert.equal(checkCode({ secret, input: 'K7M40X', now: NOW }).attempts, 0);
});

test('pas de code enregistré (ancienne invitation, annulée) : no-code', () => {
  assert.equal(checkCode({ secret: null, input: 'K7M4QX', now: NOW }).result, 'no-code');
});

test('adresse e-mail comparée sans tenir compte des majuscules', () => {
  assert.ok(sameEmail('Amina.Mbemba@Gmail.com', 'amina.mbemba@gmail.com '));
  assert.ok(!sameEmail('', ''));
  assert.ok(!sameEmail('amina@gmail.com', 'joel@gmail.com'));
  assert.equal(maskEmail('Amina.Mbemba@gmail.com'), 'am•••@gmail.com');
});

test('renvoi : une minute entre deux codes, et un plafond', () => {
  assert.equal(resendBlocker({ codesSent: 1, lastSentAt: NOW }, NOW + 1000), 'too-soon');
  assert.equal(resendBlocker({ codesSent: 1, lastSentAt: NOW }, NOW + RESEND_DELAY_MS + 1), null);
  assert.equal(resendBlocker({ codesSent: MAX_CODES, lastSentAt: 0 }, NOW), 'too-many');
});
