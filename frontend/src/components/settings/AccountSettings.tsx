"use client";

/**
 * Paramètres du compte — 10e écran de la version stable (22 déc. 2026).
 *
 * - Profil : nom et avatar (mêmes pièces que l'écran de profil obligatoire).
 * - Connexion : adresse, moyens de connexion liés, lier GitHub s'il manque.
 * - Caméra 3D : mode par défaut et réduction de mouvement (users/{uid}.cameraPrefs).
 * - Déconnexion.
 *
 * Pas de suppression de compte ni de préférences d'e-mails dans cette version :
 * le serveur n'envoie pas encore de notifications par e-mail, et supprimer un
 * compte laisserait ses montagnes sans chef.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import { FirebaseError } from "firebase/app";
import type { User } from "firebase/auth";
import { useEffect, useId, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import {
  type AvatarChoice,
  type AvatarUpload,
  AvatarPicker,
  initialAvatarChoice,
  photoForChoice,
  providerPhotos,
} from "@/components/profile/AvatarPicker";
import { ErrorNote, Loading } from "@/components/tasks/taskUi";
import type { CameraMode, UserProfile } from "@/lib/types";
import { linkGithubToCurrentUser, signOut } from "@/services/auth";
import {
  AvatarError,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  type SignInProvider,
  getProfile,
  linkedProviders,
  prepareAvatar,
  saveCameraPrefs,
  updateMyProfile,
  uploadAvatar,
} from "@/services/profile";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";
const card = "rounded-xl border border-border bg-surface p-4 sm:p-5";

const PROVIDERS: { id: SignInProvider; label: string }[] = [
  { id: "password", label: "E-mail et mot de passe" },
  { id: "google.com", label: "Google" },
  { id: "github.com", label: "GitHub" },
];

const MODES: { key: CameraMode; label: string; hint: string }[] = [
  { key: "satellite", label: "Satellite", hint: "Vue du dessus" },
  { key: "orbital", label: "Orbitale", hint: "Tour de la montagne" },
  { key: "ascension", label: "Ascension", hint: "Remonter le sentier" },
  { key: "macro", label: "Macro", hint: "Gros plan sur la cordée" },
];

export function AccountSettings() {
  const { user } = useAuth(); // garanti par RequireAuth (layout)
  const [profile, setProfile] = useState<{ uid: string; data: UserProfile | null } | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    getProfile(user.uid)
      .then((data) => alive && setProfile({ uid: user.uid, data }))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [user]);

  if (!user) return null;
  if (loadError) return <ErrorNote message="Impossible de lire ton profil. Vérifie ta connexion et recharge la page." />;
  if (profile?.uid !== user.uid) return <Loading label="Chargement…" />;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header>
        <h1 className="text-2xl font-bold sm:text-3xl">Paramètres</h1>
        <p className="mt-1 text-sm text-muted">Ton profil, ta connexion et la caméra de la montagne.</p>
      </header>
      <ProfileSection user={user} profile={profile.data} />
      <SignInSection user={user} profile={profile.data} />
      <CameraSection uid={user.uid} profile={profile.data} />
      <section aria-labelledby="acc-signout" className={card}>
        <h2 id="acc-signout" className="font-semibold">
          Déconnexion
        </h2>
        <p className="mt-1 text-sm text-muted">Tu pourras te reconnecter avec l&apos;un de tes moyens de connexion.</p>
        <SignOutButton />
      </section>
    </section>
  );
}

/* ─────────────────────────── Profil ─────────────────────────── */

