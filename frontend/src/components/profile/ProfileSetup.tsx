"use client";

import { FirebaseError } from "firebase/app";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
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
 * photo Google / GitHub, photo importée, ou initiales.
 */
type Choice = "google" | "github" | "upload" | "initials";

type Upload =
  | { kind: "none" }
  | { kind: "saved"; url: string } // déjà dans Storage (profil commencé plus tôt)
  | { kind: "new"; blob: Blob; preview: string }; // à envoyer à la validation

const PROVIDER_LABEL: Record<"google" | "github", string> = { google: "Photo Google", github: "Photo GitHub" };

export function ProfileSetup() {
  const { user } = useAuth(); // garanti par RequireAuth (layout)
  const router = useRouter();
  const redirect = useSearchParams().get("redirect");
  const nameId = useId();
  const hintId = useId();
  const fileInput = useRef<HTMLInputElement>(null);

  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<Choice>("initials");
  const [upload, setUpload] = useState<Upload>({ kind: "none" });
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Photos proposées par les comptes liés (Google, GitHub).
  const providerPhotos: Partial<Record<"google" | "github", string>> = {};
  for (const p of user?.providerData ?? []) {
    if (!p.photoURL) continue;
    if (p.providerId === "google.com") providerPhotos.google = p.photoURL;
    if (p.providerId === "github.com") providerPhotos.github = p.photoURL;
  }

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
        const google = user.providerData.find((p) => p.providerId === "google.com")?.photoURL;
        const github = user.providerData.find((p) => p.providerId === "github.com")?.photoURL;
        if (saved && saved === google) setChoice("google");
        else if (saved && saved === github) setChoice("github");
        else if (saved) {
          setUpload({ kind: "saved", url: saved });
          setChoice("upload");
        } else if (google) setChoice("google");
        else if (github) setChoice("github");
        else setChoice("initials");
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
  const uploadUrl = upload.kind === "new" ? upload.preview : upload.kind === "saved" ? upload.url : null;
  const photo =
    choice === "google" || choice === "github"
      ? (providerPhotos[choice] ?? null)
      : choice === "upload"
        ? uploadUrl
        : null;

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
      if (fileInput.current) fileInput.current.value = ""; // permet de rechoisir le même fichier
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

  const options: { id: Choice; label: string; src: string | null }[] = [
    ...(["google", "github"] as const)
      .filter((p) => providerPhotos[p])
      .map((p) => ({ id: p as Choice, label: PROVIDER_LABEL[p], src: providerPhotos[p] ?? null })),
    { id: "upload", label: upload.kind === "none" ? "Importer" : "Ma photo", src: uploadUrl },
    { id: "initials", label: "Initiales", src: null },
  ];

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

        <fieldset>
          <legend className="text-sm text-muted">Ton avatar</legend>
          <div
            className={`mt-2 grid gap-3 ${options.length > 3 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}
          >
            {options.map((opt) => {
              const selected = choice === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center text-sm transition has-focus-visible:ring-2 has-focus-visible:ring-cyan ${
                    selected
                      ? "border-cyan bg-cyan/10 text-foreground"
                      : "border-border bg-surface text-muted hover:border-muted"
                  } ${disabled ? "pointer-events-none opacity-60" : ""}`}
                >
                  <input
                    type="radio"
                    name="avatar"
                    value={opt.id}
                    checked={selected}
                    disabled={disabled}
                    onChange={() => setChoice(opt.id)}
                    // « Importer » sans photo encore choisie : ouvre le sélecteur de fichier.
                    onClick={() => {
                      if (opt.id === "upload" && upload.kind === "none") fileInput.current?.click();
                    }}
                    className="sr-only"
                  />
                  {opt.id === "upload" && !opt.src ? (
                    <span className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-muted">
                      <UploadIcon />
                    </span>
                  ) : (
                    <Avatar name={trimmed || user.email} src={opt.src} size={48} />
                  )}
                  <span>{preparing && opt.id === "upload" ? "Préparation…" : opt.label}</span>
                </label>
              );
            })}
          </div>

          {choice === "upload" && upload.kind !== "none" && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileInput.current?.click()}
              className="mt-3 min-h-11 w-full rounded-lg border border-border px-4 text-sm text-muted transition hover:border-muted hover:text-foreground disabled:opacity-50 sm:w-auto"
            >
              Changer de photo
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <p className="mt-2 text-xs text-muted">
            Ta photo est recadrée en carré et allégée avant l&apos;envoi.
          </p>
        </fieldset>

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

function UploadIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}
