/**
 * Écran GitHub d'un projet — décisions du 22 décembre 2026 :
 * - le chef lie un dépôt et choisit la branche suivie (develop par défaut) ;
 * - seule une fusion dans cette branche faite par le chef rend une tâche
 *   Terminée et fait monter la montagne ;
 * - projet solo : un push direct du chef sur la branche suivie compte aussi.
 *
 * Le dépôt lié (project.githubRepo) n'est écrit que par les Cloud Functions :
 * l'écran passe par elles, jamais par une écriture Firestore directe.
 */
import { FirebaseError } from "firebase/app";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { authErrorMessage } from "@/lib/authErrors";
import type { Project } from "@/lib/types";
import type { GithubBranch } from "./functions";

export const DEFAULT_TRACKED_BRANCH = "develop";

/** Branche suivie du projet lié, develop par défaut. */
export function trackedBranchOf(project: Project): string {
  return project.githubRepo?.trackedBranch ?? project.githubRepo?.defaultBranch ?? DEFAULT_TRACKED_BRANCH;
}

/** Projet solo : le chef seul (members ne contient pas le chef). */
export function isSoloProject(project: Project): boolean {
  return (project.members ?? []).length === 0;
}

export function repoFullName(project: Project): string | null {
  const r = project.githubRepo;
  if (!r) return null;
  return r.fullName ?? `${r.owner}/${r.name}`;
}

/** Page GitHub des règles de protection de branche du dépôt. */
export function branchProtectionUrl(fullName: string): string {
  return `https://github.com/${fullName}/settings/branches`;
}

/** Branche proposée au départ : develop si elle existe, sinon la branche par défaut du dépôt. */
export function suggestedBranch(branches: GithubBranch[], repoDefault: string): string {
  if (branches.some((b) => b.name === DEFAULT_TRACKED_BRANCH)) return DEFAULT_TRACKED_BRANCH;
  return repoDefault || branches[0]?.name || DEFAULT_TRACKED_BRANCH;
}

/** develop en tête, puis la branche par défaut, puis l'ordre alphabétique. */
export function sortBranches(branches: GithubBranch[], repoDefault: string): GithubBranch[] {
  const rank = (name: string) => (name === DEFAULT_TRACKED_BRANCH ? 0 : name === repoDefault ? 1 : 2);
  return [...branches].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** Identifiant GitHub du compte lié (users/{uid}.githubUsername), en temps réel. null = non lié. */
export function watchGithubLogin(uid: string, onChange: (login: string | null) => void): () => void {
  return onSnapshot(
    doc(db, "users", uid),
    (snap) => onChange((snap.exists() && (snap.data().githubUsername as string | undefined)) || null),
    () => onChange(null),
  );
}

/** Le serveur demande une nouvelle connexion GitHub (token absent, expiré ou révoqué). */
export function needsGithubReconnect(err: unknown): boolean {
  if (!(err instanceof FirebaseError)) return false;
  const reason = (err as FirebaseError & { details?: { reason?: string } }).details?.reason;
  return reason === "github-token-missing" || reason === "github-token-invalid";
}

/** Message à afficher, ou null (fenêtre GitHub fermée volontairement). */
export function githubErrorMessage(err: unknown): string | null {
  if (err instanceof FirebaseError) {
    if (err.code === "auth/user-mismatch") return "Reconnecte-toi avec le même compte GitHub que celui déjà lié.";
    if (err.code.startsWith("auth/")) return authErrorMessage(err);
    if (err.code.startsWith("functions/")) {
      // Les messages des Cloud Functions de l'écran GitHub sont écrits pour l'utilisateur.
      // Erreur imprévue côté serveur : le SDK ne transmet alors que « INTERNAL ».
      if (err.code === "functions/unavailable" || err.message.toUpperCase() === "INTERNAL")
        return "GitHub ou le serveur ne répond pas. Réessaie dans un instant.";
      return err.message;
    }
  }
  return "Une erreur est survenue. Réessaie dans un instant.";
}
