"use client";

import { FirebaseError } from "firebase/app";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import {
  type AvatarChoice,
  type AvatarUpload,
  AvatarPicker,
  initialAvatarChoice,
  photoForChoice,
  providerPhotos as photosOf,
} from "@/components/profile/AvatarPicker";
import { destinationAfterProfile } from "@/lib/authRedirect";
import { signOut } from "@/services/auth";
import {
  AvatarError,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  completeProfile,
  getProfile,
  isProfileComplete,
  prepareAvatar,
  uploadAvatar,
} from "@/services/profile";

/**
 * Écran de profil obligatoire (parcours du 18 déc. : connexion → profil →
 * rejoindre ou créer une montagne). Nom obligatoire ; avatar au choix :
 * photo Google / GitHub, photo importée, ou initiales (AvatarPicker, partagé
 * avec les Paramètres du compte).
 */

export function ProfileSetup() {
  const { user } = useAuth(); // garanti par RequireAuth (layout)
  const router = useRouter();
  const redirect = useSearchParams().get("redirect");
  const nameId = useId();
  const hintId = useId();

  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<AvatarChoice>("initials");
  const [upload, setUpload] = useState<AvatarUpload>({ kind: "none" });
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Photos proposées par les comptes liés (Google, GitHub).
  const providerPhotos = photosOf(user);

  // Pré-remplissage depuis users/{uid} ; profil déjà validé → on passe.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getProfile(user.uid)
      .then(async (profile) => {
        if (cancelled) return;
        if (isProfileComplete(profile)) {
          router.replace(await destinationAfterProfile(user, redirect));
          return;
        }
        setName(profile?.displayName ?? user.displayName ?? "");
        // photoURL null dans le profil = initiales déjà choisies : on le respecte.
        const saved = profile && "photoURL" in profile ? (profile.photoURL ?? null) : (user.photoURL ?? null);
        const photos = photosOf(user);
        const initial = initialAvatarChoice(saved, photos);
        setUpload(initial.upload);
        // Aucune photo enregistrée : on propose d'abord celle du fournisseur.
        setChoice(!saved && photos.google ? "google" : !saved && photos.github ? "github" : initial.choice);
      })
      .catch(() => {
        // Profil illisible pour l'instant : on part de ce que sait Firebase Auth.
        if (!cancelled) setName(user.displayName ?? "");
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, router, redirect]);

  // Libère l'aperçu local quand il est remplacé ou que l'écran se ferme.
  useEffect(() => {
    if (upload.kind !== "new") return;
    const url = upload.preview;
    return () => URL.revokeObjectURL(url);
  }, [upload]);

  if (!user) return null;

  const trimmed = name.trim().replace(/\s+/g, " ");
  const nameTooShort = trimmed.length < DISPLAY_NAME_MIN;
  // Un nom Google pré-rempli peut dépasser la limite (maxLength ne coupe pas une valeur pré-remplie).
  const nameTooLong = trimmed.length > DISPLAY_NAME_MAX;
  const photo = photoForChoice(choice, upload, providerPhotos);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreparing(true);
    try {
      const blob = await prepareAvatar(file);
      setUpload({ kind: "new", blob, preview: URL.createObjectURL(blob) });
      setChoice("upload");
    } catch (err) {
      setError(err instanceof AvatarError ? err.message : "Impossible de lire cette photo. Essaie avec une autre.");
    } finally {
      setPreparing(false);
    }
  }

  async function submit() {
    if (!user) return;
    if (nameTooShort) {
      setError(`Ton nom doit faire au moins ${DISPLAY_NAME_MIN} caractères.`);
      return;
    }
    if (nameTooLong) {
      setError(`Ton nom doit faire ${DISPLAY_NAME_MAX} caractères au maximum.`);
      return;
    }
    if (choice === "upload" && upload.kind === "none") {
      setError("Choisis une photo, ou une autre option d'avatar.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      let photoURL = photo;
      if (choice === "upload" && upload.kind === "new") {
        photoURL = await uploadAvatar(user.uid, upload.blob);
        setUpload({ kind: "saved", url: photoURL }); // pas de second envoi si la suite échoue
      }
      await completeProfile(user, { displayName: trimmed, photoURL });
      router.replace(await destinationAfterProfile(user, redirect));
    } catch (err) {
      console.warn("Validation du profil impossible :", err);
      setError(
        err instanceof FirebaseError && err.code.startsWith("storage/")
          ? "L'envoi de ta photo a échoué. Réessaie, ou choisis tes initiales."
          : "L'enregistrement a échoué. Vérifie ta connexion et réessaie.",
      );
      setBusy(false);
    }
  }

  const disabled = busy || preparing || !loaded;

  return (
    <div className="w-full max-w-md">
      <p className="text-xs uppercase tracking-widest text-cyan">Avant le départ</p>
      <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Ton profil de grimpeur</h1>
      <p className="mt-2 text-muted">C&apos;est ainsi que ton équipe te verra sur la montagne.</p>

      {/* Aperçu en direct */}
      <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-6">
        <div className="rounded-full bg-linear-to-br from-cyan to-emerald p-1">
          <div className="rounded-full bg-surface p-1">
            <Avatar name={trimmed || user.email} src={photo} size={104} />
          </div>
        </div>
        <p className="max-w-full truncate text-lg font-semibold" aria-live="polite">
          {trimmed || <span className="text-muted">Ton nom</span>}
        </p>
        {user.email && <p className="max-w-full truncate text-xs text-muted">{user.email}</p>}
      </div>

      <form
        className="mt-8 space-y-8"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div>
          <label htmlFor={nameId} className="block text-sm text-muted">
            Ton nom <span className="text-cyan">*</span>
          </label>
          <input
            id={nameId}
            type="text"
            required
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="done"
            maxLength={DISPLAY_NAME_MAX}
            placeholder="ex : Amina Mbemba"
            aria-describedby={hintId}
            aria-invalid={!!error && (nameTooShort || nameTooLong)}
            value={name}
            disabled={!loaded}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
          />
          <p id={hintId} className="mt-1 flex justify-between gap-3 text-xs text-muted">
            <span>Prénom et nom, ou ton pseudo. Visible par ton équipe.</span>
            <span aria-hidden className={`tabular-nums ${nameTooLong ? "text-red-300" : ""}`}>
              {trimmed.length}/{DISPLAY_NAME_MAX}
            </span>
          </p>
        </div>

        <AvatarPicker
          name={trimmed || user.email}
          photos={providerPhotos}
          choice={choice}
          upload={upload}
          preparing={preparing}
          disabled={disabled}
          onChoice={setChoice}
          onFile={onFile}
        />

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={disabled}
            className="min-h-11 w-full rounded-lg bg-linear-to-r from-cyan to-emerald px-5 py-2.5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50 sm:w-auto"
          >
            {busy ? "Enregistrement…" : "Valider mon profil"}
          </button>
        </div>
      </form>

      <p className="mt-10 text-center text-xs text-muted">
        Pas le bon compte ?{" "}
        <button type="button" onClick={() => signOut()} className="min-h-11 px-1 text-cyan hover:underline">
          Changer de compte
        </button>
      </p>
    </div>
  );
}
