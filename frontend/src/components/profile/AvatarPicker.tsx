"use client";

/**
 * Choix de l'avatar : photo Google / GitHub, photo importée, ou initiales.
 * Partagé par l'écran de profil obligatoire et les Paramètres du compte.
 * Cases de 96 px de haut au moins (zones tactiles larges sur mobile).
 */
import type { User } from "firebase/auth";
import { useRef } from "react";
import { Avatar } from "@/components/profile/Avatar";

export type AvatarChoice = "google" | "github" | "upload" | "initials";

export type AvatarUpload =
  | { kind: "none" }
  | { kind: "saved"; url: string } // déjà dans Storage
  | { kind: "new"; blob: Blob; preview: string }; // à envoyer à l'enregistrement

const PROVIDER_LABEL: Record<"google" | "github", string> = { google: "Photo Google", github: "Photo GitHub" };

/** Photos proposées par les comptes liés (Google, GitHub). */
export function providerPhotos(user: User | null): Partial<Record<"google" | "github", string>> {
  const photos: Partial<Record<"google" | "github", string>> = {};
  for (const p of user?.providerData ?? []) {
    if (!p.photoURL) continue;
    if (p.providerId === "google.com") photos.google = p.photoURL;
    if (p.providerId === "github.com") photos.github = p.photoURL;
  }
  return photos;
}

/** Retrouve le choix d'avatar correspondant à une photo enregistrée. */
export function initialAvatarChoice(
  saved: string | null,
  photos: Partial<Record<"google" | "github", string>>,
): { choice: AvatarChoice; upload: AvatarUpload } {
  if (saved && saved === photos.google) return { choice: "google", upload: { kind: "none" } };
  if (saved && saved === photos.github) return { choice: "github", upload: { kind: "none" } };
  if (saved) return { choice: "upload", upload: { kind: "saved", url: saved } };
  return { choice: "initials", upload: { kind: "none" } };
}

/** Photo qui sera enregistrée pour ce choix (null = initiales). */
export function photoForChoice(
  choice: AvatarChoice,
  upload: AvatarUpload,
  photos: Partial<Record<"google" | "github", string>>,
): string | null {
  if (choice === "google" || choice === "github") return photos[choice] ?? null;
  if (choice === "upload") return upload.kind === "new" ? upload.preview : upload.kind === "saved" ? upload.url : null;
  return null;
}

export function AvatarPicker({
  name,
  photos,
  choice,
  upload,
  preparing,
  disabled,
  legend = "Ton avatar",
  onChoice,
  onFile,
}: {
  /** Nom affiché (ou e-mail) : sert aux initiales. */
  name: string | null | undefined;
  photos: Partial<Record<"google" | "github", string>>;
  choice: AvatarChoice;
  upload: AvatarUpload;
  preparing: boolean;
  disabled: boolean;
  legend?: string;
  onChoice: (choice: AvatarChoice) => void;
  onFile: (file: File | undefined) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadUrl = upload.kind === "new" ? upload.preview : upload.kind === "saved" ? upload.url : null;

  const options: { id: AvatarChoice; label: string; src: string | null }[] = [
    ...(["google", "github"] as const)
      .filter((p) => photos[p])
      .map((p) => ({ id: p as AvatarChoice, label: PROVIDER_LABEL[p], src: photos[p] ?? null })),
    { id: "upload", label: upload.kind === "none" ? "Importer" : "Ma photo", src: uploadUrl },
    { id: "initials", label: "Initiales", src: null },
  ];

  return (
    <fieldset>
      <legend className="text-sm text-muted">{legend}</legend>
      <div className={`mt-2 grid gap-3 ${options.length > 3 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        {options.map((opt) => {
          const selected = choice === opt.id;
          return (
            <label
              key={opt.id}
              className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center text-sm transition has-focus-visible:ring-2 has-focus-visible:ring-cyan ${
                selected ? "border-cyan bg-cyan/10 text-foreground" : "border-border bg-surface text-muted hover:border-muted"
              } ${disabled ? "pointer-events-none opacity-60" : ""}`}
            >
              <input
                type="radio"
                name="avatar"
                value={opt.id}
                checked={selected}
                disabled={disabled}
                onChange={() => onChoice(opt.id)}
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
                <Avatar name={name} src={opt.src} size={48} />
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
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = ""; // permet de rechoisir le même fichier
        }}
      />
      <p className="mt-2 text-xs text-muted">Ta photo est recadrée en carré et allégée avant l&apos;envoi.</p>
    </fieldset>
  );
}

function UploadIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}
