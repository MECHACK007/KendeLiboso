/**
 * Appels typés vers les Cloud Functions callable du backend
 * (backend/functions/index.js).
 */
import { httpsCallable } from "firebase/functions";
import { functions } from "@/lib/firebase";

export const sendInvite = httpsCallable<
  { projectId: string; email: string; role: "collaborator" | "observer"; message?: string },
  { success: boolean; token: string }
>(functions, "sendInvite");

export const acceptInvite = httpsCallable<
  { projectId: string; token: string },
  { success: boolean }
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
