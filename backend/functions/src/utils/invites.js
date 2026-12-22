/**
 * Invitations : stockage, envoi du code et e-mail.
 *
 * Données :
 *   projects/{projectId}/invitations/{inviteId}  — lu par le chef (écran Équipe)
 *     { email, emailLower, role, invitedBy, inviterName, message, status,
 *       createdAt, linkExpiresAt, codeExpiresAt, codesSent, lastSentAt,
 *       codeLocked, acceptedBy?, acceptedAt?, cancelledAt? }
 *     status : PENDING | ACCEPTED | CANCELLED
 *   _inviteSecrets/{projectId}__{inviteId}       — jamais lu par un client
 *     { codeHash, codeSalt, attempts, codeExpiresAt }
 *
 * L'identifiant d'invitation (48 caractères aléatoires) est dans le lien ;
 * le code (6 caractères, 30 minutes) est dans l'e-mail. Seule son empreinte
 * est stockée, à part, pour que même le chef ne puisse pas le relire.
 */
const functions = require('firebase-functions');
const nodemailer = require('nodemailer');
const { db } = require('../admin');
const { SMTP_HOST, SMTP_PASS, SMTP_PORT, SMTP_USER } = require('../config');
const {
  CODE_TTL_MS,
  LINK_TTL_MS,
  generateCode,
  formatCode,
  newSalt,
  hashCode,
} = require('./inviteCode');

const APP_URL = 'https://app.kendeliboso.io';

function inviteRef(projectId, inviteId) {
  return db.collection('projects').doc(projectId).collection('invitations').doc(inviteId);
}

function secretRef(projectId, inviteId) {
  return db.collection('_inviteSecrets').doc(`${projectId}__${inviteId}`);
}

/** Identifiants reçus du client : texte court, sans « / » (chemins Firestore). */
function isSafeId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

/**
 * Tire un nouveau code et l'enregistre dans le lot `batch` : empreinte dans
 * le secret, essais remis à zéro, nouvelle échéance de 30 minutes, lien
 * prolongé de 7 jours. Renvoie le code en clair, à mettre dans l'e-mail.
 */
function issueCode(batch, { projectId, inviteId, invite, now }) {
  const code = generateCode();
  const salt = newSalt();
  const codeExpiresAt = now + CODE_TTL_MS;

  batch.set(secretRef(projectId, inviteId), {
    codeHash: hashCode(code, salt),
    codeSalt: salt,
    attempts: 0,
    codeExpiresAt,
  });
  batch.set(
    inviteRef(projectId, inviteId),
    {
      codeExpiresAt,
      linkExpiresAt: now + LINK_TTL_MS,
      codesSent: (invite.codesSent || 0) + 1,
      lastSentAt: now,
      codeLocked: false,
    },
    { merge: true },
  );
  return code;
}

function joinUrl(projectId, inviteId) {
  // Route frontend : /invite/[projectId]/[token]
  return `${APP_URL}/invite/${encodeURIComponent(projectId)}/${encodeURIComponent(inviteId)}`;
}

/**
 * Transporteur SMTP. Paramètres SMTP_HOST, SMTP_PORT, SMTP_USER et secret
 * SMTP_PASS (voir src/config.js) : les fonctions qui envoient un e-mail
 * déclarent SMTP_PASS dans runWith({ secrets }).
 */
function buildTransporter() {
  return nodemailer.createTransport({
    host: SMTP_HOST.value() || 'smtp.sendgrid.net',
    port: SMTP_PORT.value() || 587,
    secure: false,
    auth: { user: SMTP_USER.value(), pass: SMTP_PASS.value() },
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** E-mail d'invitation : le lien, et le code à saisir sur la page du lien. */
async function sendInvitationEmail({ to, inviterName, projectName, message, progress, projectId, inviteId, code }) {
  const url = joinUrl(projectId, inviteId);
  const shownCode = formatCode(code);

  const html = `
    <div style="font-family:Arial,sans-serif;background:#0a1628;padding:24px;border-radius:12px;color:#f1f5f9">
      <h2 style="color:#06b6d4">KendeLiboso</h2>
      <p><strong>${escapeHtml(inviterName)}</strong> t'invite à rejoindre
      <strong style="color:#06b6d4">${escapeHtml(projectName)}</strong>
      en tant que <strong style="color:#10b981">Collaborateur</strong>.</p>
      ${message ? `<p style="color:#94a3b8;font-style:italic">${escapeHtml(message)}</p>` : ''}
      <p>Progression actuelle : <strong>${Number(progress) || 0}%</strong></p>
      <p style="margin:20px 0 6px">Ton code :</p>
      <p style="font-size:28px;letter-spacing:6px;font-weight:bold;font-family:monospace;color:#f1f5f9;margin:0">
        ${shownCode}
      </p>
      <p style="font-size:12px;color:#94a3b8;margin:6px 0 20px">Valable 30 minutes, 5 essais.</p>
      <a href="${url}" style="display:inline-block;background:#06b6d4;color:#0f172a;
        padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:bold">
        Rejoindre l'ascension
      </a>
      <p style="font-size:11px;color:#64748b;margin-top:16px">
        Ouvre le lien, connecte-toi avec cette adresse e-mail, puis saisis le code.
        Code expiré ? La page du lien permet d'en demander un nouveau. © MET-Tech.
      </p>
    </div>
  `;
  const text = [
    `${inviterName} t'invite à rejoindre "${projectName}" sur KendeLiboso.`,
    message ? `\n« ${message} »\n` : '',
    `Ton code : ${shownCode} (valable 30 minutes, 5 essais)`,
    `Lien : ${url}`,
    'Ouvre le lien, connecte-toi avec cette adresse e-mail, puis saisis le code.',
  ].join('\n');

  await buildTransporter().sendMail({
    from: '"KendeLiboso" <noreply@kendeliboso.io>',
    to,
    subject: `${inviterName} t'invite à l'ascension de "${projectName}"`,
    html,
    text,
  });
}

/**
 * Enregistre un nouveau code puis envoie l'e-mail. Si l'e-mail ne part pas,
 * le code est quand même enregistré : le chef peut renvoyer.
 */
async function issueAndSend({ projectId, inviteId, invite, project, now = Date.now() }) {
  const batch = db.batch();
  const code = issueCode(batch, { projectId, inviteId, invite, now });
  await batch.commit();
  try {
    await sendInvitationEmail({
      to: invite.email,
      inviterName: invite.inviterName || 'Un membre de l\'équipe',
      projectName: project.name,
      message: invite.message,
      progress: project.progress,
      projectId,
      inviteId,
      code,
    });
  } catch (err) {
    console.error('Envoi de l\'invitation impossible', err);
    throw new functions.https.HttpsError(
      'unavailable',
      'L\'invitation est enregistrée, mais l\'e-mail n\'est pas parti. Réessaie avec « Renvoyer ».',
    );
  }
}

module.exports = { inviteRef, secretRef, isSafeId, issueCode, issueAndSend, joinUrl, escapeHtml };
