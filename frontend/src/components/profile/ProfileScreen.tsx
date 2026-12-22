"use client";

/**
 * Page Profil d'un membre (version stable, 22 déc. 2026).
 *
 * - Identité : avatar, nom, compte GitHub s'il est lié.
 * - Chiffres : sommets atteints, montagnes en cours, tâches terminées.
 * - Badges « Sommet Atteint » et montagnes gravies.
 * - Montagnes en cours, avec le rôle et la progression.
 *
 * Visible par soi-même et par les personnes qui partagent une montagne avec
 * ce membre (règles Firestore). Sur le profil d'un coéquipier, on ne voit que
 * les montagnes partagées. Son propre profil se modifie dans les Paramètres.
 * La fiche publique sans connexion et les autres badges viendront plus tard.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { THEMES } from "@/components/ascension/themes";
import { ThemeIcon } from "@/components/ascension/ThemeIcon";
import { Avatar } from "@/components/profile/Avatar";
import { SummitBadgeIcon } from "@/components/summit/SummitBadge";
import { GitIcon, Loading } from "@/components/tasks/taskUi";
import { formatShort } from "@/lib/clientHooks";
import type { ProjectRole } from "@/lib/types";
import {
  type MemberProfileResult,
  type ProfileMountain,
  type ProfileSummit,
  ROLE_LABEL,
  loadMemberProfile,
} from "@/services/memberProfile";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 text-sm font-semibold text-background transition hover:opacity-90";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted";
const card = "rounded-xl border border-border bg-surface";

/** Profil d'un coéquipier : /profile/{uid} (son propre uid donne son propre profil). */
export function MemberProfileFromRoute() {
  const { uid } = useParams<{ uid: string }>();
  return <ProfileScreen uid={uid} />;
}

