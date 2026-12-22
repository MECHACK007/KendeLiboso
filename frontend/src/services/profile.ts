/**
 * Profil users/{uid}. Le client n'écrit que les champs autorisés par
 * firestore.rules (editableProfileFields) ; le reste vient des Functions.
 */
import { updateProfile, type User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "@/lib/firebase";
import type { CameraMode, UserProfile } from "@/lib/types";

/** Limites partagées avec firestore.rules (validDisplayName) et storage.rules. */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 60;
const AVATAR_SIZE = 256; // px, carré
const AVATAR_SOURCE_MAX = 15 * 1024 * 1024; // fichier choisi, avant réduction

/** null si le profil n'existe pas encore (trigger onUserCreate en cours). */
export async function getProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? ({ uid, ...snap.data() } as UserProfile) : null;
}

/**
 * Profil complété = l'écran de profil obligatoire a été validé.
 * Les comptes créés avant cet écran y passent une fois, nom pré-rempli.
 */
export function isProfileComplete(data: Partial<UserProfile> | null | undefined): boolean {
  return !!data?.profileCompletedAt && typeof data.displayName === "string" && data.displayName.trim().length > 0;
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

export class AvatarError extends Error {}

/**
 * Recadre la photo choisie en carré 256 px (WebP, ou JPEG si le navigateur ne
 * sait pas encoder le WebP). Une photo de téléphone de 5 Mo devient ~20 Ko :
 * envoi rapide sur réseau mobile, et sous la limite de 2 Mo de storage.rules.
 * Le réencodage retire aussi les métadonnées (position GPS des photos).
 */
export async function prepareAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new AvatarError("Choisis une image (JPG, PNG ou WebP).");
  }
  if (file.size > AVATAR_SOURCE_MAX) {
    throw new AvatarError("Cette image est trop lourde (15 Mo maximum).");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AvatarError("Ce format d'image n'est pas pris en charge. Choisis une photo JPG, PNG ou WebP.");
  }

  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new AvatarError("Impossible de préparer la photo sur cet appareil.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_SIZE,
    AVATAR_SIZE,
  );
  bitmap.close();

  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  let blob = await toBlob("image/webp");
  // Safari ancien : type non géré → PNG renvoyé à la place ; on préfère du JPEG.
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg");
  if (!blob) throw new AvatarError("Impossible de préparer la photo sur cet appareil.");
  return blob;
}

/** Envoie l'avatar préparé dans avatars/{uid}/avatar et renvoie son URL. */
export async function uploadAvatar(uid: string, blob: Blob): Promise<string> {
  const avatarRef = ref(storage, `avatars/${uid}/avatar`);
  await uploadBytes(avatarRef, blob, { contentType: blob.type, cacheControl: "public,max-age=3600" });
  return getDownloadURL(avatarRef);
}

/**
 * Valide l'écran de profil obligatoire : nom + avatar dans users/{uid},
 * et profileCompletedAt (horodatage serveur, vérifié par firestore.rules).
 * Le profil Firebase Auth est aussi mis à jour (en-tête, e-mails) sans
 * bloquer si cela échoue : Firestore reste la source de vérité.
 */
export async function completeProfile(
  user: User,
  { displayName, photoURL }: { displayName: string; photoURL: string | null },
) {
  await setDoc(
    doc(db, "users", user.uid),
    { displayName, photoURL, profileCompletedAt: serverTimestamp() },
    { merge: true },
  );
  try {
    await updateProfile(user, { displayName, photoURL });
  } catch (err) {
    console.warn("Mise à jour du profil Firebase Auth impossible :", err);
  }
}

/**
 * Paramètres du compte : change le nom et l'avatar d'un profil déjà validé.
 * Même chemin que completeProfile (Firestore d'abord, puis Firebase Auth
 * sans bloquer), sans toucher à profileCompletedAt.
 */
export async function updateMyProfile(
  user: User,
  { displayName, photoURL }: { displayName: string; photoURL: string | null },
) {
  await setDoc(doc(db, "users", user.uid), { displayName, photoURL }, { merge: true });
  try {
    await updateProfile(user, { displayName, photoURL });
  } catch (err) {
    console.warn("Mise à jour du profil Firebase Auth impossible :", err);
  }
}

/** Fournisseurs de connexion liés au compte Firebase Auth, pour les Paramètres. */
export type SignInProvider = "password" | "google.com" | "github.com";

export function linkedProviders(user: User): SignInProvider[] {
  const known: SignInProvider[] = ["password", "google.com", "github.com"];
  return known.filter((id) => user.providerData.some((p) => p.providerId === id));
}
