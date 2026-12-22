/**
 * Trigger Firestore : se déclenche à chaque modification d'une tâche.
 * Recalcule automatiquement la progression du projet et aligne les camps de
 * base sur leurs seuils (25, 50, 75, 100 %, décision du 22 déc. 2026).
 *
 * C'est le cœur du moteur de progression de KendeLiboso — toute la
 * logique "ligne d'ascension qui monte" part de ce trigger.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');
const { takenBy } = require('../utils/taskActivity');
const { campStatusChanges } = require('../utils/camps');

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

    const { progress, total } = await recalculateProjectProgress(projectId);

    // Camps franchis (ou de nouveau à atteindre) selon la nouvelle progression.
    await syncCamps(projectId, progress);

    // Sommet : toutes les tâches terminées.
    if (total > 0 && progress >= 100) await checkProjectCompletion(projectId);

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
  return { progress, total, done };
}

/**
 * Aligne le statut des camps sur la progression : un camp est franchi
 * (COMPLETED, avec sa date) dès que la progression atteint son seuil, et
 * redevient PENDING si elle retombe dessous. Chaque franchissement écrit une
 * entrée d'activité « Camp franchi » (animation côté frontend). La fenêtre
 * après fusion calcule ses camps franchis avec la même règle (utils/camps.js).
 */
async function syncCamps(projectId, progress) {
  const projectRef = db.collection('projects').doc(projectId);
  const milestonesSnap = await projectRef.collection('milestones').get();
  if (milestonesSnap.empty) return;

  const changes = campStatusChanges(
    milestonesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    progress,
  );
  if (changes.length === 0) return;

  const batch = db.batch();
  for (const c of changes) {
    const ref = projectRef.collection('milestones').doc(c.id);
    if (c.crossedNow) {
      batch.update(ref, { status: 'COMPLETED', completedAt: FieldValue.serverTimestamp() });
      batch.set(projectRef.collection('activity').doc(), {
        type: 'milestone',
        message: `Camp "${c.name || `${c.threshold} %`}" franchi !`,
        milestoneId: c.id,
        threshold: c.threshold,
        createdAt: FieldValue.serverTimestamp(),
      });
    } else {
      batch.update(ref, { status: 'PENDING', completedAt: FieldValue.delete() });
    }
  }
  await batch.commit();
}

/**
 * Progression à 100 % (camp du sommet franchi) : marque le projet comme
 * terminé, une seule fois, et prépare la "Cérémonie du Sommet" côté frontend.
 */
async function checkProjectCompletion(projectId) {
  const projectRef = db.collection('projects').doc(projectId);
  const current = await projectRef.get();
  if (!current.exists || current.data().status === 'COMPLETED') return;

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
