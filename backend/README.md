# KendeLiboso — Backend Firebase (MET-Tech)

Backend complet, sécurisé, prêt à déployer pour KendeLiboso.
Architecture : Firebase Cloud Functions (Node.js) + Firestore + Storage.

## Arborescence

```
kendeliboso-backend/
├── firebase.json              # Config globale du projet Firebase
├── firestore.rules            # Règles de sécurité Firestore (lecture/écriture)
├── firestore.indexes.json     # Index composés requis
├── storage.rules              # Règles de sécurité Storage
├── .env.example                # Doc des variables de config à définir
└── functions/
    ├── package.json
    ├── index.js                # Point d'entrée — exporte toutes les fonctions
    └── src/
        ├── admin.js             # Init Firebase Admin SDK (singleton)
        ├── utils/
        │   ├── security.js      # Vérif HMAC, contrôle de rôles, sanitisation
        │   ├── rateLimit.js      # Limitation de débit anti-abus
        │   ├── github.js         # Appels API GitHub avec le token du chef
        │   ├── githubRules.js    # Règle de fusion du 22 déc. 2026 (fonctions pures, testées)
        │   ├── inviteCode.js     # Code d'invitation : 30 min, 5 essais (fonctions pures, testées)
        │   └── invites.js        # Stockage des invitations, code haché, e-mail
        ├── triggers/
        │   ├── tasks.js          # Recalcule progression + jalons + cérémonie sommet
        │   └── auth.js           # Création/suppression de profil utilisateur
        └── http/
            ├── githubWebhook.js       # Webhook GitHub (signature vérifiée)
            ├── sendInvite.js          # Chef : inviter, renvoyer un code, annuler
            ├── acceptInvite.js        # Invité : aperçu, nouveau code, rejoindre avec le code
            ├── linkGithubAccount.js   # Liaison + chiffrement token GitHub
            ├── githubRepos.js         # Listes des dépôts et branches (écran GitHub)
            └── createGithubWebhook.js # Liaison dépôt + branche suivie, webhook, changement de branche
```

---

## 0. Développement local (émulateurs, sans projet Firebase réel)

Prérequis : `npm install -g firebase-tools` et Java.

```bash
cd functions && npm install && cd ..
npm run emulators        # = firebase emulators:start --project demo-kendeliboso
```

- Interface des émulateurs : http://127.0.0.1:4000
- Le projet `demo-kendeliboso` est fictif : rien n'est envoyé chez Google, rien n'est facturé.
- `functions/.secret.local` et `functions/.env.local` (non versionnés) fournissent
  des valeurs factices aux secrets et paramètres en local, par exemple
  `GITHUB_WEBHOOK_SECRET=test-secret` dans `.secret.local`.
- Node 24 (même version que les fonctions déployées, et celle que demande le SDK web Firebase).
- Frontend : `frontend/.env.local` avec `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true`.
- Limites : connexion Google/GitHub simulée, pas d'emails envoyés,
  webhooks GitHub non joignables, chiffrement KMS indisponible.

---

## 1. Étapes d'implémentation — dans l'ordre exact

### Étape 1 — Prérequis

```bash
npm install -g firebase-tools
firebase login
```

### Étape 2 — Créer le projet Firebase

