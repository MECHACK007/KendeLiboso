/**
 * Initialisation centralisée de Firebase Admin SDK.
 * Toutes les fonctions importent `db`, `auth`, `storage` depuis ce fichier
 * pour garantir une seule instance d'app (évite les erreurs "app already exists").
 */
const admin = require('firebase-admin');

if (admin.apps.length === 0) {
  admin.initializeApp();
}

const db = admin.firestore();
const auth = admin.auth();
const storage = admin.storage();
// Import modulaire : `admin.firestore.FieldValue` est undefined dans l'émulateur
// Functions (il remplace `admin.firestore`). Ce chemin marche partout.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

// Paramètres Firestore recommandés (ignore les undefined plutôt que de crasher)
db.settings({ ignoreUndefinedProperties: true });

module.exports = { admin, db, auth, storage, FieldValue, Timestamp };
