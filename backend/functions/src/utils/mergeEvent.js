/**
 * Événement de fusion — ce que voit la « fenêtre après fusion » de la page
 * Montagne (5e écran de la version stable, 22 déc. 2026).
 *
 * Quand une fusion du chef dans la branche suivie (ou un push direct du chef
 * en solo) termine des tâches, le webhook écrit un document
 * projects/{id}/merges/{auto} avec les tâches terminées, la progression
 * avant/après et les camps franchis. Chaque membre le voit une fois, puis le
 * marque vu (merges/{id}/seen/{uid}).
 *
 * Fonctions pures, sans Firestore : testables seules (voir test/mergeEvent.test.js).
 */

const { CAMP_THRESHOLDS, isCampCrossed } = require('./camps');

/** Nombre de tâches listées dans un événement (une fusion en termine 50 au plus). */
const MAX_TASKS_IN_EVENT = 50;

/** Pourcentage arrondi, même calcul que le trigger onTaskWrite. */
function progressPercent(done, total) {
  if (!total || total <= 0) return 0;
  const d = Math.min(Math.max(done || 0, 0), total);
  return Math.round((d / total) * 100);
}

/**
 * Camps franchis entre deux progressions : seuils t avec avant < t <= après,
 * la même règle que le trigger onTaskWrite (utils/camps.js, isCampCrossed).
 * Le nom vient du jalon du projet au même seuil, s'il existe.
 */
function crossedCamps(before, after, milestones = []) {
  return CAMP_THRESHOLDS
    .filter((t) => !isCampCrossed(before, t) && isCampCrossed(after, t))
    .map((threshold) => {
      const m = milestones.find((x) => Number(x.threshold) === threshold);
      return { threshold, name: m?.name ? String(m.name).slice(0, 80) : null };
    });
}

/**
 * Contenu du document merges/{id}, ou null si la fusion n'a rien terminé.
 *
 * @param {object} input
 * @param {'merge'|'push'} input.kind
 * @param {{id: string, number: number, title: string, assignedTo?: string[]}[]} input.completed
 *   tâches passées à Terminée par CET événement (pas celles déjà terminées)
 * @param {{done: number, total: number}} input.before compteurs avant l'événement
 * @param {{done: number, total: number}} input.after compteurs après l'événement
 * @param {{threshold: number, name?: string}[]} [input.milestones]
 * @param {object} [input.source] prNumber, url, branch, sha, githubLogin
 */
function buildMergeEvent({ kind, completed, before, after, milestones = [], source = {} }) {
  const list = (completed || []).slice(0, MAX_TASKS_IN_EVENT);
  if (list.length === 0) return null;

  const progressBefore = progressPercent(before?.done, before?.total);
  const progressAfter = progressPercent(after?.done, after?.total);

  return {
    kind: kind === 'push' ? 'push' : 'merge',
    prNumber: Number.isInteger(source.prNumber) ? source.prNumber : null,
    url: typeof source.url === 'string' ? source.url : null,
    branch: typeof source.branch === 'string' ? source.branch : null,
    sha: typeof source.sha === 'string' ? source.sha : null,
    githubLogin: typeof source.githubLogin === 'string' ? source.githubLogin : null,
    taskIds: list.map((t) => t.id),
    tasks: list.map((t) => ({
      id: t.id,
      number: t.number,
      title: String(t.title || '').slice(0, 140),
      assignedTo: Array.isArray(t.assignedTo) ? t.assignedTo.slice(0, 5) : [],
    })),
    progressBefore,
    progressAfter,
    tasksDone: after?.done || 0,
    tasksTotal: after?.total || 0,
    campsCrossed: crossedCamps(progressBefore, progressAfter, milestones),
  };
}

/** Identifiant du document : pr-12 pour une fusion, push-<sha> en solo, sinon null. */
function mergeEventId(event) {
  if (!event) return null;
  if (event.kind === 'merge' && Number.isInteger(event.prNumber) && event.prNumber > 0) return `pr-${event.prNumber}`;
  if (event.kind === 'push' && /^[0-9a-f]{7,40}$/i.test(event.sha || '')) return `push-${event.sha.toLowerCase()}`;
  return null;
}

module.exports = {
  CAMP_THRESHOLDS,
  mergeEventId,
  MAX_TASKS_IN_EVENT,
  progressPercent,
  crossedCamps,
  buildMergeEvent,
};
