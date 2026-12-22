/**
 * Liaison projet <-> dépôt GitHub, depuis l'écran GitHub du projet.
 *
 *  - createGithubWebhook : lie le dépôt choisi, avec sa branche suivie, et
 *    crée (ou remet à jour) le webhook sur GitHub. Remplace un dépôt déjà lié.
 *  - updateGithubBranch  : change la branche suivie du dépôt lié.
 *
 * Règle du 22 déc. 2026 : seule une fusion dans la branche suivie (develop
 * par défaut) faite par le chef rend une tâche Terminée. Le webhook lit donc
 * project.githubRepo.trackedBranch : ce champ n'est écrit que par ces
 * fonctions (firestore.rules interdit au client de toucher githubRepo).
 *
 * Utilise le token GitHub déchiffré du chef (scope « repo ») ; il doit être
 * administrateur du dépôt pour gérer ses webhooks.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { assertIsProjectAdmin } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');
const {
  DEFAULT_TRACKED_BRANCH,
  isSafeOwnerOrRepo,
  isSafeBranch,
  getUserGithubToken,
  githubRequest,
  githubList,
  webhookUrl,
} = require('../utils/github');
const { GITHUB_WEBHOOK_SECRET } = require('../config');

const HOOK_EVENTS = ['push', 'pull_request', 'release'];

async function assertChef(context, projectId) {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise');
  }
  if (!projectId || typeof projectId !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'Projet manquant');
  }
  const project = await assertIsProjectAdmin(context.auth.uid, projectId).catch((err) => {
    throw new functions.https.HttpsError(err.code === 'not-found' ? 'not-found' : 'permission-denied', err.message);
  });
  const allowed = await checkRateLimit(`github_link_${context.auth.uid}`, 10);
  if (!allowed) {
    throw new functions.https.HttpsError('resource-exhausted', 'Trop de demandes, réessaie dans une minute.');
  }
  return project;
}

/** Vérifie que la branche existe sur le dépôt et dit si elle est protégée. */
async function readBranch(token, owner, repo, branch) {
  try {
    const b = await githubRequest(token, `/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`);
    return { name: b.name, protected: !!b.protected };
  } catch (err) {
    if (err.code === 'not-found') {
      throw new functions.https.HttpsError(
        'failed-precondition',
        `La branche « ${branch} » n'existe pas sur ce dépôt. Crée-la sur GitHub, ou choisis-en une autre.`,
        { reason: 'branch-missing' }
      );
    }
    throw err;
  }
}

/** Supprime un webhook sans bloquer si GitHub refuse (dépôt supprimé, droits retirés…). */
async function deleteHookQuietly(token, fullName, hookId) {
  if (!fullName || !hookId) return;
  const [owner, repo] = fullName.split('/');
  if (!isSafeOwnerOrRepo(owner) || !isSafeOwnerOrRepo(repo)) return;
  try {
    await githubRequest(token, `/repos/${owner}/${repo}/hooks/${Number(hookId)}`, { method: 'DELETE' });
  } catch (err) {
    console.warn(`Ancien webhook ${fullName}#${hookId} non supprimé :`, err.message);
  }
}

