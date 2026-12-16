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

export const createGithubWebhook = httpsCallable<
  { projectId: string; owner: string; repo: string },
  { success: boolean; webhookId?: number }
>(functions, "createGithubWebhook");
