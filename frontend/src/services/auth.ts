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
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { linkGithubAccount } from "./functions";

const githubProvider = new GithubAuthProvider();
githubProvider.addScope("repo");
githubProvider.addScope("read:user");
githubProvider.addScope("user:email");

export async function signInWithGithub() {
  const result = await signInWithPopup(auth, githubProvider);
  const credential = GithubAuthProvider.credentialFromResult(result);
  const user = result.user;
  const githubInfo = user.providerData.find((p) => p.providerId === "github.com");

  if (credential?.accessToken && githubInfo) {
    // `screenName` n'est pas exposé dans les types publics du SDK
    const screenName = (user as unknown as { reloadUserInfo?: { screenName?: string } })
      .reloadUserInfo?.screenName;
    await linkGithubAccount({
      githubAccessToken: credential.accessToken,
      githubUsername: screenName ?? githubInfo.displayName ?? "",
      githubId: githubInfo.uid,
      githubAvatarUrl: githubInfo.photoURL ?? user.photoURL ?? "",
    });
  }
  return user;
}

export function signInWithGoogle() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

export function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function signUpWithEmail(email: string, password: string) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export const signOut = () => fbSignOut(auth);
