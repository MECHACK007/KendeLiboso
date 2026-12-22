/**
 * Écran GitHub d'un projet : listes lues sur GitHub avec le token du chef.
 *
 *  - listGithubRepos    : dépôts où le chef est administrateur (seuls ceux-là
 *                         acceptent la création d'un webhook) ;
 *  - listGithubBranches : branches d'un dépôt, avec leur protection.
 *
 * Réservées au chef du projet (ownerId) : c'est lui qui lie le dépôt.
 */
const functions = require('firebase-functions');
const { assertIsProjectAdmin } = require('../utils/security');
const { checkRateLimit } = require('../utils/rateLimit');
const {
  isSafeOwnerOrRepo,
  getUserGithubToken,
  githubRequest,
  githubList,
} = require('../utils/github');

async function assertChef(context, projectId) {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise');
  }
  if (!projectId || typeof projectId !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'Projet manquant');
  }
  await assertIsProjectAdmin(context.auth.uid, projectId).catch((err) => {
    throw new functions.https.HttpsError(err.code === 'not-found' ? 'not-found' : 'permission-denied', err.message);
  });
  const allowed = await checkRateLimit(`github_lists_${context.auth.uid}`, 30);
  if (!allowed) {
    throw new functions.https.HttpsError('resource-exhausted', 'Trop de demandes, réessaie dans une minute.');
  }
}

exports.listGithubRepos = functions.https.onCall(async (data, context) => {
  await assertChef(context, data?.projectId);
  const token = await getUserGithubToken(context.auth.uid);

  const repos = await githubList(
    token,
    '/user/repos?sort=pushed&affiliation=owner,collaborator,organization_member'
  );

  return {
    repos: repos
      .filter((r) => r.permissions?.admin && !r.archived)
      .map((r) => ({
        id: r.id,
        owner: r.owner?.login,
        name: r.name,
        fullName: r.full_name,
        private: !!r.private,
        defaultBranch: r.default_branch,
        pushedAt: r.pushed_at,
      })),
  };
});

exports.listGithubBranches = functions.https.onCall(async (data, context) => {
  const { projectId, owner, repo } = data || {};
  await assertChef(context, projectId);
  if (!isSafeOwnerOrRepo(owner) || !isSafeOwnerOrRepo(repo)) {
    throw new functions.https.HttpsError('invalid-argument', 'Dépôt invalide');
  }
  const token = await getUserGithubToken(context.auth.uid);

  const [info, branches] = await Promise.all([
    githubRequest(token, `/repos/${owner}/${repo}`),
    githubList(token, `/repos/${owner}/${repo}/branches`),
  ]);

  return {
    defaultBranch: info.default_branch,
    branches: branches.map((b) => ({ name: b.name, protected: !!b.protected })),
  };
});
