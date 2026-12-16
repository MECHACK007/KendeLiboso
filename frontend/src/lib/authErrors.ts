import { FirebaseError } from "firebase/app";

const MESSAGES: Record<string, string> = {
  "auth/invalid-email": "Adresse email invalide.",
  "auth/missing-password": "Saisis ton mot de passe.",
  "auth/invalid-credential": "Email ou mot de passe incorrect.",
  "auth/wrong-password": "Email ou mot de passe incorrect.",
  "auth/user-not-found": "Email ou mot de passe incorrect.",
  "auth/user-disabled": "Ce compte a été désactivé.",
  "auth/email-already-in-use": "Un compte existe déjà avec cet email. Connecte-toi.",
  "auth/weak-password": "Mot de passe trop faible (8 caractères minimum).",
  "auth/too-many-requests": "Trop de tentatives. Réessaie dans quelques minutes.",
  "auth/network-request-failed": "Problème de connexion réseau. Vérifie ta connexion.",
  "auth/popup-blocked": "La fenêtre de connexion a été bloquée par le navigateur. Autorise les popups.",
  "auth/credential-already-in-use":
    "Ce compte GitHub est déjà lié à un autre compte KendeLiboso.",
  "auth/provider-already-linked": "Un compte GitHub est déjà lié à ton profil.",
  "auth/requires-recent-login": "Par sécurité, reconnecte-toi puis réessaie.",
  "auth/account-exists-with-different-credential":
    "Un compte existe déjà avec cet email via une autre méthode. Connecte-toi avec celle-ci.",
};

// Fermeture volontaire de la popup : pas un vrai problème, aucun message.
const SILENT = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);

/** Message en français, ou null s'il n'y a rien à afficher. */
export function authErrorMessage(error: unknown): string | null {
  if (error instanceof FirebaseError) {
    if (SILENT.has(error.code)) return null;
    return MESSAGES[error.code] ?? "La connexion a échoué. Réessaie.";
  }
  return "Une erreur inattendue est survenue. Réessaie.";
}
