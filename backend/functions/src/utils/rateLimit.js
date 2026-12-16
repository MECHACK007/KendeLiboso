/**
 * Rate limiting simple basé sur Firestore, pour les fonctions sensibles
 * (envoi d'invitation, webhook GitHub) où un appel abusif coûterait
 * cher (quota email, écritures Firestore en boucle).
 *
 * Pour un usage à très grande échelle, préférer Cloud Armor ou un
 * vrai rate limiter (Redis/Memorystore). Pour le MVP, cette approche
 * Firestore suffit largement et ne coûte rien de plus.
 */
const { db, Timestamp } = require('../admin');

const WINDOW_MS = 60 * 1000; // fenêtre glissante de 60 secondes

/**
 * @param {string} key - identifiant unique de l'action (ex: `invite_${uid}`)
 * @param {number} maxRequests - nombre max d'appels autorisés dans la fenêtre
 * @returns {Promise<boolean>} true si la requête est autorisée
 */
async function checkRateLimit(key, maxRequests = 10) {
  const ref = db.collection('_rateLimits').doc(key);
  const now = Date.now();

  return db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);

    if (!doc.exists) {
      tx.set(ref, { count: 1, windowStart: now });
      return true;
    }

    const data = doc.data();
    const elapsed = now - data.windowStart;

    if (elapsed > WINDOW_MS) {
      // Nouvelle fenêtre
      tx.set(ref, { count: 1, windowStart: now });
      return true;
    }

    if (data.count >= maxRequests) {
      return false; // Limite atteinte
    }

    tx.update(ref, { count: data.count + 1 });
    return true;
  });
}

module.exports = { checkRateLimit };
