/**
 * Authentification — CDCF v2.0 §1.2.
 * Email/Password, Google et GitHub. Le token GitHub est transmis
 * immédiatement à la Cloud Function linkGithubAccount (chiffrement KMS)
 * et n'est jamais conservé côté client.
 */
import {
  GithubAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  linkWithPopup,
  reauthenticateWithPopup,
  type UserCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
} from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { linkGithubAccount } from "./functions";

const githubProvider = new GithubAuthProvider();
githubProvider.addScope("repo");
githubProvider.addScope("read:user");
githubProvider.addScope("user:email");

/**
 * Transmet le token GitHub à linkGithubAccount (chiffrement KMS côté serveur).
 * Renvoie false si l'enregistrement a échoué : la connexion reste valide
 * (toujours le cas en local, pas de KMS dans les émulateurs) et la liaison
 * pourra être refaite depuis les Paramètres.
 */
async function storeGithubToken(result: UserCredential): Promise<boolean> {
  const credential = GithubAuthProvider.credentialFromResult(result);
  const githubInfo = result.user.providerData.find((p) => p.providerId === "github.com");
  if (!credential?.accessToken || !githubInfo) return false;
  try {
    await linkGithubAccount({
      githubAccessToken: credential.accessToken,
      // username = login GitHub (ex : "mb007"), fourni par l'OAuth GitHub
      githubUsername: getAdditionalUserInfo(result)?.username ?? githubInfo.displayName ?? "",
      githubId: githubInfo.uid,
      githubAvatarUrl: githubInfo.photoURL ?? result.user.photoURL ?? "",
    });
    return true;
  } catch (err) {
    console.warn("Liaison du compte GitHub impossible :", err);
    return false;
  }
}

export async function signInWithGithub() {
  const result = await signInWithPopup(auth, githubProvider);
  await storeGithubToken(result);
  return result.user;
}

/** Utilisateur déjà connecté (email/Google) : ajoute GitHub à son compte. */
export async function linkGithubToCurrentUser(): Promise<{ tokenStored: boolean }> {
  if (!auth.currentUser) throw new Error("Aucun utilisateur connecté");
  const result = await linkWithPopup(auth.currentUser, githubProvider);
  return { tokenStored: await storeGithubToken(result) };
}

/**
 * Écran GitHub : enregistre un token GitHub neuf (premier lien, token
 * expiré ou révoqué). Si GitHub est déjà lié au compte, on repasse par la
 * fenêtre GitHub sans le lier une seconde fois.
 */
export async function reconnectGithub(): Promise<{ tokenStored: boolean }> {
  const user = auth.currentUser;
  if (!user) throw new Error("Aucun utilisateur connecté");
  const linked = user.providerData.some((p) => p.providerId === "github.com");
  const result = linked ? await reauthenticateWithPopup(user, githubProvider) : await linkWithPopup(user, githubProvider);
  return { tokenStored: await storeGithubToken(result) };
}

export function signInWithGoogle() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

export function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

/**
 * Inscription email : crée le compte puis enregistre le nom choisi.
 * Le trigger onUserCreate (qui crée users/{uid}) ne connaît pas encore ce
 * nom au moment où il s'exécute : on l'écrit aussi dans le profil Firestore,
 * et le trigger ne remplace pas un champ déjà présent.
 */
export async function signUpWithEmail(displayName: string, email: string, password: string) {
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  try {
    await updateProfile(user, { displayName });
    await setDoc(doc(db, "users", user.uid), { displayName }, { merge: true });
  } catch (err) {
    // Le compte existe : on ne bloque pas l'inscription pour le nom,
    // modifiable plus tard depuis le Profil.
    console.warn("Enregistrement du nom impossible :", err);
  }
  return user;
}

export const signOut = () => fbSignOut(auth);