/** uid absent : le profil de la personne connectée. */
export function ProfileScreen({ uid: requestedUid }: { uid?: string }) {
  const { user } = useAuth();
  const uid = requestedUid || user?.uid;
  const isMe = !!user && uid === user.uid;

  const [result, setResult] = useState<{ uid: string; value: MemberProfileResult } | null>(null);
  useEffect(() => {
    if (!uid || !user) return;
    let alive = true;
    loadMemberProfile(uid).then((value) => alive && setResult({ uid, value }));
    return () => {
      alive = false;
    };
  }, [uid, user]);

  const current = result && result.uid === uid ? result.value : null;
  if (!user || !uid || !current) return <Loading label="Chargement du profil…" />;
  if (current.kind === "hidden") return <ProfileHidden />;
  if (current.kind === "error") return <ProfileError uid={uid} setResult={setResult} />;

  const { view } = current;
  const summitCount = view.summits.length;

  return (
    <div className="relative flex-1 overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_60%_50%_at_15%_0%,rgba(26,228,228,0.10),transparent_70%),radial-gradient(ellipse_50%_40%_at_90%_10%,rgba(56,234,156,0.07),transparent_70%)]"
      />
      <div className="relative mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {/* ── Identité ── */}
        <header className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:text-left">
          <Avatar name={view.name} src={view.photoURL} size={88} className="ring-2 ring-emerald/40 ring-offset-2 ring-offset-background" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan">{isMe ? "Mon profil" : "Profil"}</p>
            <h1 className="mt-1 text-2xl font-bold break-words sm:text-3xl">{view.name}</h1>
            {view.githubUsername ? (
              <a
                href={`https://github.com/${view.githubUsername}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm text-muted transition hover:text-foreground"
              >
                <GitIcon />
                <span>@{view.githubUsername}</span>
                <span className="sr-only">(ouvre GitHub dans un nouvel onglet)</span>
              </a>
            ) : (
              <p className="mt-1 flex min-h-11 items-center justify-center gap-2 text-sm text-muted sm:justify-start">
                <GitIcon />
                {isMe ? "Aucun compte GitHub lié" : "Pas de compte GitHub lié"}
              </p>
            )}
          </div>
          {isMe && (
            <Link href="/settings" className={`${secondary} w-full sm:w-auto`}>
              Modifier mon profil
            </Link>
          )}
        </header>

        {isMe && !view.githubUsername && (
          <p className={`${card} p-4 text-sm text-muted`}>
            Lie ton compte GitHub dans les{" "}
            <Link href="/settings" className="text-cyan underline-offset-2 hover:underline">
              Paramètres
            </Link>{" "}
            : tes fusions feront monter tes montagnes.
          </p>
        )}

        {/* ── Chiffres ── */}
        <dl className="grid grid-cols-3 gap-2 sm:gap-3">
          <Stat label={summitCount > 1 ? "Sommets atteints" : "Sommet atteint"} value={String(summitCount)} accent={summitCount > 0} />
          <Stat label="En cours" value={String(view.current.length)} />
          <Stat label="Tâches terminées" value={view.tasksDone === null ? "—" : String(view.tasksDone)} />
        </dl>
        {!isMe && (
          <p className="-mt-3 text-center text-xs text-muted sm:text-left">
            Tu vois seulement les montagnes que vous partagez. Les badges comptent tous ses sommets.
          </p>
        )}

        {/* ── Badges et montagnes gravies ── */}
        <section aria-labelledby="profile-summits">
          <h2 id="profile-summits" className="mb-3 text-lg font-semibold">
            Badges et montagnes gravies
          </h2>
          {view.summits.length === 0 ? (
            <div className={`${card} flex items-center gap-4 p-4`}>
              <SummitBadgeIcon size={48} muted />
              <p className="text-sm text-muted">
                {isMe
                  ? "Pas encore de sommet. Le badge « Sommet Atteint » arrive quand une de tes montagnes atteint 100 %."
                  : "Pas encore de sommet atteint."}
              </p>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {view.summits.map((s) => (
                <li key={s.projectId}>
                  <SummitRow summit={s} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── Montagnes en cours ── */}
        <section aria-labelledby="profile-current">
          <h2 id="profile-current" className="mb-3 text-lg font-semibold">
            Montagnes en cours
          </h2>
          {view.current.length === 0 ? (
            <div className={`${card} flex flex-col gap-3 p-4 text-sm text-muted sm:flex-row sm:items-center sm:justify-between`}>
              <p>{isMe ? "Aucune ascension en cours." : "Aucune ascension en cours partagée avec toi."}</p>
              {isMe && (
                <Link href="/projects/new" className={primary}>
                  Créer une montagne
                </Link>
              )}
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {view.current.map((m) => (
                <li key={m.id}>
                  <MountainRow mountain={m} isMe={isMe} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`${card} flex flex-col items-center gap-1 px-2 py-3 text-center sm:items-start sm:px-4 sm:text-left`}>
      <dt className="order-2 text-xs leading-tight text-muted">{label}</dt>
      <dd className={`order-1 text-2xl font-bold tabular-nums ${accent ? "text-emerald" : ""}`}>{value}</dd>
    </div>
  );
}

function RoleChip({ role }: { role: ProjectRole }) {
  const style =
    role === "admin"
      ? "border-emerald/40 bg-emerald/10 text-emerald"
      : role === "collaborator"
        ? "border-cyan/40 bg-cyan/10 text-cyan"
        : "border-border text-muted";
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs ${style}`}>{ROLE_LABEL[role]}</span>;
}

function SummitRow({ summit }: { summit: ProfileSummit }) {
  const accent = summit.theme ? THEMES[summit.theme]?.accent : undefined;
  const content = (
    <>
      <SummitBadgeIcon size={48} accent={accent} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wider text-emerald">Sommet Atteint</span>
        <span className="block truncate font-semibold">{summit.name}</span>
        <span className="block text-xs text-muted">
          {summit.earnedAt ? `Le ${formatShort(summit.earnedAt)}` : "Badge gagné"}
          {summit.role ? ` · ${ROLE_LABEL[summit.role]}` : ""}
        </span>
      </span>
    </>
  );
  const box = "flex min-h-16 items-center gap-3 rounded-xl border border-emerald/40 bg-emerald/10 p-3 pr-4";
  return summit.canOpen ? (
    <Link href={`/projects/${summit.projectId}/summit`} className={`${box} transition hover:border-emerald`}>
      {content}
    </Link>
  ) : (
    <div className={box}>{content}</div>
  );
}

function MountainRow({ mountain: m, isMe }: { mountain: ProfileMountain; isMe: boolean }) {
  const theme = THEMES[m.theme] ?? THEMES.mountain;
  return (
    <Link
      href={`/projects/${m.id}`}
      className={`${card} flex min-h-16 items-center gap-3 p-3 transition hover:border-muted sm:p-4`}
    >
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border"
        style={{ background: theme.background }}
      >
        <ThemeIcon theme={m.theme} color={theme.accent} size={26} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
          <RoleChip role={m.role} />
        </span>
        <span className="mt-2 flex items-center gap-2">
          <span
            className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={m.progress}
            aria-label={`Progression de ${m.name}`}
          >
            <span className="block h-full rounded-full bg-linear-to-r from-cyan to-emerald" style={{ width: `${m.progress}%` }} />
          </span>
          <span className="w-11 shrink-0 text-right text-sm font-semibold tabular-nums">{m.progress} %</span>
        </span>
        {m.tasksDone !== null && (
          <span className="mt-1 block text-xs text-muted">
            {m.tasksDone === 0
              ? isMe
                ? "Aucune tâche terminée par toi pour l'instant"
                : "Aucune tâche terminée pour l'instant"
              : `${m.tasksDone} tâche${m.tasksDone > 1 ? "s" : ""} terminée${m.tasksDone > 1 ? "s" : ""}${isMe ? " par toi" : ""}`}
          </span>
        )}
      </span>
    </Link>
  );
}

function ProfileHidden() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <SummitBadgeIcon size={64} muted />
      <h1 className="text-2xl font-bold">Ce profil n&apos;est pas visible</h1>
      <p className="max-w-md text-muted">
        On voit le profil des personnes avec qui on partage au moins une montagne. Ce membre n&apos;existe pas, ou vous ne
        grimpez pas encore ensemble.
      </p>
      <Link href="/projects" className={primary}>
        Retour à mes montagnes
      </Link>
    </div>
  );
}

function ProfileError({
  uid,
  setResult,
}: {
  uid: string;
  setResult: (r: { uid: string; value: MemberProfileResult } | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <h1 className="text-2xl font-bold">Le profil n&apos;a pas pu se charger</h1>
      <p className="max-w-md text-muted">Vérifie ta connexion, puis réessaie.</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const value = await loadMemberProfile(uid);
          setBusy(false);
          setResult({ uid, value });
        }}
        className={`${primary} disabled:opacity-50`}
      >
        {busy ? "Chargement…" : "Réessayer"}
      </button>
    </div>
  );
}
