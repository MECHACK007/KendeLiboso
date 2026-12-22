/**
 * Camps de base — décision du 22 déc. 2026 : un camp est franchi quand la
 * progression du projet atteint son seuil (25, 50, 75, 100 %), comme sur
 * l'écran Montagne 3D. Les tâches rattachées à un camp servent seulement à
 * les regrouper : elles ne décident plus du franchissement.
 *
 * Fonctions pures, sans Firestore : testables seules (voir test/camps.test.js).
 * La fenêtre après fusion (utils/mergeEvent.js) et le trigger onTaskWrite
 * (triggers/tasks.js) s'appuient tous deux sur isCampCrossed.
 */

/** Seuils des camps de base, en pourcentage de progression. */
const CAMP_THRESHOLDS = [25, 50, 75, 100];

/** Un camp est franchi dès que la progression atteint son seuil. */
function isCampCrossed(progress, threshold) {
  const p = Number(progress) || 0;
  const t = Number(threshold);
  if (!Number.isFinite(t)) return false;
  return p >= t;
}

/**
 * Camps dont le statut doit changer pour suivre la progression.
 * Renvoie [{ id, name, threshold, status, crossedNow }] :
 *  - status : le statut à écrire (COMPLETED ou PENDING) ;
 *  - crossedNow : true quand le camp vient d'être franchi (entrée d'activité).
 * Un camp redevient PENDING si la progression retombe sous son seuil
 * (nouvelles tâches ajoutées) : la montagne 3D le montre alors non atteint.
 *
 * @param {{id: string, name?: string, threshold: number, status?: string}[]} milestones
 * @param {number} progress pourcentage arrondi du projet
 */
function campStatusChanges(milestones, progress) {
  const changes = [];
  for (const m of milestones || []) {
    if (!m || !Number.isFinite(Number(m.threshold))) continue;
    const crossed = isCampCrossed(progress, m.threshold);
    const wasCompleted = m.status === 'COMPLETED';
    if (crossed === wasCompleted) continue;
    changes.push({
      id: m.id,
      name: m.name ? String(m.name).slice(0, 80) : null,
      threshold: Number(m.threshold),
      status: crossed ? 'COMPLETED' : 'PENDING',
      crossedNow: crossed,
    });
  }
  return changes.sort((a, b) => a.threshold - b.threshold);
}

module.exports = {
  CAMP_THRESHOLDS,
  isCampCrossed,
  campStatusChanges,
};
