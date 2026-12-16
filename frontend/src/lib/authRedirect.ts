import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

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

/**
 * Où envoyer l'utilisateur après connexion (CDCF Phase A) :
 * 1. la page demandée avant connexion (ex : un lien d'invitation) ;
 * 2. l'onboarding s'il ne l'a jamais fait et n'a aucun projet (première connexion) ;
 * 3. sinon, la liste de ses montagnes.
 */
export async function destinationAfterLogin(user: User, redirect: string | null): Promise<string> {
  const target = safeRedirect(redirect);
  if (target) return target;

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    // Le profil est créé par le trigger onUserCreate, parfois une seconde après
    // l'inscription : absent = nouvel utilisateur.
    const data = snap.exists() ? snap.data() : {};
    const projectIds: string[] = data.projectIds ?? [];
    return projectIds.length > 0 || data.onboardedAt ? "/projects" : "/onboarding";
  } catch {
    return "/projects";
  }
}
