/**
 * Entrées d'activité liées aux tâches (fonctions pures, testées).
 * Utilisé par le trigger onTaskWrite pour le fil de la Vue d'Élan.
 */

/** Nombre maximal de personnes assignées à une tâche (règles Firestore). */
const MAX_ASSIGNEES = 5;

/**
 * Personnes qui viennent de prendre une tâche libre : assignedTo passe de vide
 * à non vide sur une tâche existante et pas encore terminée. null sinon.
 * Une tâche créée déjà assignée n'est pas « prise ».
 */
function takenBy(before, after) {
  if (!before || !after || after.status === 'DONE') return null;
  const was = Array.isArray(before.assignedTo) ? before.assignedTo : [];
  const now = Array.isArray(after.assignedTo) ? after.assignedTo.filter((u) => typeof u === 'string') : [];
  if (was.length > 0 || now.length === 0) return null;
  return now.slice(0, MAX_ASSIGNEES);
}

module.exports = { takenBy };
