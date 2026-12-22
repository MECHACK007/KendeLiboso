"use client";

/**
 * « Mes montagnes » — accueil connecté (CDCF Phase B).
 * Une ascension mise en avant en 3D, puis la chaîne de toutes les montagnes
 * en vignettes SVG (une seule scène WebGL par page, quel que soit le nombre de projets).
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { MountainArt } from "@/components/ascension/MountainArt";
import { ThemeIcon } from "@/components/ascension/ThemeIcon";
import { CAMP_THRESHOLDS, THEMES } from "@/components/ascension/themes";
import { formatShort, useMediaQuery, useToday, useWebglSupport } from "@/lib/clientHooks";
import type { Milestone, Project, ProjectRole } from "@/lib/types";
import { roleIn, watchMilestones, watchMyProjects, type MyProjects } from "@/services/projects";
import { isSummitReached } from "@/services/summit";

const AscensionPreview = dynamic(() => import("@/components/ascension/AscensionPreview"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-white/[0.02]" />,
});

const ROLE_LABEL: Record<ProjectRole, string> = {
  admin: "Admin",
  collaborator: "Collaborateur",
  observer: "Observateur",
};

type Tab = "active" | "archived";

export function MyMountains() {
  const { user } = useAuth(); // garanti par RequireAuth (peut être null le temps de la vérification)
  const [state, setState] = useState<MyProjects>({ projects: null, profile: null, error: null });
  const [tab, setTab] = useState<Tab>("active");
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const today = useToday();

  useEffect(() => {
    if (!user) return;
    return watchMyProjects(user.uid, setState);
  }, [user]);

  const sorted = useMemo(
    () => [...(state.projects ?? [])].sort((a, b) => stamp(b.updatedAt ?? b.createdAt) - stamp(a.updatedAt ?? a.createdAt)),
    [state.projects],
  );
  const active = sorted.filter((p) => p.status !== "ARCHIVED");
  const archived = sorted.filter((p) => p.status === "ARCHIVED");
  const featured = active[0] ?? null;
  const list = tab === "active" ? active : archived;

  const firstName = (state.profile?.displayName || user?.displayName || "").split(" ")[0];
  const team = state.profile?.teamName;

  // Chiffres de la chaîne
  const summits = sorted.filter((p) => isSummitReached(p) || (p.progress ?? 0) >= 100).length;
  const tasksDone = sorted.reduce((n, p) => n + (p.tasksDone ?? 0), 0);
  const tasksTotal = sorted.reduce((n, p) => n + (p.tasksTotal ?? 0), 0);
  const nextDeadline = active
    .map((p) => ({ p, d: daysUntil(p, today) }))
    .filter((x): x is { p: Project; d: number } => x.d !== null && x.d >= 0)
    .sort((a, b) => a.d - b.d)[0];

  const loading = state.projects === null;

  return (
    <div className="relative flex-1 overflow-hidden">
      {/* Fond : lueurs douces */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_60%_50%_at_15%_0%,rgba(26,228,228,0.10),transparent_70%),radial-gradient(ellipse_50%_40%_at_90%_10%,rgba(56,234,156,0.07),transparent_70%)]" />

      <div className="relative mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        {/* ── En-tête ── */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan">
              {team ? `Équipe ${team}` : "Mes montagnes"}
            </p>
            <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">
              {firstName ? `Bonjour ${firstName},` : "Bonjour,"}
              <span className="block bg-linear-to-r from-cyan to-emerald bg-clip-text text-transparent">
                {loading
                  ? "on prépare ta chaîne…"
                  : active.length === 0
                    ? "ta première montagne t'attend."
                    : active.length === 1
                      ? "une ascension est en cours."
                      : `${active.length} ascensions sont en cours.`}
              </span>
            </h1>
          </div>
          <NewMountainButton />
        </div>

        {state.error && (
          <p role="alert" className="mt-6 rounded-lg border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {state.error}
          </p>
        )}

        {loading ? (
          <LoadingState />
        ) : sorted.length === 0 ? (
          <EmptyState reduceMotion={reduceMotion} />
        ) : (
          <>
            {/* ── Chiffres ── */}
            <dl className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Ascensions en cours" value={String(active.length)} />
              <Stat label="Sommets atteints" value={String(summits)} accent={summits > 0 ? "text-emerald" : undefined} />
              <Stat label="Tâches accomplies" value={tasksTotal ? `${tasksDone}/${tasksTotal}` : "—"} />
              <Stat
                label="Prochain sommet"
                value={nextDeadline ? countdown(nextDeadline.d) : "—"}
                hint={nextDeadline?.p.name}
              />
            </dl>

            {/* ── Ascension mise en avant ── */}
            {featured && user && <Featured project={featured} uid={user.uid} reduceMotion={reduceMotion} today={today} />}

            {/* ── Toutes les montagnes ── */}
            <div className="mt-12 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Ta chaîne de montagnes</h2>
              <div role="tablist" aria-label="Filtrer les montagnes" className="flex rounded-lg border border-border bg-surface p-1 text-sm">
                {(
                  [
                    ["active", `En cours (${active.length})`],
                    ["archived", `Archivées (${archived.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`rounded-md px-3 py-1.5 transition ${tab === key ? "bg-background text-foreground shadow" : "text-muted hover:text-foreground"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <ul className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((p, i) => (
                <li key={p.id} className="kdl-rise" style={{ animationDelay: `${Math.min(i, 8) * 70}ms` }}>
                  <MountainCard project={p} role={user ? roleIn(p, user.uid) : "observer"} today={today} animate={!reduceMotion} />
                </li>
              ))}
              {tab === "active" && (
                <li className="kdl-rise" style={{ animationDelay: `${Math.min(list.length, 8) * 70}ms` }}>
                  <Link
                    href="/projects/new"
                    className="group flex h-full min-h-72 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border p-6 text-center text-muted transition hover:border-cyan/60 hover:text-foreground"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full border border-border text-2xl transition group-hover:scale-110 group-hover:border-cyan group-hover:text-cyan">
                      +
                    </span>
                    <span className="font-medium">Nouvelle montagne</span>
                    <span className="text-xs">Un nouveau projet, un nouveau relief.</span>
                  </Link>
                </li>
              )}
              {tab === "archived" && list.length === 0 && (
                <li className="col-span-full rounded-2xl border border-border p-8 text-center text-sm text-muted">
                  Aucune montagne archivée. Les projets terminés que tu archives apparaîtront ici.
                </li>
              )}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────── Ascension mise en avant ─────────────────────────── */

function Featured({ project, uid, reduceMotion, today }: { project: Project; uid: string; reduceMotion: boolean; today: string | null }) {
  const [loaded, setLoaded] = useState<{ projectId: string; milestones: Milestone[] } | null>(null);
  const webgl = useWebglSupport();
  const theme = project.ascensionTheme;
  const info = THEMES[theme];
  const progress = clampPct(project.progress);

  useEffect(() => watchMilestones(project.id, (milestones) => setLoaded({ projectId: project.id, milestones })), [project.id]);

  // Tant que les jalons du projet courant ne sont pas arrivés : noms par défaut du thème.
  const milestones = loaded?.projectId === project.id ? loaded.milestones : [];
  const camps = CAMP_THRESHOLDS.map((threshold, i) => ({
    threshold,
    name: milestones.find((m) => m.threshold === threshold)?.name ?? info.camps[i],
  }));
  const next = camps.find((c) => progress < c.threshold);
  const days = daysUntil(project, today);
  const pace = paceOf(project, today);

  return (
    <section
      aria-labelledby="featured-title"
      className="kdl-rise mt-8 overflow-hidden rounded-3xl border border-border bg-surface/60 shadow-2xl shadow-black/30"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="flex flex-col p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: info.accent }}>
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style={{ background: info.accent }} />
              <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: info.accent }} />
            </span>
            Ascension en cours
          </div>
          <h2 id="featured-title" className="mt-3 text-2xl font-bold leading-tight">
            {project.name}
          </h2>
          {project.description && <p className="mt-2 line-clamp-3 text-sm text-muted">{project.description}</p>}

          <div className="mt-6 flex items-center gap-5">
            <ProgressRing value={progress} color={info.accent} />
            <div className="text-sm">
              <p className="text-muted">Prochain camp</p>
              <p className="font-medium">
                {next ? (
                  <>
                    {next.name} <span className="text-muted">· {next.threshold} %</span>
                  </>
                ) : (
                  <span className="text-emerald">Sommet atteint 🏁</span>
                )}
              </p>
              <p className="mt-1 text-xs text-muted">
                {days === null ? "Sans date cible" : countdownLong(days)}
                {pace && <span className={`ml-2 ${pace.className}`}>· {pace.label}</span>}
              </p>
            </div>
          </div>

          {/* Camps de base */}
          <ol className="mt-6 space-y-2.5">
            {camps.map((c) => {
              const reached = progress >= c.threshold;
              return (
                <li key={c.threshold} className="flex items-center gap-3 text-sm">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
                      reached ? "border-transparent text-background" : "border-border text-muted"
                    }`}
                    style={reached ? { background: c.threshold === 100 ? "#38ea9c" : info.accent } : undefined}
                  >
                    {reached ? "✓" : c.threshold}
                  </span>
                  <span className={reached ? "text-foreground" : "text-muted"}>{c.name}</span>
                </li>
              );
            })}
          </ol>

          <div className="mt-auto flex flex-wrap items-center gap-3 pt-8">
            <Link
              href={`/projects/${project.id}`}
              className="rounded-lg bg-linear-to-r from-cyan to-emerald px-5 py-2.5 text-sm font-semibold text-background transition hover:brightness-110"
            >
              Reprendre l&apos;ascension →
            </Link>
            <Link href={`/projects/${project.id}/tasks`} className="text-sm text-muted hover:text-foreground">
              Voir les tâches
            </Link>
            <span className="ml-auto rounded-full border border-border px-2.5 py-1 text-xs text-muted">{ROLE_LABEL[roleIn(project, uid)]}</span>
          </div>
        </div>

        <div className="relative h-80 sm:h-96 lg:h-auto lg:min-h-[30rem]" style={{ background: info.background }}>
          {webgl === false ? (
            <MountainArt theme={theme} seedText={project.name} progress={progress} animate={!reduceMotion} className="h-full w-full" />
          ) : webgl ? (
            <AscensionPreview
              theme={theme}
              seedText={project.name}
              projectName={project.name}
              camps={camps}
              activeCamp={null}
              reduceMotion={reduceMotion}
              progress={progress}
            />
          ) : null}
          <div className="pointer-events-none absolute bottom-3 right-4 text-[11px] text-white/45">Fais glisser pour tourner autour</div>
        </div>
      </div>
    </section>
  );
}

function ProgressRing({ value, color }: { value: number; color: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-20 w-20 shrink-0" role="img" aria-label={`Progression : ${value} %`}>
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeWidth="6" className="text-border" />
        <circle
          cx="36"
          cy="36"
          r={r}
          fill="none"
          stroke={value >= 100 ? "#38ea9c" : color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${(c * value) / 100} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-bold">
        {value}
        <span className="text-xs text-muted">%</span>
      </span>
    </div>
  );
}

/* ─────────────────────────── Vignette d'une montagne ─────────────────────────── */

function MountainCard({ project, role, today, animate }: { project: Project; role: ProjectRole; today: string | null; animate: boolean }) {
  const theme = project.ascensionTheme;
  const info = THEMES[theme];
  const progress = clampPct(project.progress);
  const days = daysUntil(project, today);
  const pace = paceOf(project, today);
  const summit = isSummitReached(project) || progress >= 100;
  const team = 1 + (project.members?.length ?? 0);

  return (
    <Link
      href={`/projects/${project.id}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface transition duration-300 hover:-translate-y-1 hover:border-white/20 hover:shadow-2xl hover:shadow-black/40 motion-reduce:hover:translate-y-0"
    >
      <div className="relative h-40 overflow-hidden">
        <MountainArt
          theme={theme}
          seedText={project.name}
          progress={progress}
          animate={animate}
          className="h-full w-full transition duration-500 group-hover:scale-[1.04] motion-reduce:group-hover:scale-100"
        />
        <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11px] text-white/85 backdrop-blur">
          <ThemeIcon theme={theme} color={info.accent} size={14} />
          {info.label}
        </div>
        {summit && (
          <div className="absolute right-3 top-3 rounded-full bg-emerald/90 px-2.5 py-1 text-[11px] font-semibold text-background">
            Sommet atteint
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-2 font-semibold leading-snug">{project.name}</h3>
          <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted">{ROLE_LABEL[role]}</span>
        </div>
        {project.description && <p className="mt-1.5 line-clamp-2 text-sm text-muted">{project.description}</p>}

        <div className="mt-auto pt-5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-semibold" style={{ color: summit ? "#38ea9c" : info.accent }}>
              {progress} %
            </span>
            <span className="text-xs text-muted">
              {project.tasksTotal ? `${project.tasksDone ?? 0}/${project.tasksTotal} tâches` : "Aucune tâche"}
            </span>
          </div>
          {/* Barre de progression jalonnée par les camps */}
          <div className="relative mt-2 h-1.5 rounded-full bg-border">
            <div
              className="h-full rounded-full transition-[width] duration-700"
              style={{ width: `${progress}%`, background: summit ? "#38ea9c" : info.accent }}
            />
            {[25, 50, 75].map((th) => (
              <span
                key={th}
                className="absolute top-1/2 h-2.5 w-0.5 -translate-y-1/2 rounded bg-background"
                style={{ left: `${th}%` }}
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-muted">
            <span title={project.targetDate ? `Sommet visé le ${formatShort(project.targetDate.toDate())}` : undefined}>
              {summit ? "Terminé" : days === null ? "Sans date" : countdown(days)}
              {pace && <span className={`ml-1.5 ${pace.className}`}>· {pace.label}</span>}
            </span>
            <span className="flex items-center gap-1" title={`${team} grimpeur${team > 1 ? "s" : ""}`}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.5 3 5.2" />
              </svg>
              {team}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

/* ─────────────────────────── États ─────────────────────────── */

function NewMountainButton() {
  return (
    <Link
      href="/projects/new"
      className="inline-flex items-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-4 py-2.5 text-sm font-semibold text-background shadow-lg shadow-cyan/10 transition hover:brightness-110"
    >
      <span className="text-base leading-none">+</span> Nouvelle montagne
    </Link>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface/70 px-4 py-3.5 backdrop-blur">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`mt-1 text-2xl font-bold tabular-nums ${accent ?? ""}`}>{value}</dd>
      {hint && <dd className="mt-0.5 truncate text-xs text-muted" title={hint}>{hint}</dd>}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="mt-8" role="status" aria-label="Chargement de tes montagnes">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[5.25rem] animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="mt-8 h-[30rem] animate-pulse rounded-3xl bg-surface" />
    </div>
  );
}

function EmptyState({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <div className="kdl-rise mt-10 overflow-hidden rounded-3xl border border-border bg-surface/60">
      <div className="relative mx-auto aspect-[32/15] max-w-2xl [mask-image:linear-gradient(to_right,transparent,black_18%,black_82%,transparent)]">
        <MountainArt theme="mountain" seedText="kendeliboso" progress={0} animate={!reduceMotion} className="h-full w-full" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-surface to-transparent" />
      </div>
      <div className="px-6 pb-10 text-center sm:px-10">
        <h2 className="text-xl font-semibold">Aucune montagne à l&apos;horizon… pour l&apos;instant.</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          Crée ton premier projet : il deviendra une montagne unique, avec ses camps de base et ton équipe
          en cordée jusqu&apos;au sommet.
        </p>
        <div className="mt-6 flex justify-center">
          <NewMountainButton />
        </div>
        <p className="mt-4 text-xs text-muted">Invité dans une équipe ? Ouvre le lien reçu par e-mail, puis saisis le code qui l&apos;accompagne.</p>
      </div>
    </div>
  );
}

/* ─────────────────────────── Dates ─────────────────────────── */

function stamp(t?: { toMillis(): number } | null) {
  return t ? t.toMillis() : Number.MAX_SAFE_INTEGER; // création en cours : en tête
}

function clampPct(v?: number) {
  return Math.round(Math.min(100, Math.max(0, v ?? 0)));
}

/** Jours restants avant la date cible (négatif : dépassée), null sans date. */
function daysUntil(p: Project, today: string | null): number | null {
  if (!p.targetDate || !today) return null;
  const start = new Date(`${today}T00:00:00`).getTime();
  return Math.ceil((p.targetDate.toMillis() - start) / 86_400_000) - 1;
}

function countdown(days: number) {
  if (days < 0) return `En retard de ${-days} j`;
  if (days === 0) return "Aujourd'hui";
  return `J-${days}`;
}

function countdownLong(days: number) {
  if (days < 0) return `Date dépassée de ${-days} jour${-days > 1 ? "s" : ""}`;
  if (days === 0) return "Sommet visé aujourd'hui";
  return `Sommet dans ${days} jour${days > 1 ? "s" : ""}`;
}

/** Rythme : progression réelle comparée au temps écoulé depuis la création. */
function paceOf(p: Project, today: string | null): { label: string; className: string } | null {
  if (!p.targetDate || !p.createdAt || !today || p.status === "ARCHIVED") return null;
  const progress = clampPct(p.progress);
  if (progress >= 100) return null;
  const start = p.createdAt.toMillis();
  const end = p.targetDate.toMillis();
  const now = new Date(`${today}T12:00:00`).getTime();
  if (end <= start) return null;
  const expected = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
  if (expected < 5) return null; // trop tôt pour juger
  const gap = progress - expected;
  if (gap >= 5) return { label: "en avance", className: "text-emerald" };
  if (gap <= -12) return { label: "à la traîne", className: "text-amber-300" };
  return { label: "dans les temps", className: "text-muted" };
}