1. [console.firebase.google.com](https://console.firebase.google.com) → **Ajouter un projet** → `kendeliboso-prod`
2. Activer **Authentication** → méthodes : Email/Password, Google, GitHub
3. Activer **Firestore Database** → mode production (les règles ci-incluses gèrent la sécurité)
4. Activer **Storage**
5. Passer au plan **Blaze** (requis pour appeler des APIs externes comme GitHub depuis les Functions)

### Étape 3 — Lier le dossier local

```bash
cd kendeliboso-backend
firebase use --add
# Sélectionner kendeliboso-prod
```

### Étape 4 — Installer les dépendances

```bash
cd functions
npm install
npm install @google-cloud/kms   # nécessaire pour le chiffrement des tokens GitHub
```

### Étape 5 — Créer la clé de chiffrement Cloud KMS (tokens GitHub)

```bash
gcloud kms keyrings create kendeliboso-ring --location=global
gcloud kms keys create github-tokens \
  --location=global \
  --keyring=kendeliboso-ring \
  --purpose=encryption
```

### Étape 6 — Créer l'OAuth App GitHub

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**
2. Homepage URL : `https://kendeliboso.io`
3. Callback URL : `https://kendeliboso-prod.firebaseapp.com/__/auth/handler`
4. Copier le **Client ID** et générer un **Client Secret**
5. Dans Firebase Console → Authentication → Sign-in method → GitHub → coller ces valeurs

### Étape 7 — Configurer les secrets et paramètres serveur

`functions.config()` n'est plus utilisé (Firebase le retire, les déploiements qui
s'en servent échouent à partir de mars 2027). Tout passe par les *params* Firebase,
déclarés dans `functions/src/config.js`. Voir `.env.example` pour le détail.

Secrets (Cloud Secret Manager, la CLI demande la valeur, rien dans le dépôt) :

```bash
openssl rand -hex 32                              # valeur à coller pour le secret du webhook
firebase functions:secrets:set GITHUB_WEBHOOK_SECRET
firebase functions:secrets:set SMTP_PASS          # clé SMTP (ex. clé d'API SendGrid)
```

Paramètres non secrets : copier `functions/.env.example` en
`functions/.env.kendeliboso-prod` (nom = identifiant du projet Firebase) et le remplir :

```bash
SMTP_HOST=smtp.sendgrid.net
SMTP_PORT=587
SMTP_USER=apikey
KMS_KEY_NAME=projects/kendeliboso-prod/locations/global/keyRings/kendeliboso-ring/cryptoKeys/github-tokens
GITHUB_WEBHOOK_URL=
```

Projet déjà configuré avec l'ancienne méthode (`functions:config:set`) : relire
les valeurs avec `firebase functions:config:get`, les reporter comme ci-dessus,
puis redéployer. Les anciennes valeurs ne sont plus lues.

### Étape 8 — Tester en local avec les émulateurs

```bash
firebase emulators:start
```

Ouvre `http://localhost:4000` pour l'interface des émulateurs (Firestore, Auth, Functions).

### Étape 9 — Déployer

```bash
firebase deploy --only firestore:rules,firestore:indexes,storage:rules
firebase deploy --only functions
```

### Étape 10 — Récupérer l'URL du webhook et finaliser la config

Si l'URL réelle de `githubWebhook` (affichée à la fin du déploiement) n'est pas
`https://us-central1-<projet>.cloudfunctions.net/githubWebhook`, la mettre dans
`GITHUB_WEBHOOK_URL` de `functions/.env.kendeliboso-prod`, puis :

```bash
firebase deploy --only functions:createGithubWebhook
```

---

## 2. Comment appeler ces fonctions depuis le frontend React

```javascript
import { httpsCallable } from 'firebase/functions';
import { functions } from './services/firebase';

// Invitations (lien + code de 30 minutes, 5 essais — voir plus bas)
const sendInvite = httpsCallable(functions, 'sendInvite');
await sendInvite({ projectId: 'proj_abc', email: 'jean@example.com', message: 'Rejoins notre équipe !' });
// Chef : resendInvite / cancelInvite { projectId, inviteId }
// Invité : getInvitePreview / requestInviteCode { projectId, inviteId },
//          acceptInvite { projectId, inviteId, code }

// Lier le compte GitHub (juste après signInWithPopup)
const linkGithub = httpsCallable(functions, 'linkGithubAccount');
await linkGithub({
  githubAccessToken: credential.accessToken,
  githubUsername: user.reloadUserInfo.screenName,
  githubId: user.providerData[0].uid,
  githubAvatarUrl: user.photoURL,
});

// Écran GitHub (chef du projet uniquement)
const listRepos = httpsCallable(functions, 'listGithubRepos');        // { projectId }
const listBranches = httpsCallable(functions, 'listGithubBranches');  // { projectId, owner, repo }
const createWebhook = httpsCallable(functions, 'createGithubWebhook');
await createWebhook({ projectId: 'proj_abc', owner: 'MET-Tech', repo: 'kendeliboso-site', branch: 'develop' });
const updateBranch = httpsCallable(functions, 'updateGithubBranch');  // { projectId, branch }
```

### Règle de progression GitHub (décisions du 22 déc. 2026)

| Événement GitHub qui cite `#task-N` | Effet |
|---|---|
| Push sur une branche de travail | En cours |
| PR ouverte (hors brouillon) | En revue |
| PR fusionnée dans la branche suivie (`develop` par défaut) **par le chef** | Terminée, la montagne monte |
| Projet solo : push direct du chef sur la branche suivie | Terminée |
| Fusion par un collaborateur, ou dans une autre branche | Rien (une ligne d'activité l'explique) |

Le chef est reconnu par `users/{ownerId}.githubId`, posé par `linkGithubAccount`.
À la fusion, les tâches visées sont celles citées dans le titre ou la description
de la PR, et celles citées par les commits déjà reçus sur sa branche.
Tests : `cd functions && npm test` (Node 24, aucune dépendance). Lint : `npm run lint` (ESLint 10).

---

### Invitations (décisions du 22 déc. 2026)

- Rejoindre = le lien de l'e-mail (`/invite/{projectId}/{inviteId}`) **et** le code
  à 6 caractères du même e-mail, valable **30 minutes**, **5 essais**. Après 5 essais
  faux, le code est bloqué : le chef renvoie un code, ou l'invité en redemande un
  depuis la page du lien (envoyé à l'adresse invitée uniquement, 1 par minute,
  8 codes au plus par invitation). Le lien reste valable 7 jours, prolongé à chaque code.
- Seule l'empreinte du code (SHA-256 salé) est stockée, dans `_inviteSecrets`,
  illisible par tout client, chef compris.
- L'adresse du compte connecté doit être celle de l'invitation, comparée sans
  tenir compte des majuscules. Un compte sans adresse e-mail ne peut pas rejoindre.
- Rôles : chef et collaborateur. L'observateur est reporté (sendInvite le refuse).
- Les invitations d'avant ce changement (sans code) s'affichent comme expirées :
  le chef les renvoie depuis l'écran Équipe.

## 3. Récapitulatif des mesures de sécurité implémentées

| Risque | Protection mise en place |
|---|---|
| Falsification de webhook GitHub | Vérification de signature HMAC-SHA256 (`timingSafeEqual`) |
| Vol du token GitHub | Chiffrement Cloud KMS, jamais stocké en clair, jamais renvoyé au client |
| Accès non autorisé aux données | Règles Firestore par rôle (Admin / Collaborateur / Observateur) sur CHAQUE collection |
| Élévation de privilège côté Cloud Function | Double vérification : règles Firestore + `assertIsProjectAdmin`/`assertIsProjectMember` dans le code |
| Spam d'invitations / abus webhook | Rate limiting Firestore (10 invitations/min, 60 events webhook/min par repo) |
| Injection XSS via champs texte | Sanitisation (`sanitizeText`) avant toute écriture Firestore |
| Modification arbitraire d'une tâche par un collaborateur | Règles Firestore limitent les champs modifiables (`status`, `updatedAt` uniquement) |
| Usurpation d'une invitation | Vérification que l'email du compte connecté correspond à l'email invité |
| Fuite de secrets dans le code | Secrets dans Cloud Secret Manager (`defineSecret`), jamais en dur, `_secrets` illisible côté client |
| Désactivation du webhook par erreurs répétées | La fonction renvoie toujours HTTP 200 à GitHub même en cas d'erreur interne traitée |

---

## 4. Prochaines étapes suggérées

1. Ajouter des tests unitaires avec `firebase-functions-test` (dossier `functions/test/`)
2. Mettre en place GitHub Actions pour le déploiement automatique sur push vers `main`
3. Ajouter Sentry ou Cloud Error Reporting pour le monitoring des erreurs en production
4. Configurer Firebase App Check pour bloquer les appels venant de clients non autorisés

---

© MET-Tech — MB007 Mechack Bangoulou. Tous droits réservés.