exports.createGithubWebhook = functions.runWith({ secrets: [GITHUB_WEBHOOK_SECRET] }).https.onCall(async (data, context) => {
  const { projectId, owner, repo } = data || {};
  const branch = data?.branch || DEFAULT_TRACKED_BRANCH;
  const project = await assertChef(context, projectId);

  if (!isSafeOwnerOrRepo(owner) || !isSafeOwnerOrRepo(repo)) {
    throw new functions.https.HttpsError('invalid-argument', 'Dépôt invalide');
  }
  if (!isSafeBranch(branch)) {
    throw new functions.https.HttpsError('invalid-argument', 'Nom de branche invalide');
  }

  const webhookSecret = GITHUB_WEBHOOK_SECRET.value();
  if (!webhookSecret) {
    console.error('Secret GITHUB_WEBHOOK_SECRET non configuré');
    throw new functions.https.HttpsError('internal', 'Le serveur n\'est pas encore configuré pour GitHub.');
  }

  const token = await getUserGithubToken(context.auth.uid);

  // 1. Le dépôt existe et le chef en est administrateur.
  const info = await githubRequest(token, `/repos/${owner}/${repo}`);
  if (!info.permissions?.admin) {
    throw new functions.https.HttpsError(
      'permission-denied',
      'Il faut être administrateur du dépôt sur GitHub pour le lier.'
    );
  }

  // 2. Un dépôt ne suit qu'une seule montagne : sinon un même push ferait
  //    monter deux projets.
  const taken = await db.collection('projects')
    .where('githubRepo.repoId', '==', info.id)
    .limit(2)
    .get();
  if (taken.docs.some((d) => d.id !== projectId)) {
    throw new functions.https.HttpsError(
      'already-exists',
      'Ce dépôt est déjà lié à une autre montagne.'
    );
  }

  // 3. La branche suivie existe.
  const tracked = await readBranch(token, info.owner.login, info.name, branch);

  // 4. Webhook : on réutilise celui qui pointe déjà vers KendeLiboso
  //    (nouvelle liaison du même dépôt), sinon on en crée un.
  const url = webhookUrl();
  const hookConfig = { url, content_type: 'json', secret: webhookSecret, insecure_ssl: '0' };
  const hooks = await githubList(token, `/repos/${info.owner.login}/${info.name}/hooks`, 1);
  const existing = hooks.find((h) => h.config?.url === url);

  let hook;
  if (existing) {
    hook = await githubRequest(token, `/repos/${info.owner.login}/${info.name}/hooks/${existing.id}`, {
      method: 'PATCH',
      body: { active: true, events: HOOK_EVENTS, config: hookConfig },
    });
  } else {
    hook = await githubRequest(token, `/repos/${info.owner.login}/${info.name}/hooks`, {
      method: 'POST',
      body: { name: 'web', active: true, events: HOOK_EVENTS, config: hookConfig },
    });
  }

  // 5. Changement de dépôt : on retire le webhook de l'ancien.
  const previous = project.githubRepo;
  if (previous?.webhookId && previous.repoId !== info.id) {
    await deleteHookQuietly(token, previous.fullName, previous.webhookId);
  }

  const githubRepo = {
    repoId: info.id,
    owner: info.owner.login,
    name: info.name,
    fullName: info.full_name,
    private: !!info.private,
    webhookId: hook.id,
    trackedBranch: tracked.name,
    trackedBranchProtected: tracked.protected,
    repoDefaultBranch: info.default_branch,
    taskRefPattern: '#task-',
    linkedBy: context.auth.uid,
    linkedAt: FieldValue.serverTimestamp(),
  };

  await db.collection('projects').doc(projectId).update({
    githubRepo,
    updatedAt: FieldValue.serverTimestamp(),
  });

  await db.collection('projects').doc(projectId).collection('activity').add({
    type: 'github_link',
    message: `Dépôt ${info.full_name} lié, branche suivie : ${tracked.name}`,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    success: true,
    webhookId: hook.id,
    fullName: info.full_name,
    trackedBranch: tracked.name,
    trackedBranchProtected: tracked.protected,
  };
});

exports.updateGithubBranch = functions.https.onCall(async (data, context) => {
  const { projectId, branch } = data || {};
  const project = await assertChef(context, projectId);

  if (!project.githubRepo?.fullName) {
    throw new functions.https.HttpsError('failed-precondition', 'Aucun dépôt lié à ce projet.');
  }
  if (!isSafeBranch(branch)) {
    throw new functions.https.HttpsError('invalid-argument', 'Nom de branche invalide');
  }

  const token = await getUserGithubToken(context.auth.uid);
  const { owner, name } = project.githubRepo;
  const tracked = await readBranch(token, owner, name, branch);

  await db.collection('projects').doc(projectId).update({
    'githubRepo.trackedBranch': tracked.name,
    'githubRepo.trackedBranchProtected': tracked.protected,
    updatedAt: FieldValue.serverTimestamp(),
  });

  await db.collection('projects').doc(projectId).collection('activity').add({
    type: 'github_link',
    message: `Branche suivie : ${tracked.name}`,
    createdAt: FieldValue.serverTimestamp(),
  });

  return { success: true, trackedBranch: tracked.name, trackedBranchProtected: tracked.protected };
});
