/**
 * Fonction callable : envoi d'une invitation par email.
 * Appelée depuis le frontend via httpsCallable(functions, 'sendInvite').
 *
 * SÉCURITÉ : `context.auth` est automatiquement vérifié par Firebase
 * (rempli uniquement si l'appelant a un ID token valide). On vérifie
 * en plus que l'appelant est bien Admin du projet ciblé (défense en
 * profondeur, ne pas se fier uniquement aux règles Firestore).
 */
const functions = require('firebase-functions');
const nodemailer = require('nodemailer');
const { db, FieldValue } = require('../admin');
const { assertIsProjectAdmin, sanitizeText, isValidEmail, generateSecureToken } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');

exports.sendInvite = functions.https.onCall(async (data, context) => {
  // 1. Authentification obligatoire
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise');
  }
  const callerUid = context.auth.uid;

  // 2. Validation stricte des entrées
  const { projectId, email, role, message } = data;

  if (!projectId || typeof projectId !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'projectId manquant');
  }
  if (!isValidEmail(email)) {
    throw new functions.https.HttpsError('invalid-argument', 'Email invalide');
  }
  if (!['collaborator', 'observer'].includes(role)) {
    throw new functions.https.HttpsError('invalid-argument', 'Rôle invalide');
  }

  // 3. Vérification d'autorisation (lève une erreur si pas admin)
  let project;
  try {
    project = await assertIsProjectAdmin(callerUid, projectId);
  } catch (err) {
    throw new functions.https.HttpsError(
      err.code === 'not-found' ? 'not-found' : 'permission-denied',
      err.message
    );
  }

  // 4. Rate limiting — évite le spam d'invitations (10 invitations/minute max)
  const allowed = await checkRateLimit(`invite_${callerUid}`, 10);
  if (!allowed) {
    throw new functions.https.HttpsError(
      'resource-exhausted',
      'Trop d\'invitations envoyées récemment, réessayez dans une minute'
    );
  }

  const safeMessage = sanitizeText(message || '', 500);
  const token = generateSecureToken();
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 jours

  // 5. Enregistrement de l'invitation (avant l'envoi email, pour traçabilité
  //    même si l'envoi échoue)
  const inviteRef = db.collection('projects').doc(projectId)
    .collection('invitations').doc(token);

  await inviteRef.set({
    email,
    role,
    invitedBy: callerUid,
    message: safeMessage,
    status: 'PENDING',
    token,
    createdAt: FieldValue.serverTimestamp(),
    expiresAt,
  });

  // 6. Envoi de l'email via SMTP (config stockée en variables d'environnement)
  await sendInvitationEmail({
    to: email,
    inviterName: context.auth.token.name || 'Un membre de l\'équipe',
    projectName: project.name,
    role,
    message: safeMessage,
    progress: project.progress || 0,
    projectId,
    token,
  });

  return { success: true, token };
});

/**
 * Construit le transporteur SMTP. Les identifiants viennent de
 * `firebase functions:config:set smtp.user=... smtp.pass=...`
 * — jamais en dur dans le code.
 */
function buildTransporter() {
  const config = functions.config().smtp || {};
  return nodemailer.createTransport({
    host: config.host || 'smtp.sendgrid.net',
    port: Number(config.port) || 587,
    secure: false,
    auth: { user: config.user, pass: config.pass },
  });
}

async function sendInvitationEmail({ to, inviterName, projectName, role, message, progress, projectId, token }) {
  const transporter = buildTransporter();
  const roleLabel = role === 'collaborator' ? 'Collaborateur' : 'Observateur';
  // acceptInvite a besoin de projectId ET de token → les deux sont dans l'URL
  // (route frontend : /invite/[projectId]/[token])
  const joinUrl = `https://app.kendeliboso.io/invite/${encodeURIComponent(projectId)}/${encodeURIComponent(token)}`;

  const html = `
    <div style="font-family:Arial,sans-serif;background:#0a1628;padding:24px;border-radius:12px;color:#f1f5f9">
      <h2 style="color:#06b6d4">KendeLiboso</h2>
      <p><strong>${escapeHtml(inviterName)}</strong> t'invite à rejoindre
      <strong style="color:#06b6d4">${escapeHtml(projectName)}</strong>
      en tant que <strong style="color:#10b981">${roleLabel}</strong>.</p>
      ${message ? `<p style="color:#94a3b8;font-style:italic">${escapeHtml(message)}</p>` : ''}
      <p>Progression actuelle : <strong>${progress}%</strong></p>
      <a href="${joinUrl}" style="display:inline-block;background:#06b6d4;color:#0f172a;
        padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:bold">
        Rejoindre l'ascension
      </a>
      <p style="font-size:11px;color:#64748b;margin-top:16px">
        Ce lien expire dans 7 jours. © MET-Tech.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: '"KendeLiboso" <noreply@kendeliboso.io>',
    to,
    subject: `${inviterName} t'invite à l'ascension de "${projectName}"`,
    html,
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
