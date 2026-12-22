"use client";

/**
 * Page du lien d'invitation — CDCF Phase A étape 4, Phase B étape 8,
 * décisions du 22 décembre 2026 : le lien + un code de 30 minutes, 5 essais.
 *
 * La personne arrive ici connectée et profil rempli (layout /invite).
 *   1. la page montre la montagne, qui invite et le mot du chef ;
 *   2. elle saisit le code reçu dans le même e-mail ;
 *   3. elle rejoint la cordée et arrive sur la montagne.
 * Code expiré ou bloqué : « M'envoyer un nouveau code » (à l'adresse invitée).
 * Mauvaise adresse : elle se reconnecte avec la bonne.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Logo } from "@/components/Logo";
import { ErrorNote, Loading } from "@/components/tasks/taskUi";
import { useNow } from "@/lib/clientHooks";
import { signOut } from "@/services/auth";
import { type InvitePreview, acceptInvite, getInvitePreview, requestInviteCode } from "@/services/functions";
import {
  INVITE_CODE_LENGTH,
  INVITE_MAX_ATTEMPTS,
  codeIsComplete,
  formatClock,
  formatCodeInput,
  inviteError,
} from "@/services/team";

const primary =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";

export function InviteJoin() {
  // La route garde son ancien nom de paramètre : [token] = identifiant d'invitation.
  const { projectId, token: inviteId } = useParams<{ projectId: string; token: string }>();
  const { user } = useAuth();
  const router = useRouter();

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    getInvitePreview({ projectId, inviteId })
      .then(({ data }) => {
        if (!alive) return;
        setPreview(data);
        setLoadError(null);
        // Déjà dans la cordée (lien rouvert) : direction la montagne.
        if (data.state === "member") router.replace(`/projects/${projectId}`);
      })
      .catch((err) => {
        if (alive) setLoadError(inviteError(err).message);
      });
    return () => {
      alive = false;
    };
  }, [projectId, inviteId, reloadKey, router]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  if (loadError) {
    return (
      <Card>
        <h1 className="text-2xl font-bold">Invitation</h1>
        <ErrorNote message={loadError} />
        <button type="button" onClick={reload} className={secondary}>
          Réessayer
        </button>
      </Card>
    );
  }
  if (!preview || preview.state === "member") return <Loading label="Ouverture de l'invitation…" />;

  switch (preview.state) {
    case "pending":
      return (
        <JoinForm
          projectId={projectId}
          inviteId={inviteId}
          preview={preview}
          onRefresh={reload}
          onJoined={() => router.replace(`/projects/${projectId}`)}
        />
      );
    case "wrong-email":
      return (
        <Card>
          <ProjectTitle name={preview.projectName} />
          <p className="text-sm">
            Cette invitation a été envoyée à <strong>{preview.maskedEmail}</strong>, mais tu es connecté avec{" "}
            <strong className="break-all">{user?.email || "un compte sans adresse e-mail"}</strong>.
          </p>
          <p className="text-sm text-muted">Reconnecte-toi avec l&apos;adresse qui a reçu l&apos;e-mail, puis rouvre le lien.</p>
          <button
            type="button"
            className={primary}
            onClick={async () => {
              await signOut();
              router.replace(`/login?redirect=${encodeURIComponent(`/invite/${projectId}/${inviteId}`)}`);
            }}
          >
            Changer de compte
          </button>
        </Card>
      );
    default:
      return <Closed preview={preview} />;
  }
}

/* ─────────────────────────── Saisie du code ─────────────────────────── */

