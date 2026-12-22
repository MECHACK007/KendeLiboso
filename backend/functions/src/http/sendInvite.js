/**
 * Fonctions callable du chef (écran Équipe) : inviter, renvoyer, annuler.
 * Décisions du 22 décembre 2026 : lien + code de 30 minutes, 5 essais ;
 * rôles chef et collaborateur (l'observateur est reporté).
 *
 * SÉCURITÉ : `context.auth` est vérifié par Firebase ; on vérifie en plus
 * que l'appelant est bien le chef du projet (défense en profondeur).
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { assertIsProjectAdmin, sanitizeText, isValidEmail, generateSecureToken } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');
const { normalizeEmail, resendBlocker } = require('../utils/inviteCode');
const { inviteRef, secretRef, isSafeId, issueAndSend } = require('../utils/invites');
const { SMTP_PASS } = require('../config');

const { HttpsError } = functions.https;

function requireAuth(context) {
  if (!context.auth) throw new HttpsError('unauthenticated', 'Connexion requise');
  return context.auth.uid;
}

async function requireChef(uid, projectId) {
  if (!isSafeId(projectId)) throw new HttpsError('invalid-argument', 'projectId manquant');
  try {
    return await assertIsProjectAdmin(uid, projectId);
  } catch (err) {
    throw new HttpsError(err.code === 'not-found' ? 'not-found' : 'permission-denied', err.message);
  }
}

/** Montagne archivée : lecture seule, on n'invite plus (décision du 22 déc. 2026). */
function requireOpen(project) {
  if (project && project.status === 'ARCHIVED') {
    throw new HttpsError('failed-precondition', 'Cette montagne est archivée. Restaure-la pour inviter quelqu\'un.', { reason: 'archived' });
  }
  return project;
}

/** Adresses (en minuscules) du chef et des collaborateurs, lues dans users/{uid}. */
async function teamEmails(project) {
  const uids = [project.ownerId, ...(project.members || [])];
  const snaps = await Promise.all(uids.map((uid) => db.collection('users').doc(uid).get()));
  return new Set(snaps.map((s) => normalizeEmail(s.exists ? s.get('email') : '')).filter(Boolean));
}

function blockerError(blocker) {
  return blocker === 'too-many'
    ? new HttpsError('resource-exhausted', 'Trop de codes envoyés pour cette invitation. Annule-la et invite à nouveau.', { reason: 'too-many' })
    : new HttpsError('resource-exhausted', 'Un code vient de partir. Attends une minute avant d\'en renvoyer un.', { reason: 'too-soon' });
}

/* ─────────────────────────── Inviter ─────────────────────────── */

exports.sendInvite = functions.runWith({ secrets: [SMTP_PASS] }).https.onCall(async (data, context) => {
  const callerUid = requireAuth(context);
  const { projectId, email, message } = data || {};
  const role = (data && data.role) || 'collaborator';

  if (!isValidEmail(email) || email.length > 254) {
    throw new HttpsError('invalid-argument', 'Adresse e-mail invalide');
  }
  // Observateur reporté à la version suivante (décision du 22 déc. 2026).
  if (role !== 'collaborator') {
    throw new HttpsError('invalid-argument', 'Seul le rôle Collaborateur est disponible pour l\'instant');
  }

  const project = requireOpen(await requireChef(callerUid, projectId));

  const allowed = await checkRateLimit(`invite_${callerUid}`, 10);
  if (!allowed) {
    throw new HttpsError('resource-exhausted', 'Trop d\'invitations envoyées récemment, réessaie dans une minute');
  }

  const emailLower = normalizeEmail(email);
  if ((await teamEmails(project)).has(emailLower)) {
    throw new HttpsError('already-exists', 'Cette personne fait déjà partie de la cordée', { reason: 'already-member' });
  }

  const safeMessage = sanitizeText(message || '', 500);
  const now = Date.now();

  // Déjà invitée et en attente : on renvoie un code sur la même invitation
  // plutôt que d'en créer une deuxième.
  const existing = await db.collection('projects').doc(projectId).collection('invitations')
    .where('emailLower', '==', emailLower)
    .where('status', '==', 'PENDING')
    .limit(1)
    .get();

  if (!existing.empty) {
    const doc = existing.docs[0];
    const invite = { ...doc.data(), message: safeMessage || doc.get('message') || '' };
    const blocker = resendBlocker(invite, now);
    if (blocker) throw blockerError(blocker);
    if (safeMessage) await doc.ref.update({ message: safeMessage });
    await issueAndSend({ projectId, inviteId: doc.id, invite, project, now });
    return { success: true, inviteId: doc.id, reused: true };
  }

  const inviteId = generateSecureToken();
  const invite = {
    email: email.trim(),
    emailLower,
    role,
    invitedBy: callerUid,
    inviterName: sanitizeText(context.auth.token.name || '', 60) || 'Le chef de la cordée',
    message: safeMessage,
    status: 'PENDING',
    codesSent: 0,
    codeLocked: false,
    createdAt: FieldValue.serverTimestamp(),
  };
  // Enregistrée avant l'envoi de l'e-mail : elle reste visible (et renvoyable)
  // même si l'envoi échoue.
  await inviteRef(projectId, inviteId).set(invite);
  await issueAndSend({ projectId, inviteId, invite, project, now });

  return { success: true, inviteId, reused: false };
});

/* ─────────────────────────── Renvoyer ─────────────────────────── */

/** Nouveau code (30 minutes, 5 essais remis à zéro) et nouvel e-mail. */
exports.resendInvite = functions.runWith({ secrets: [SMTP_PASS] }).https.onCall(async (data, context) => {
  const callerUid = requireAuth(context);
  const { projectId, inviteId } = data || {};
  const project = requireOpen(await requireChef(callerUid, projectId));
  if (!isSafeId(inviteId)) throw new HttpsError('invalid-argument', 'Invitation manquante');

  const snap = await inviteRef(projectId, inviteId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Invitation introuvable');
  const invite = snap.data();
  if (invite.status !== 'PENDING') {
    throw new HttpsError('failed-precondition', 'Cette invitation n\'est plus en attente');
  }
  const blocker = resendBlocker(invite, Date.now());
  if (blocker) throw blockerError(blocker);

  await issueAndSend({ projectId, inviteId, invite, project });
  return { success: true };
});

/* ─────────────────────────── Annuler ─────────────────────────── */

exports.cancelInvite = functions.https.onCall(async (data, context) => {
  const callerUid = requireAuth(context);
  const { projectId, inviteId } = data || {};
  await requireChef(callerUid, projectId);
  if (!isSafeId(inviteId)) throw new HttpsError('invalid-argument', 'Invitation manquante');

  const ref = inviteRef(projectId, inviteId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Invitation introuvable');
    if (snap.get('status') !== 'PENDING') {
      throw new HttpsError('failed-precondition', 'Cette invitation n\'est plus en attente');
    }
    tx.update(ref, { status: 'CANCELLED', cancelledAt: FieldValue.serverTimestamp(), codeExpiresAt: 0 });
    tx.delete(secretRef(projectId, inviteId));
  });
  return { success: true };
});
