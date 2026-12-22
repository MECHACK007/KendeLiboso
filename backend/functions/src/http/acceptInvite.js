/**
 * Fonctions callable de la personne invitée (page du lien d'invitation).
 * Décisions du 22 décembre 2026 : lien + code de 30 minutes, 5 essais.
 *
 *   getInvitePreview  — ce que la page affiche (projet, chef, état du code)
 *   requestInviteCode — « M'envoyer un nouveau code » (code expiré ou bloqué)
 *   acceptInvite      — saisie du code : rejoindre la cordée
 *
 * Il faut être connecté avec l'adresse invitée (comparée sans tenir compte
 * des majuscules). Le lien seul ne suffit pas : le code de l'e-mail prouve
 * que la personne lit bien cette boîte, au moment où elle rejoint.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { checkRateLimit } = require('../utils/rateLimit');
const { MAX_ATTEMPTS, checkCode, sameEmail, maskEmail, resendBlocker } = require('../utils/inviteCode');
const { inviteRef, secretRef, isSafeId, issueAndSend } = require('../utils/invites');
const { SMTP_PASS } = require('../config');

const { HttpsError } = functions.https;

function readArgs(data, context) {
  if (!context.auth) {
    throw new HttpsError('unauthenticated', 'Connexion requise pour rejoindre une cordée');
  }
  // inviteId (nouveau nom) ou token (ancien nom, même valeur : le bout du lien).
  const { projectId } = data || {};
  const inviteId = (data && (data.inviteId || data.token)) || '';
  if (!isSafeId(projectId) || !isSafeId(inviteId)) {
    throw new HttpsError('invalid-argument', 'Ce lien d\'invitation est incomplet');
  }
  return { uid: context.auth.uid, email: context.auth.token.email || '', projectId, inviteId };
}

function isTeamMember(project, uid) {
  return project.ownerId === uid || (project.members || []).includes(uid);
}

/* ─────────────────────────── Aperçu ─────────────────────────── */

exports.getInvitePreview = functions.https.onCall(async (data, context) => {
  const { uid, email, projectId, inviteId } = readArgs(data, context);

  const [inviteSnap, projectSnap, secretSnap] = await Promise.all([
    inviteRef(projectId, inviteId).get(),
    db.collection('projects').doc(projectId).get(),
    secretRef(projectId, inviteId).get(),
  ]);
  if (!inviteSnap.exists || !projectSnap.exists) return { state: 'not-found' };

  const invite = inviteSnap.data();
  const project = projectSnap.data();
  const now = Date.now();
  const emailMatches = sameEmail(email, invite.email);

  const base = {
    projectName: project.name || 'Montagne sans nom',
    maskedEmail: maskEmail(invite.email),
    emailMatches,
  };

  if (isTeamMember(project, uid)) return { ...base, state: 'member' };
  if (invite.status === 'ACCEPTED') return { ...base, state: 'used' };
  if (invite.status === 'CANCELLED') return { ...base, state: 'cancelled' };
  if (invite.status !== 'PENDING' || !invite.linkExpiresAt || now > invite.linkExpiresAt) {
    // Anciennes invitations (sans code) comprises : il faut en renvoyer une.
    return { ...base, state: 'expired' };
  }
  // Mauvaise adresse : on ne montre ni le message du chef ni l'état du code.
  if (!emailMatches) return { ...base, state: 'wrong-email' };

  const secret = secretSnap.exists ? secretSnap.data() : null;
  const attempts = secret ? secret.attempts || 0 : MAX_ATTEMPTS;
  const codeState = !secret
    ? 'none'
    : attempts >= MAX_ATTEMPTS
      ? 'locked'
      : now > secret.codeExpiresAt
        ? 'expired'
        : 'valid';

  return {
    ...base,
    state: 'pending',
    inviterName: invite.inviterName || 'Le chef de la cordée',
    message: invite.message || '',
    codeState,
    codeExpiresAt: secret ? secret.codeExpiresAt : null,
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - attempts),
    canRequestCode: resendBlocker(invite, now) === null,
  };
});

/* ─────────────────────────── Nouveau code ─────────────────────────── */

/**
 * La personne invitée redemande un code. Il part uniquement à l'adresse
 * invitée, jamais ailleurs, et au plus une fois par minute.
 */
