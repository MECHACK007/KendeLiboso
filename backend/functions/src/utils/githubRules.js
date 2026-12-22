/**
 * Règles de progression liées à GitHub — décisions du 22 décembre 2026.
 *
 *  - push sur une branche de travail      -> En cours (IN_PROGRESS)
 *  - PR ouverte (hors brouillon)          -> En revue (IN_REVIEW)
 *  - PR fusionnée dans la branche suivie
 *    (develop par défaut) PAR LE CHEF     -> Terminée (DONE), la montagne monte
 *  - projet solo (le chef seul) : un push
 *    direct du chef sur la branche suivie -> Terminée
 *
 * Tout le reste (fusion par un collaborateur, fusion dans une autre branche,
 * push direct sur la branche suivie dans un projet d'équipe) ne termine rien.
 *
 * Fonctions pures, sans Firestore : testables seules (voir test/githubRules.test.js).
 */

const DEFAULT_TRACKED_BRANCH = 'develop';

/** Branche suivie du projet (réglée sur l'écran GitHub). */
function trackedBranchOf(project) {
  return project?.githubRepo?.trackedBranch || DEFAULT_TRACKED_BRANCH;
}

/** Projet solo : personne d'autre que le chef (members ne contient pas le chef). */
function isSoloProject(project) {
  return (project?.members || []).length === 0;
}

/** Compare deux identifiants GitHub numériques (nombre dans le webhook, texte dans le profil). */
function sameGithubUser(a, b) {
  if (a === undefined || a === null || b === undefined || b === null) return false;
  return String(a) === String(b);
}

/** Branche d'un ref de push, ou null pour un tag ou une suppression. */
function branchOfPush(payload) {
  const ref = payload?.ref || '';
  if (!ref.startsWith('refs/heads/') || payload?.deleted) return null;
  return ref.slice('refs/heads/'.length);
}

/**
 * Effet d'un push sur les tâches citées dans ses commits.
 * @returns {{ status: 'DONE'|'IN_PROGRESS'|null, ignored?: string }}
 */
function pushOutcome({ project, chefGithubId, payload }) {
  const branch = branchOfPush(payload);
  if (!branch) return { status: null, ignored: 'not-a-branch' };

  if (branch !== trackedBranchOf(project)) return { status: 'IN_PROGRESS' };

  // Push direct sur la branche suivie.
  if (!isSoloProject(project)) return { status: 'IN_PROGRESS', ignored: 'team-direct-push' };
  if (!chefGithubId) return { status: 'IN_PROGRESS', ignored: 'chef-without-github' };
  if (!sameGithubUser(payload?.sender?.id, chefGithubId)) {
    return { status: 'IN_PROGRESS', ignored: 'not-chef' };
  }
  return { status: 'DONE' };
}

/**
 * Effet d'un événement pull_request sur les tâches qu'il cite.
 * @returns {{ status: 'DONE'|'IN_REVIEW'|'IN_PROGRESS'|null, ignored?: string }}
 */
function pullRequestOutcome({ project, chefGithubId, payload }) {
  const action = payload?.action;
  const pr = payload?.pull_request || {};

  if (action === 'opened' || action === 'reopened' || action === 'ready_for_review') {
    return { status: pr.draft ? 'IN_PROGRESS' : 'IN_REVIEW' };
  }
  if (action === 'converted_to_draft') return { status: null };

  if (action === 'closed') {
    if (!pr.merged) return { status: null };
    if (pr.base?.ref !== trackedBranchOf(project)) return { status: null, ignored: 'other-branch' };
    if (!chefGithubId) return { status: null, ignored: 'chef-without-github' };
    if (!sameGithubUser(pr.merged_by?.id, chefGithubId)) return { status: null, ignored: 'not-chef' };
    return { status: 'DONE' };
  }

  return { status: null };
}

/** Phrase d'activité quand une fusion ou un push ne fait pas monter la montagne. */
function ignoredMessage(reason, { who, branch, prNumber }) {
  const what = prNumber ? `La fusion de la PR #${prNumber}` : 'Le push';
  switch (reason) {
    case 'not-chef':
      return `${what} par ${who || 'un membre'} dans ${branch} ne termine rien : seul le chef fait monter la montagne.`;
    case 'chef-without-github':
      return `${what} dans ${branch} ne termine rien : le chef n'a pas lié son compte GitHub.`;
    case 'team-direct-push':
      return `Push direct sur ${branch} : dans une équipe, seule la fusion d'une PR par le chef termine une tâche.`;
    default:
      return null;
  }
}

module.exports = {
  DEFAULT_TRACKED_BRANCH,
  trackedBranchOf,
  isSoloProject,
  sameGithubUser,
  branchOfPush,
  pushOutcome,
  pullRequestOutcome,
  ignoredMessage,
};
