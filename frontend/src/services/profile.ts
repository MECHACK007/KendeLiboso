/**
 * Profil users/{uid}. Le client n'écrit que les champs autorisés par
 * firestore.rules (editableProfileFields) ; le reste vient des Functions.
 */
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { CameraMode, UserProfile } from "@/lib/types";

/** null si le profil n'existe pas encore (trigger onUserCreate en cours). */
export async function getProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? ({ uid, ...snap.data() } as UserProfile) : null;
}

export function saveTeamName(uid: string, teamName: string) {
  return setDoc(doc(db, "users", uid), { teamName }, { merge: true });
}

/** Onboarding terminé : on ne le reproposera plus à la connexion. */
export function markOnboarded(uid: string) {
  return setDoc(doc(db, "users", uid), { onboardedAt: serverTimestamp() }, { merge: true });
}

/** Préférences de caméra (CDCF §3 : mode par défaut, réduction de mouvement). */
export function saveCameraPrefs(uid: string, cameraPrefs: { reduceMotion: boolean; defaultMode: CameraMode }) {
  return setDoc(doc(db, "users", uid), { cameraPrefs }, { merge: true });
}
