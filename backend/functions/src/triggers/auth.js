/**
 * Triggers liés au cycle de vie d'un compte Firebase Auth.
 * onCreate : initialise le profil Firestore de l'utilisateur.
 * onDelete : nettoie ses données (RGPD-friendly).
 */
const functions = require('firebase-functions');
const { db, FieldValue } = require('../admin');

exports.onUserCreate = functions.auth.user().onCreate(async (user) => {
  const provider = user.providerData[0]?.providerId || 'password';

  await db.collection('users').doc(user.uid).set({
    uid: user.uid,
    email: user.email || null,
    displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Utilisateur'),
    photoURL: user.photoURL || null,
    provider, // 'google.com' | 'github.com' | 'password'
    role: 'collaborator', // rôle par défaut, ajusté à la création/jonction de projet
    projectIds: [],
    notifPrefs: {
      email: true,
      push: true,
      milestoneReached: true,
    },
    createdAt: FieldValue.serverTimestamp(),
    lastActiveAt: FieldValue.serverTimestamp(),
  }, { merge: true });
});

exports.onUserDelete = functions.auth.user().onDelete(async (user) => {
  // On ne supprime pas l'historique d'activité (intégrité des projets
  // partagés) mais on anonymise les données personnelles directes.
  await db.collection('users').doc(user.uid).set({
    email: null,
    displayName: 'Utilisateur supprimé',
    photoURL: null,
    deletedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
});
