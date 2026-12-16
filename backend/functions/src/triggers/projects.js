/**
 * Tient à jour users/{uid}.projectIds du propriétaire d'un projet.
 * Le client ne peut pas écrire ce champ lui-même (firestore.rules) :
 * sinon n'importe qui pourrait s'ajouter des projets dans son profil.
 * Les membres invités sont ajoutés par acceptInvite.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');

exports.onProjectCreate = functions.firestore
  .document('projects/{projectId}')
  .onCreate(async (snap, context) => {
    const { ownerId } = snap.data();
    if (!ownerId) return;
    await db.collection('users').doc(ownerId).set(
      { projectIds: FieldValue.arrayUnion(context.params.projectId) },
      { merge: true },
    );
  });

exports.onProjectDelete = functions.firestore
  .document('projects/{projectId}')
  .onDelete(async (snap, context) => {
    const { ownerId, members = [], observers = [] } = snap.data();
    const uids = new Set([ownerId, ...members, ...observers].filter(Boolean));
    const batch = db.batch();
    for (const uid of uids) {
      batch.set(
        db.collection('users').doc(uid),
        { projectIds: FieldValue.arrayRemove(context.params.projectId) },
        { merge: true },
      );
    }
    await batch.commit();
  });
