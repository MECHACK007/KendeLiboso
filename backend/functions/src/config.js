/**
 * Configuration des Cloud Functions : paramètres et secrets (Firebase params).
 *
 * Remplace functions.config(), que Firebase retire : les déploiements qui
 * l'utilisent échouent à partir de mars 2027.
 *
 *   - Secrets (Cloud Secret Manager) : jamais dans le dépôt.
 *       firebase functions:secrets:set GITHUB_WEBHOOK_SECRET
 *       firebase functions:secrets:set SMTP_PASS
 *     Chaque fonction qui lit un secret le déclare dans runWith({ secrets }).
 *   - Paramètres (valeurs non secrètes) : functions/.env.<id-du-projet>,
 *     par exemple functions/.env.kendeliboso-prod (voir functions/.env.example).
 *
 * En local (émulateurs) : functions/.secret.local et functions/.env.local,
 * non versionnés. Lire .value() uniquement pendant l'exécution d'une fonction,
 * jamais au chargement du module.
 */
const { defineInt, defineSecret, defineString } = require('firebase-functions/params');

// ── Secrets ──
/** Secret partagé avec GitHub pour vérifier la signature des webhooks. */
const GITHUB_WEBHOOK_SECRET = defineSecret('GITHUB_WEBHOOK_SECRET');
/** Mot de passe (ou clé d'API) du serveur SMTP des e-mails d'invitation. */
const SMTP_PASS = defineSecret('SMTP_PASS');

// ── Paramètres ──
const GITHUB_WEBHOOK_URL = defineString('GITHUB_WEBHOOK_URL', {
  default: '',
  description: 'URL publique de la fonction githubWebhook (vide : URL us-central1 par défaut).',
});
const SMTP_HOST = defineString('SMTP_HOST', {
  default: 'smtp.sendgrid.net',
  description: 'Serveur SMTP des e-mails d\'invitation.',
});
const SMTP_PORT = defineInt('SMTP_PORT', {
  default: 587,
  description: 'Port du serveur SMTP.',
});
const SMTP_USER = defineString('SMTP_USER', {
  default: '',
  description: 'Identifiant SMTP (ex. « apikey » pour SendGrid).',
});
const KMS_KEY_NAME = defineString('KMS_KEY_NAME', {
  default: '',
  description: 'Clé Cloud KMS qui chiffre les tokens GitHub : projects/…/locations/global/keyRings/…/cryptoKeys/….',
});

module.exports = {
  GITHUB_WEBHOOK_SECRET,
  SMTP_PASS,
  GITHUB_WEBHOOK_URL,
  SMTP_HOST,
  SMTP_PORT,
  SMTP_USER,
  KMS_KEY_NAME,
};
