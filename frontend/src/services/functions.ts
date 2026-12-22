/**
 * Appels typés vers les Cloud Functions callable du backend
 * (backend/functions/index.js).
 */
import { httpsCallable } from "firebase/functions";
import { functions } from "@/lib/firebase";

/* ── Équipe et invitations (lien + code de 30 minutes, 5 essais) ── */

/** Chef : invite par e-mail. Une invitation déjà en attente reçoit un nouveau code. */
export const sendInvite = httpsCallable<
  { projectId: string; email: string; role?: "collaborator"; message?: string },
  { success: boolean; inviteId: string; reused: boolean }
>(functions, "sendInvite");

/** Chef : nouveau code (30 minutes, essais remis à zéro) et nouvel e-mail. */
export const resendInvite = httpsCallable<{ projectId: string; inviteId: string }, { success: boolean }>(
  functions,
  "resendInvite",
);

export const cancelInvite = httpsCallable<{ projectId: string; inviteId: string }, { success: boolean }>(
  functions,
  "cancelInvite",
);

export type InvitePreviewState =
  | "pending"
  | "member"
  | "used"
  | "cancelled"
  | "expired"
  | "wrong-email"
  | "not-found";

export interface InvitePreview {
  state: InvitePreviewState;
  projectName?: string;
  /** « am•••@gmail.com » : l'adresse invitée, masquée. */
  maskedEmail?: string;
  emailMatches?: boolean;
  /* Seulement quand state = pending (et la bonne adresse). */
  inviterName?: string;
  message?: string;
  codeState?: "valid" | "expired" | "locked" | "none";
  codeExpiresAt?: number | null;
  attemptsLeft?: number;
  canRequestCode?: boolean;
}

/** Personne invitée : ce que la page du lien affiche. */
export const getInvitePreview = httpsCallable<{ projectId: string; inviteId: string }, InvitePreview>(
  functions,
  "getInvitePreview",
);

/** Personne invitée : un nouveau code, envoyé à l'adresse invitée uniquement. */
export const requestInviteCode = httpsCallable<{ projectId: string; inviteId: string }, { success: boolean }>(
  functions,
  "requestInviteCode",
);

/** Personne invitée : saisie du code pour rejoindre la cordée. */
export const acceptInvite = httpsCallable<
  { projectId: string; inviteId: string; code: string },
  { success: boolean; projectId: string; alreadyMember?: boolean }
>(functions, "acceptInvite");

export const linkGithubAccount = httpsCallable<
  { githubAccessToken: string; githubUsername: string; githubId: string; githubAvatarUrl: string },
  { success: boolean }
>(functions, "linkGithubAccount");

/* ── Écran GitHub d'un projet (réservé au chef) ── */

export interface GithubRepoSummary {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  pushedAt: string | null;
}

export interface GithubBranch {
  name: string;
  protected: boolean;
}

export interface GithubLinkResult {
  success: boolean;
  trackedBranch: string;
  trackedBranchProtected: boolean;
}

/** Dépôts dont le chef est administrateur (nécessaire pour créer le webhook). */
export const listGithubRepos = httpsCallable<{ projectId: string }, { repos: GithubRepoSummary[] }>(
  functions,
  "listGithubRepos",
);

export const listGithubBranches = httpsCallable<
  { projectId: string; owner: string; repo: string },
  { defaultBranch: string; branches: GithubBranch[] }
>(functions, "listGithubBranches");

/** Lie le dépôt et sa branche suivie, et crée (ou remet à jour) le webhook. */
export const createGithubWebhook = httpsCallable<
  { projectId: string; owner: string; repo: string; branch: string },
  GithubLinkResult & { webhookId: number; fullName: string }
>(functions, "createGithubWebhook");

export const updateGithubBranch = httpsCallable<{ projectId: string; branch: string }, GithubLinkResult>(
  functions,
  "updateGithubBranch",
);