function ProfileSection({ user, profile }: { user: User; profile: UserProfile | null }) {
  const nameId = useId();
  const photos = providerPhotos(user);
  const savedName = profile?.displayName ?? user.displayName ?? "";
  const savedPhoto = profile && "photoURL" in profile ? (profile.photoURL ?? null) : (user.photoURL ?? null);
  const initial = initialAvatarChoice(savedPhoto, photos);

  const [name, setName] = useState(savedName);
  const [choice, setChoice] = useState<AvatarChoice>(initial.choice);
  const [upload, setUpload] = useState<AvatarUpload>(initial.upload);
  const [saved, setSaved] = useState({ name: savedName, photo: savedPhoto });
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Libère l'aperçu local quand il est remplacé ou que l'écran se ferme.
  useEffect(() => {
    if (upload.kind !== "new") return;
    const url = upload.preview;
    return () => URL.revokeObjectURL(url);
  }, [upload]);

  const trimmed = name.trim().replace(/\s+/g, " ");
  const photo = photoForChoice(choice, upload, photos);
  const dirty = trimmed !== saved.name || photo !== saved.photo;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setDone(false);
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
    if (trimmed.length < DISPLAY_NAME_MIN) return setError(`Ton nom doit faire au moins ${DISPLAY_NAME_MIN} caractères.`);
    if (trimmed.length > DISPLAY_NAME_MAX) return setError(`Ton nom doit faire ${DISPLAY_NAME_MAX} caractères au maximum.`);
    if (choice === "upload" && upload.kind === "none") return setError("Choisis une photo, ou une autre option d'avatar.");
    setError(null);
    setBusy(true);
    try {
      let photoURL = photo;
      if (choice === "upload" && upload.kind === "new") {
        photoURL = await uploadAvatar(user.uid, upload.blob);
        setUpload({ kind: "saved", url: photoURL }); // pas de second envoi si la suite échoue
      }
      await updateMyProfile(user, { displayName: trimmed, photoURL });
      setSaved({ name: trimmed, photo: photoURL });
      setName(trimmed);
      setDone(true);
    } catch (err) {
      console.warn("Enregistrement du profil impossible :", err);
      setError(
        err instanceof FirebaseError && err.code.startsWith("storage/")
          ? "L'envoi de ta photo a échoué. Réessaie, ou choisis tes initiales."
          : "L'enregistrement a échoué. Vérifie ta connexion et réessaie.",
      );
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || preparing;

  return (
    <section aria-labelledby="acc-profile" className={card}>
      <h2 id="acc-profile" className="font-semibold">
        Profil
      </h2>
      <form
        className="mt-3 flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-3">
          <Avatar name={trimmed || user.email} src={photo} size={56} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{trimmed || <span className="text-muted">Ton nom</span>}</p>
            <p className="truncate text-xs text-muted">Visible par ta cordée</p>
          </div>
        </div>
        <div>
          <label htmlFor={nameId} className="flex items-baseline justify-between text-sm text-muted">
            Ton nom
            <span className="text-xs tabular-nums">
              {trimmed.length}/{DISPLAY_NAME_MAX}
            </span>
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="name"
            autoCapitalize="words"
            maxLength={DISPLAY_NAME_MAX}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setDone(false);
            }}
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base outline-none focus:border-cyan"
          />
        </div>
        <AvatarPicker
          name={trimmed || user.email}
          photos={photos}
          choice={choice}
          upload={upload}
          preparing={preparing}
          disabled={disabled}
          onChoice={(c) => {
            setChoice(c);
            setDone(false);
          }}
          onFile={onFile}
        />
        <ErrorNote message={error} />
        {done && !dirty && (
          <p role="status" className="text-sm text-emerald">
            Profil enregistré.
          </p>
        )}
        <div className="flex sm:justify-end">
          <button type="submit" className={`${primary} w-full sm:w-auto`} disabled={disabled || !dirty}>
            {busy ? "Enregistrement…" : "Enregistrer le profil"}
          </button>
        </div>
      </form>
    </section>
  );
}

/* ─────────────────────────── Connexion ─────────────────────────── */