function JoinForm({
  projectId,
  inviteId,
  preview,
  onRefresh,
  onJoined,
}: {
  projectId: string;
  inviteId: string;
  preview: InvitePreview;
  onRefresh: () => void;
  onJoined: () => void;
}) {
  const now = useNow();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"join" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Mis à jour après chaque essai, sans attendre un nouvel aperçu.
  const [attemptsLeft, setAttemptsLeft] = useState(preview.attemptsLeft ?? INVITE_MAX_ATTEMPTS);
  const [blocked, setBlocked] = useState<"locked" | "expired" | null>(null);

  const expiredByClock = !!preview.codeExpiresAt && now > 0 && now > preview.codeExpiresAt;
  const codeState =
    blocked ?? (preview.codeState === "valid" && expiredByClock ? "expired" : preview.codeState ?? "none");
  const canType = codeState === "valid";

  async function join(e: FormEvent) {
    e.preventDefault();
    if (!codeIsComplete(code)) return;
    setBusy("join");
    setError(null);
    setNotice(null);
    try {
      await acceptInvite({ projectId, inviteId, code });
      onJoined();
    } catch (err) {
      const info = inviteError(err);
      setError(info.message);
      if (info.reason === "wrong" && info.attemptsLeft !== undefined) {
        setAttemptsLeft(info.attemptsLeft);
        setCode("");
        inputRef.current?.focus();
      } else if (info.reason === "locked") {
        setAttemptsLeft(0);
        setBlocked("locked");
      } else if (info.reason === "code-expired") {
        setBlocked("expired");
      } else if (info.reason && ["used", "cancelled", "link-expired", "wrong-email", "not-found"].includes(info.reason)) {
        onRefresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function newCode() {
    setBusy("code");
    setError(null);
    setNotice(null);
    try {
      await requestInviteCode({ projectId, inviteId });
      setBlocked(null);
      setCode("");
      setAttemptsLeft(INVITE_MAX_ATTEMPTS);
      setNotice(`Nouveau code envoyé à ${preview.maskedEmail}. Il est valable 30 minutes.`);
      onRefresh();
    } catch (err) {
      setError(inviteError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <ProjectTitle name={preview.projectName} />
      <p className="text-sm">
        <strong>{preview.inviterName}</strong> t&apos;invite à rejoindre la cordée en tant que{" "}
        <strong className="text-emerald">Collaborateur</strong>.
      </p>
      {preview.message && (
        <blockquote className="rounded-lg border-l-2 border-cyan bg-background/60 px-3 py-2 text-sm italic text-muted">
          {preview.message}
        </blockquote>
      )}

      <form onSubmit={join} className="flex flex-col gap-3">
        <label htmlFor="invite-code" className="text-sm">
          Code reçu par e-mail ({preview.maskedEmail})
        </label>
        <input
          ref={inputRef}
          id="invite-code"
          name="code"
          value={code}
          onChange={(e) => setCode(formatCodeInput(e.target.value))}
          disabled={!canType || busy !== null}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          maxLength={INVITE_CODE_LENGTH + 1}
          placeholder="ABC-123"
          aria-describedby="invite-code-help"
          className="min-h-14 w-full rounded-lg border border-border bg-background px-3 text-center font-mono text-2xl tracking-[0.3em] uppercase outline-none transition placeholder:text-muted/40 focus:border-cyan disabled:opacity-50"
        />
        <p id="invite-code-help" className="text-xs text-muted">
          {codeState === "valid" && preview.codeExpiresAt
            ? `Valable jusqu'à ${formatClock(preview.codeExpiresAt)} · ${attemptsLeft} essai${attemptsLeft > 1 ? "s" : ""} restant${attemptsLeft > 1 ? "s" : ""}`
            : codeState === "locked"
              ? `${INVITE_MAX_ATTEMPTS} essais faux : ce code est bloqué.`
              : "Ce code a expiré (30 minutes)."}
        </p>

        <ErrorNote message={error} />
        {notice && (
          <p role="status" className="rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-2 text-sm text-emerald">
            {notice}
          </p>
        )}

        {canType ? (
          <button type="submit" disabled={busy !== null || !codeIsComplete(code)} className={primary}>
            {busy === "join" ? "Vérification…" : "Rejoindre la cordée"}
          </button>
        ) : null}
      </form>

      {(!canType || preview.canRequestCode) && (
        <button
          type="button"
          onClick={newCode}
          disabled={busy !== null || (canType && !preview.canRequestCode)}
          className={canType ? secondary : primary}
        >
          {busy === "code" ? "Envoi…" : canType ? "Je n'ai pas reçu de code" : "M'envoyer un nouveau code"}
        </button>
      )}
    </Card>
  );
}

/* ─────────────────────────── Invitation fermée ─────────────────────────── */

function Closed({ preview }: { preview: InvitePreview }) {
  const text: Record<string, { title: string; body: string }> = {
    used: { title: "Invitation déjà utilisée", body: "Ce lien a déjà servi à rejoindre la cordée. Demande au chef une nouvelle invitation si besoin." },
    cancelled: { title: "Invitation annulée", body: "Le chef a annulé cette invitation. Demande-lui de t'en envoyer une nouvelle." },
    expired: { title: "Invitation expirée", body: "Ce lien n'est plus valable. Demande au chef de t'envoyer une nouvelle invitation." },
    "not-found": { title: "Invitation introuvable", body: "Le lien est peut-être incomplet. Rouvre-le depuis l'e-mail reçu." },
  };
  const t = text[preview.state] ?? text["not-found"];
  return (
    <Card>
      {preview.projectName && <ProjectTitle name={preview.projectName} />}
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-sm text-muted">{t.body}</p>
      <Link href="/projects" className={secondary}>
        Retour à mes montagnes
      </Link>
    </Card>
  );
}

/* ─────────────────────────── Mise en page ─────────────────────────── */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="mb-6">
        <Logo />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-border bg-surface p-5">{children}</div>
    </main>
  );
}

function ProjectTitle({ name }: { name?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs uppercase tracking-widest text-cyan">Invitation</p>
      <h1 className="mt-1 break-words text-2xl font-bold">{name}</h1>
    </div>
  );
}
