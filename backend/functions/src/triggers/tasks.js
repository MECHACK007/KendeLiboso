/**
 * Trigger Firestore : se déclenche à chaque modification d'une tâche.
 * Recalcule automatiquement la progression du projet et vérifie si
 * un jalon (camp de base) doit être marqué comme complété.
 *
 * C'est le cœur du moteur de progression de KendeLiboso — toute la
 * logique "ligne d'ascension qui monte" part de ce trigger.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { takenBy } = require('../utils/taskActivity');

exports.onTaskWrite = functions.firestore
  .document('projects/{projectId}/tasks/{taskId}')
  .onWrite(async (change, context) => {
    const { projectId } = context.params;

    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;

    // Tâche prise : personne n'y était assigné, quelqu'un l'est maintenant.
    // Entrée d'activité pour la Vue d'Élan (seules les Functions écrivent ce type).
    const taken = takenBy(before, after);
    if (taken) {
      await db.collection('projects').doc(projectId).collection('activity').add({
        type: 'task_taken',
        message: `#task-${after.number} prise`,
        taskId: context.params.taskId,
        taskNumber: after.number ?? null,
        taskTitle: String(after.title || '').slice(0, 140),
        assignees: taken,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    // Évite les boucles infinies : si rien n'a changé sur le champ status, on sort
    if (before && after && before.status === after.status) return null;

    await recalculateProjectProgress(projectId);

    // Si la tâche vient d'être marquée DONE, on vérifie les jalons
    if (after && after.status === 'DONE' && after.milestoneId) {
      await checkMilestoneCompletion(projectId, after.milestoneId);
    }

    return null;
  });

/**
 * Recalcule le pourcentage de progression global du projet à partir
 * du ratio tâches DONE / tâches totales, puis met à jour le document projet.
 */
async function recalculateProjectProgress(projectId) {
  const tasksSnap = await db.collection('projects').doc(projectId)
    .collection('tasks').get();

  // Dernière tâche supprimée : la montagne revient à 0 au lieu de garder
  // l'ancien pourcentage.
  const total = tasksSnap.size;
  const done = tasksSnap.docs.filter(d => d.data().status === 'DONE').length;
  const progress = total === 0 ? 0 : Math.round((done / total) * 100);

  await db.collection('projects').doc(projectId).update({
    progress,
    tasksTotal: total,
    tasksDone: done,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Vérifie si toutes les tâches d'un jalon sont terminées.
 * Si oui, marque le jalon COMPLETED et déclenche l'activité associée
 * (utilisée côté frontend pour l'animation "Franchissement de Camp").
 */
async function checkMilestoneCompletion(projectId, milestoneId) {
  const milestoneRef = db.collection('projects').doc(projectId)
    .collection('milestones').doc(milestoneId);
  const milestoneSnap = await milestoneRef.get();
  if (!milestoneSnap.exists || milestoneSnap.data().status === 'COMPLETED') return;

  const tasksSnap = await db.collection('projects').doc(projectId)
    .collection('tasks').where('milestoneId', '==', milestoneId).get();

  if (tasksSnap.empty) return;

  const allDone = tasksSnap.docs.every(d => d.data().status === 'DONE');
  if (!allDone) return;

  await milestoneRef.update({
    status: 'COMPLETED',
    completedAt: FieldValue.serverTimestamp(),
  });

  await db.collection('projects').doc(projectId).collection('activity').add({
    type: 'milestone',
    message: `Camp "${milestoneSnap.data().name}" franchi !`,
    milestoneId,
    createdAt: FieldValue.serverTimestamp(),
  });

  // Vérifie si c'était le DERNIER jalon -> déclenche la cérémonie du sommet
  await checkProjectCompletion(projectId);
}

/**
 * Si tous les jalons du projet sont COMPLETED, marque le projet comme
 * terminé et prépare les données pour la "Cérémonie du Sommet" côté frontend.
 */
async function checkProjectCompletion(projectId) {
  const milestonesSnap = await db.collection('projects').doc(projectId)
    .collection('milestones').get();

  if (milestonesSnap.empty) return;

  const allCompleted = milestonesSnap.docs.every(d => d.data().status === 'COMPLETED');
  if (!allCompleted) return;

  const projectRef = db.collection('projects').doc(projectId);
  await projectRef.update({
    status: 'COMPLETED',
    completedAt: FieldValue.serverTimestamp(),
    ceremonyPending: true, // Le frontend détecte ce flag pour lancer l'animation
  });

  // Attribution du badge "Sommet Atteint" à tous les membres du projet
  const projectSnap = await projectRef.get();
  const project = projectSnap.data();
  const allMembers = [project.ownerId, ...(project.members || [])];

  const batch = db.batch();
  for (const uid of allMembers) {
    const badgeRef = db.collection('users').doc(uid)
      .collection('badges').doc(`summit_${projectId}`);
    batch.set(badgeRef, {
      type: 'SUMMIT',
      projectId,
      projectName: project.name,
      earnedAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
}