function SignInSection({ user, profile }: { user: User; profile: UserProfile | null }) {
  const [linked, setLinked] = useState<SignInProvider[]>(() => linkedProviders(user));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const githubLogin = profile?.githubUsername;

  async function linkGithub() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const { tokenStored } = await linkGithubToCurrentUser();
      setLinked(linkedProviders(user));
      setNotice(
        tokenStored
          ? "GitHub est lié à ton compte."
          : "GitHub est lié, mais l'accès à tes dépôts n'a pas pu être enregistré. Réessaie depuis l'écran GitHub d'un projet.",
      );
    } catch (err) {
      setError(githubLinkError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="acc-signin" className={card}>
      <h2 id="acc-signin" className="font-semibold">
        Connexion
      </h2>
      {user.email && (
        <p className="mt-1 break-all text-sm text-muted">
          Adresse : <span className="text-foreground">{user.email}</span>
        </p>
      )}
      <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
        {PROVIDERS.map((p) => {
          const on = linked.includes(p.id);
          return (
            <li key={p.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm">
                {p.label}
                {p.id === "github.com" && on && githubLogin && <span className="block truncate text-xs text-muted">@{githubLogin}</span>}
              </span>
              {on ? (
                <span className="shrink-0 rounded-full bg-emerald/15 px-2.5 py-1 text-xs font-medium text-emerald">Lié</span>
              ) : p.id === "github.com" ? (
                <button type="button" className={`${secondary} shrink-0`} onClick={linkGithub} disabled={busy}>
                  {busy ? "Ouverture…" : "Lier GitHub"}
                </button>
              ) : (
                <span className="shrink-0 text-xs text-muted">Non lié</span>
              )}
            </li>
          );
        })}
      </ul>
      {!linked.includes("github.com") && (
        <p className="mt-2 text-xs text-muted">Le chef a besoin de GitHub pour lier un dépôt et faire monter la montagne.</p>
      )}
      <div className="mt-3 empty:hidden">
        <ErrorNote message={error} />
        {notice && (
          <p role="status" className="text-sm text-emerald">
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}

function githubLinkError(err: unknown): string {
  if (err instanceof FirebaseError) {
    if (err.code === "auth/popup-closed-by-user" || err.code === "auth/cancelled-popup-request") return "Fenêtre GitHub fermée : rien n'a changé.";
    if (err.code === "auth/popup-blocked") return "Le navigateur a bloqué la fenêtre GitHub. Autorise les fenêtres pour ce site et réessaie.";
    if (err.code === "auth/credential-already-in-use" || err.code === "auth/account-exists-with-different-credential")
      return "Ce compte GitHub est déjà lié à un autre compte KendeLiboso.";
    if (err.code === "auth/provider-already-linked") return "GitHub est déjà lié à ton compte.";
  }
  return "La liaison avec GitHub a échoué. Réessaie.";
}

/* ─────────────────────────── Caméra ─────────────────────────── */

function CameraSection({ uid, profile }: { uid: string; profile: UserProfile | null }) {
  const [mode, setMode] = useState<CameraMode>(profile?.cameraPrefs?.defaultMode ?? "orbital");
  const [reduce, setReduce] = useState<boolean>(profile?.cameraPrefs?.reduceMotion ?? false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);

  async function save(next: { defaultMode: CameraMode; reduceMotion: boolean }) {
    setError(null);
    setSavedNote(false);
    try {
      await saveCameraPrefs(uid, next);
      setSavedNote(true);
    } catch {
      setError("Préférence non enregistrée. Vérifie ta connexion et réessaie.");
    }
  }

  return (
    <section aria-labelledby="acc-camera" className={card}>
      <h2 id="acc-camera" className="font-semibold">
        Caméra de la montagne
      </h2>
      <fieldset className="mt-3">
        <legend className="text-sm text-muted">Mode à l&apos;ouverture</legend>
        <div role="radiogroup" aria-label="Mode de caméra par défaut" className="mt-2 grid grid-cols-2 gap-2">
          {MODES.map((m) => {
            const selected = m.key === mode;
            return (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setMode(m.key);
                  save({ defaultMode: m.key, reduceMotion: reduce });
                }}
                className={`flex min-h-14 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left text-sm transition ${
                  selected ? "border-cyan bg-cyan/10" : "border-border hover:border-muted"
                }`}
              >
                <span className="font-medium">{m.label}</span>
                <span className="text-xs text-muted">{m.hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="mt-4 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
        <span className="text-sm">
          Réduire le mouvement
          <span className="block text-xs text-muted">Caméra fixe, sans rotation ni vols animés</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="h-6 w-6 shrink-0 accent-cyan"
          checked={reduce}
          onChange={(e) => {
            setReduce(e.target.checked);
            save({ defaultMode: mode, reduceMotion: e.target.checked });
          }}
        />
      </label>
      <div className="mt-3 empty:hidden">
        <ErrorNote message={error} />
        {savedNote && (
          <p role="status" className="text-sm text-emerald">
            Préférence enregistrée.
          </p>
        )}
      </div>
    </section>
  );
}

/* ─────────────────────────── Déconnexion ─────────────────────────── */

function SignOutButton() {
  const [leaving, setLeaving] = useState(false);
  return (
    <button
      type="button"
      disabled={leaving}
      onClick={async () => {
        setLeaving(true);
        try {
          await signOut(); // RequireAuth renvoie ensuite vers /login
        } catch {
          setLeaving(false);
        }
      }}
      className={`${secondary} mt-3 w-full sm:w-auto`}
    >
      {leaving ? "Déconnexion…" : "Se déconnecter"}
    </button>
  );
}
