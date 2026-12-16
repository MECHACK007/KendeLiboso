/**
 * Fonction callable : acceptation d'une invitation.
 * L'utilisateur doit être authentifié (compte créé/connecté au préalable).
 * Ajoute son UID aux membres du projet et marque l'invitation comme acceptée.
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');

exports.acceptInvite = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Connexion requise pour accepter une invitation');
  }

  const { projectId, token } = data;
  if (!projectId || !token) {
    throw new functions.https.HttpsError('invalid-argument', 'Paramètres manquants');
  }

  const inviteRef = db.collection('projects').doc(projectId).collection('invitations').doc(token);
  const projectRef = db.collection('projects').doc(projectId);

  await db.runTransaction(async (tx) => {
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) {
      throw new functions.https.HttpsError('not-found', 'Invitation introuvable');
    }

    const invite = inviteSnap.data();

    if (invite.status !== 'PENDING') {
      throw new functions.https.HttpsError('failed-precondition', 'Cette invitation a déjà été utilisée');
    }
    if (Date.now() > invite.expiresAt) {
      throw new functions.https.HttpsError('deadline-exceeded', 'Cette invitation a expiré');
    }
    // Vérifie que l'email du compte connecté correspond à l'email invité
    // (empêche une autre personne d'utiliser un lien qui n'est pas le sien)
    if (context.auth.token.email && context.auth.token.email !== invite.email) {
      throw new functions.https.HttpsError(
        'permission-denied',
        'Cette invitation a été envoyée à une autre adresse email'
      );
    }

    const fieldToUpdate = invite.role === 'collaborator' ? 'members' : 'observers';

    tx.update(projectRef, {
      [fieldToUpdate]: FieldValue.arrayUnion(context.auth.uid),
    });

    tx.update(inviteRef, {
      status: 'ACCEPTED',
      acceptedBy: context.auth.uid,
      acceptedAt: FieldValue.serverTimestamp(),
    });

    // Ajoute le projet à la liste des projets de l'utilisateur
    const userRef = db.collection('users').doc(context.auth.uid);
    tx.set(userRef, { projectIds: FieldValue.arrayUnion(projectId) }, { merge: true });
  });

  return { success: true };
});
