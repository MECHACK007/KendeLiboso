import type { User } from "firebase/auth";
import { doc, getDoc, type DocumentData } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { isProfileComplete } from "@/services/profile";

/**
 * N'accepte que des chemins internes ("/projects/abc"), jamais une URL
 * externe ("//site.com", "https://…") : évite les redirections ouvertes.
 */
export function safeRedirect(target: string | null | undefined): string | null {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) {
    return null;
  }
  return target;
}

/** Lien vers l'écran de profil obligatoire, en gardant la page demandée. */
export function completeProfileHref(target: string | null): string {
  const safe = safeRedirect(target);
  return safe ? `/complete-profile?redirect=${encodeURIComponent(safe)}` : "/complete-profile";
}

async function readProfile(user: User): Promise<DocumentData> {
  const snap = await getDoc(doc(db, "users", user.uid));
  // Le profil est créé par le trigger onUserCreate, parfois une seconde après
  // l'inscription : absent = nouvel utilisateur.
  return snap.exists() ? snap.data() : {};
}

/** Onboarding s'il ne l'a jamais fait et n'a aucun projet, sinon ses montagnes. */
function homeFor(data: DocumentData): string {
  const projectIds: string[] = data.projectIds ?? [];
  return projectIds.length > 0 || data.onboardedAt ? "/projects" : "/onboarding";
}

/**
 * Où envoyer l'utilisateur après connexion (CDCF Phase A, parcours du 18 déc.) :
 * 1. l'écran de profil obligatoire tant qu'il ne l'a pas validé
 *    (la page demandée est gardée pour après) ;
 * 2. la page demandée avant connexion (ex : un lien d'invitation) ;
 * 3. l'onboarding s'il ne l'a jamais fait et n'a aucun projet ;
 * 4. sinon, la liste de ses montagnes.
 */
export async function destinationAfterLogin(user: User, redirect: string | null): Promise<string> {
  const target = safeRedirect(redirect);
  try {
    const data = await readProfile(user);
    if (!isProfileComplete(data)) return completeProfileHref(target);
    return target ?? homeFor(data);
  } catch {
    // Lecture impossible : RequireProfile refera la vérification à l'arrivée.
    return target ?? "/projects";
  }
}

/** Après l'écran de profil : la page demandée, sinon onboarding ou montagnes. */
export async function destinationAfterProfile(user: User, redirect: string | null): Promise<string> {
  const target = safeRedirect(redirect);
  if (target) return target;
  try {
    return homeFor(await readProfile(user));
  } catch {
    return "/onboarding";
  }
}