exports.requestInviteCode = functions.runWith({ secrets: [SMTP_PASS] }).https.onCall(async (data, context) => {
  const { uid, email, projectId, inviteId } = readArgs(data, context);

  const allowed = await checkRateLimit(`invitecode_${uid}`, 3);
  if (!allowed) throw new HttpsError('resource-exhausted', 'Attends une minute avant de redemander un code.');

  const [inviteSnap, projectSnap] = await Promise.all([
    inviteRef(projectId, inviteId).get(),
    db.collection('projects').doc(projectId).get(),
  ]);
  if (!inviteSnap.exists || !projectSnap.exists) throw new HttpsError('not-found', 'Invitation introuvable');
  const invite = inviteSnap.data();

  if (invite.status !== 'PENDING' || !invite.linkExpiresAt || Date.now() > invite.linkExpiresAt) {
    throw new HttpsError('failed-precondition', 'Cette invitation n\'est plus valable. Demande au chef de t\'en renvoyer une.', { reason: 'expired' });
  }
  if (!sameEmail(email, invite.email)) {
    throw new HttpsError('permission-denied', 'Cette invitation a été envoyée à une autre adresse e-mail', { reason: 'wrong-email' });
  }
  const blocker = resendBlocker(invite, Date.now());
  if (blocker === 'too-soon') {
    throw new HttpsError('resource-exhausted', 'Un code vient de partir. Regarde ta boîte mail, ou réessaie dans une minute.', { reason: 'too-soon' });
  }
  if (blocker === 'too-many') {
    throw new HttpsError('resource-exhausted', 'Trop de codes envoyés. Demande au chef de t\'inviter à nouveau.', { reason: 'too-many' });
  }

  await issueAndSend({ projectId, inviteId, invite, project: projectSnap.data() });
  return { success: true };
});

/* ─────────────────────────── Rejoindre ─────────────────────────── */

exports.acceptInvite = functions.https.onCall(async (data, context) => {
  const { uid, email, projectId, inviteId } = readArgs(data, context);
  const code = typeof (data && data.code) === 'string' ? data.code : '';

  const projectRef = db.collection('projects').doc(projectId);
  const iRef = inviteRef(projectId, inviteId);
  const sRef = secretRef(projectId, inviteId);

  // Un essai faux doit être compté : la transaction renvoie l'issue, et
  // l'erreur est levée APRÈS l'écriture (lever dedans annulerait le compteur).
  const outcome = await db.runTransaction(async (tx) => {
    const [inviteSnap, secretSnap, projectSnap] = await Promise.all([tx.get(iRef), tx.get(sRef), tx.get(projectRef)]);
    if (!inviteSnap.exists || !projectSnap.exists) return { result: 'not-found' };

    const invite = inviteSnap.data();
    const project = projectSnap.data();

    if (isTeamMember(project, uid)) return { result: 'member' };
    if (invite.status === 'ACCEPTED') return { result: 'used' };
    if (invite.status !== 'PENDING') return { result: 'cancelled' };
    if (!invite.linkExpiresAt || Date.now() > invite.linkExpiresAt) return { result: 'link-expired' };
    // Une adresse est exigée : un compte sans e-mail ne peut pas prouver qu'il est invité.
    if (!sameEmail(email, invite.email)) return { result: 'wrong-email' };

    const check = checkCode({ secret: secretSnap.exists ? secretSnap.data() : null, input: code, now: Date.now() });

    if (check.result === 'ok') {
      tx.update(projectRef, { members: FieldValue.arrayUnion(uid) });
      tx.update(iRef, {
        status: 'ACCEPTED',
        acceptedBy: uid,
        acceptedAt: FieldValue.serverTimestamp(),
        codeExpiresAt: 0,
      });
      tx.delete(sRef);
      tx.set(db.collection('users').doc(uid), { projectIds: FieldValue.arrayUnion(projectId) }, { merge: true });
      tx.set(projectRef.collection('activity').doc(), {
        type: 'member_joined',
        message: 'Un nouveau grimpeur a rejoint la cordée',
        uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      return check;
    }
    if (check.result === 'wrong' || (check.result === 'locked' && check.attempts > (secretSnap.get('attempts') || 0))) {
      tx.update(sRef, { attempts: check.attempts });
      if (check.result === 'locked') tx.update(iRef, { codeLocked: true });
    }
    return check;
  });

  switch (outcome.result) {
    case 'ok':
      return { success: true, projectId };
    case 'member':
      return { success: true, projectId, alreadyMember: true };
    case 'not-found':
      throw new HttpsError('not-found', 'Invitation introuvable', { reason: 'not-found' });
    case 'used':
      throw new HttpsError('failed-precondition', 'Cette invitation a déjà été utilisée', { reason: 'used' });
    case 'cancelled':
      throw new HttpsError('failed-precondition', 'Le chef a annulé cette invitation', { reason: 'cancelled' });
    case 'link-expired':
      throw new HttpsError('deadline-exceeded', 'Cette invitation a expiré. Demande au chef de t\'en renvoyer une.', { reason: 'link-expired' });
    case 'wrong-email':
      throw new HttpsError('permission-denied', 'Cette invitation a été envoyée à une autre adresse e-mail', { reason: 'wrong-email' });
    case 'no-code':
    case 'expired':
      throw new HttpsError('deadline-exceeded', 'Ce code a expiré. Demande un nouveau code.', { reason: 'code-expired' });
    case 'locked':
      throw new HttpsError('resource-exhausted', '5 essais faux : ce code est bloqué. Demande un nouveau code.', { reason: 'locked', attemptsLeft: 0 });
    case 'malformed':
      throw new HttpsError('invalid-argument', 'Le code fait 6 caractères, lettres et chiffres.', { reason: 'malformed', attemptsLeft: outcome.attemptsLeft });
    default:
      throw new HttpsError('invalid-argument', 'Code incorrect', { reason: 'wrong', attemptsLeft: outcome.attemptsLeft });
  }
});
