/**
 * Point d'entrée principal des Cloud Functions KendeLiboso.
 * Chaque fonction est définie dans son propre fichier (src/...) pour
 * garder le code lisible et faciliter les tests unitaires isolés.
 */
const functions = require('firebase-functions');

// ── Triggers Firestore (réagissent aux écritures) ──
const { onTaskWrite } = require('./src/triggers/tasks');
const { onUserCreate, onUserDelete } = require('./src/triggers/auth');
const { onProjectCreate, onProjectDelete } = require('./src/triggers/projects');

// ── Fonctions HTTP / Callable ──
const { app: githubWebhookApp } = require('./src/http/githubWebhook');
const { sendInvite, resendInvite, cancelInvite } = require('./src/http/sendInvite');
const { acceptInvite, getInvitePreview, requestInviteCode } = require('./src/http/acceptInvite');
const { linkGithubAccount } = require('./src/http/linkGithubAccount');
const { createGithubWebhook, updateGithubBranch } = require('./src/http/createGithubWebhook');
const { listGithubRepos, listGithubBranches } = require('./src/http/githubRepos');
const { GITHUB_WEBHOOK_SECRET } = require('./src/config');

// Triggers
exports.onTaskWrite = onTaskWrite;
exports.onUserCreate = onUserCreate;
exports.onUserDelete = onUserDelete;
exports.onProjectCreate = onProjectCreate;
exports.onProjectDelete = onProjectDelete;

// HTTP endpoint public (vérifié par signature HMAC, voir githubWebhook.js)
exports.githubWebhook = functions
  .runWith({ memory: '256MB', timeoutSeconds: 30, secrets: [GITHUB_WEBHOOK_SECRET] })
  .https.onRequest(githubWebhookApp);

// Fonctions callable (authentification Firebase obligatoire)
exports.sendInvite = sendInvite;
exports.resendInvite = resendInvite;
exports.cancelInvite = cancelInvite;
exports.getInvitePreview = getInvitePreview;
exports.requestInviteCode = requestInviteCode;
exports.acceptInvite = acceptInvite;
exports.linkGithubAccount = linkGithubAccount;
exports.createGithubWebhook = createGithubWebhook;
exports.updateGithubBranch = updateGithubBranch;
exports.listGithubRepos = listGithubRepos;
exports.listGithubBranches = listGithubBranches;
