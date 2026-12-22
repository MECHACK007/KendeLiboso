"use client";

/**
 * Rapports d'Ascension — version simple (22 déc. 2026).
 * CDCF Phase D, étape 16 (§4.5), sans le rapport hebdomadaire par IA prévu
 * pour la version suivante. Tout vient de données déjà lisibles par la cordée :
 *
 *   - progression dans le temps (événements de fusion écrits par le webhook) ;
 *   - temps restant avant la date cible et estimation au rythme moyen ;
 *   - tâches terminées et ouvertes par camp ;
 *   - contributions par membre (tâches assignées, fusions qui les ont terminées) ;
 *   - dernières fusions.
 *
 * Téléphone d'abord (360 px). Graphique en SVG simple, sans bibliothèque.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { CAMP_THRESHOLDS, THEMES } from "@/components/ascension/themes";
import { Avatar } from "@/components/profile/Avatar";
import { FlagIcon, GitIcon, Loading, ProjectNotFound } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { formatShort, useNow } from "@/lib/clientHooks";
import {
  buildReport,
  DAY_MS,
  type CampRow,
  type MemberRow,
  type MergeRow,
  type ProgressPoint,
  type Report,
  type Schedule,
} from "@/lib/reports";
import type { MergeEvent, Project } from "@/lib/types";
import { watchMergeHistory } from "@/services/merges";
import type { TeamMember } from "@/services/tasks";

const card = "rounded-xl border border-border bg-surface";

function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n > 1 ? many : word}`;
}

function formatLong(ms: number) {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(ms));
}

export function ReportsScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { project, milestones, tasks, team } = useTaskContext(projectId);
  const [merges, setMerges] = useState<{ id: string; list: MergeEvent[] | null } | null>(null);
  const now = useNow();

  useEffect(() => watchMergeHistory(projectId, (list) => setMerges({ id: projectId, list })), [projectId]);
  const mergeList = merges?.id === projectId ? merges.list : undefined;

  // Recalcul à la minute : l'horloge partagée bat toutes les 15 s.
  const minute = Math.floor(now / 60_000);
  const report = useMemo<Report | null>(() => {
    if (!project || !tasks || !mergeList || minute === 0) return null;
    const info = THEMES[project.ascensionTheme] ?? THEMES.mountain;
    return buildReport({
      project,
      tasks,
      merges: mergeList,
      milestones,
      memberUids: [project.ownerId, ...(project.members ?? []).filter((u) => u !== project.ownerId)],
      thresholds: CAMP_THRESHOLDS,
      defaultCampNames: info.camps,
      now: minute * 60_000,
    });
  }, [project, tasks, mergeList, milestones, minute]);

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project) return <ProjectNotFound />;

  const base = `/projects/${project.id}`;
  const failed = tasks === null || mergeList === null;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Rapports d&apos;Ascension</h1>
        <p className="mt-1 text-sm text-muted">
          Où en est la montagne, au fil des fusions, camp par camp et grimpeur par grimpeur.
        </p>
      </header>

      {failed ? (
        <p className={`${card} px-4 py-6 text-sm text-muted`}>Impossible de lire les données de ce projet.</p>
      ) : !report ? (
        <Loading label="Préparation du rapport…" />
      ) : (
        <>
          <SummaryTiles report={report} />
          <ProgressChart report={report} />
          <ScheduleCard project={project} schedule={report.schedule} progress={report.progress} base={base} />
          <CampsCard camps={report.camps} />
          <MembersCard report={report} team={team} />
          <RecentMerges merges={report.recentMerges} total={report.mergeCount} base={base} />
        </>
      )}
    </section>
  );
}

/* ─────────────────────────── Chiffres clés ─────────────────────────── */

function daysLeftLabel(s: Schedule) {
  if (s.verdict === "summit") return { value: "🏁", hint: "Sommet atteint" };
  if (s.daysLeft === null) return { value: "—", hint: "Pas de date cible" };
  if (s.daysLeft < 0) return { value: `+${-s.daysLeft} j`, hint: "Date cible passée" };
  if (s.daysLeft === 0) return { value: "J-0", hint: "C'est aujourd'hui" };
  return { value: `J-${s.daysLeft}`, hint: "Avant la date cible" };
}

function SummaryTiles({ report }: { report: Report }) {
  const left = daysLeftLabel(report.schedule);
  const tiles = [
    { label: "Progression", value: `${report.progress} %`, hint: report.progress >= 100 ? "Sommet" : "de la montagne" },
    {
      label: "Tâches terminées",
      value: `${report.totals.done}/${report.totals.total}`,
      hint: plural(report.totals.open, "ouverte"),
    },
    { label: "Fusions", value: String(report.mergeCount), hint: "qui ont fait monter" },
    { label: "Temps restant", value: left.value, hint: left.hint },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3">
      {tiles.map((t) => (
        <div key={t.label} className={`${card} min-w-0 px-4 py-3`}>
          <dt className="truncate text-xs text-muted">{t.label}</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{t.value}</dd>
          <dd className="truncate text-xs text-muted">{t.hint}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ─────────────────────────── Progression dans le temps ─────────────────────────── */

const W = 320;
const H = 168;
const PAD = { left: 34, right: 10, top: 10, bottom: 24 };

function ProgressChart({ report }: { report: Report }) {
  const { series, schedule, mergeCount, progress } = report;
  const start = series[0].t;
  const last = series[series.length - 1].t;
  const target = schedule.targetAt !== null && schedule.targetAt > start ? schedule.targetAt : null;
  // Au moins un jour d'axe, et la date cible si elle est à venir.
  const end = Math.max(last, target ?? 0, start + DAY_MS);

  const x = (t: number) => PAD.left + ((t - start) / (end - start)) * (W - PAD.left - PAD.right);
  const y = (p: number) => PAD.top + (1 - p / 100) * (H - PAD.top - PAD.bottom);
  const line = series.map((pt: ProgressPoint) => `${x(pt.t).toFixed(1)},${y(pt.progress).toFixed(1)}`).join(" ");
  const area = `${x(start).toFixed(1)},${y(0)} ${line} ${x(last).toFixed(1)},${y(0)}`;
  const tip = series[series.length - 1];

  const summary =
    mergeCount === 0
      ? `Aucune fusion pour l'instant, progression ${progress} %.`
      : `De ${series[0].progress} % le ${formatShort(new Date(start))} à ${progress} % aujourd'hui, en ${plural(mergeCount, "fusion")}.`;

  return (
    <section aria-labelledby="rep-chart" className={`${card} p-4`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="rep-chart" className="font-semibold">
          Progression dans le temps
        </h2>
        <span className="text-sm text-muted tabular-nums">{progress} %</span>
      </div>

      <figure className="mt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={summary}>
          {/* Repères des camps */}
          {CAMP_THRESHOLDS.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t) + 3.5} textAnchor="end" className="fill-muted" fontSize={10}>
                {t} %
              </text>
            </g>
          ))}
          <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth={1} />

          {/* Date cible */}
          {target !== null && (
            <g>
              <line
                x1={x(target)}
                x2={x(target)}
                y1={PAD.top}
                y2={y(0)}
                className="stroke-amber-300/70"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <text
                x={x(target) - 3}
                y={PAD.top + 9}
                textAnchor="end"
                className="fill-amber-200"
                fontSize={9}
              >
                Cible
              </text>
            </g>
          )}

          <polygon points={area} className="fill-cyan/10" />
          <polyline
            points={line}
            fill="none"
            className={progress >= 100 ? "stroke-emerald" : "stroke-cyan"}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={x(tip.t)} cy={y(tip.progress)} r={3.5} className={progress >= 100 ? "fill-emerald" : "fill-cyan"} />

          {/* Dates de l'axe */}
          <text x={PAD.left} y={H - 6} className="fill-muted" fontSize={10}>
            {formatShort(new Date(start))}
          </text>
          <text x={W - PAD.right} y={H - 6} textAnchor="end" className="fill-muted" fontSize={10}>
            {formatShort(new Date(end))}
          </text>
        </svg>
        <figcaption className="mt-2 text-xs text-muted">
          {mergeCount === 0
            ? "La courbe montera à la première fusion du chef sur la branche suivie."
            : `${summary} Elle peut baisser quand des tâches sont ajoutées.`}
        </figcaption>
      </figure>
    </section>
  );
}

/* ─────────────────────────── Temps restant ─────────────────────────── */

function ScheduleCard({
  project,
  schedule: s,
  progress,
  base,
}: {
  project: Project;
  schedule: Schedule;
  progress: number;
  base: string;
}) {
  const rate = s.ratePerWeek !== null ? `${s.ratePerWeek.toLocaleString("fr-FR")} points par semaine` : null;
  const projected = s.projectedAt !== null ? formatLong(s.projectedAt) : null;
  const gap = s.gapDays !== null ? Math.abs(s.gapDays) : 0;

  let headline: ReactNode;
  let detail: ReactNode = null;
  let tone = "text-foreground";

  switch (s.verdict) {
    case "summit":
      tone = "text-emerald";
      headline = "Sommet atteint 🏁";
      detail = project.completedAt ? `Le ${formatLong(project.completedAt.toMillis())}.` : null;
      break;
    case "overdue":
      tone = "text-amber-200";
      headline = `Date cible passée de ${plural(-(s.daysLeft ?? 0), "jour")}`;
      detail = `Elle était fixée au ${formatLong(s.targetAt as number)}, la montagne est à ${progress} %.`;
      break;
    case "no-target":
      headline = "Pas de date cible";
      detail = `Au rythme moyen (${rate}), le sommet serait atteint vers le ${projected}.`;
      break;
    case "unknown":
      headline = s.targetAt === null ? "Pas de date cible" : `${plural(s.daysLeft ?? 0, "jour")} avant la date cible`;
      detail =
        s.targetAt === null
          ? "L'estimation viendra après la première fusion."
          : `Objectif : le ${formatLong(s.targetAt)}. L'estimation viendra après la première fusion.`;
      break;
    default: {
      headline = `${plural(s.daysLeft ?? 0, "jour")} avant la date cible`;
      const verdict =
        s.verdict === "ahead"
          ? `en avance d'environ ${plural(gap, "jour")}`
          : s.verdict === "late"
            ? `en retard d'environ ${plural(gap, "jour")}`
            : "dans les temps";
      tone = s.verdict === "late" ? "text-amber-200" : s.verdict === "ahead" ? "text-emerald" : "text-cyan";
      detail = (
        <>
          Objectif : le {formatLong(s.targetAt as number)}. Au rythme moyen ({rate}), sommet estimé vers le {projected} :{" "}
          <span className={`font-medium ${tone}`}>{verdict}</span>.
        </>
      );
    }
  }

  return (
    <section aria-labelledby="rep-schedule" className={`${card} p-4`}>
      <h2 id="rep-schedule" className="font-semibold">
        Temps restant
      </h2>
      <p className={`mt-2 text-lg font-semibold ${s.verdict === "ahead" || s.verdict === "late" || s.verdict === "on-track" ? "" : tone}`}>
        {headline}
      </p>
      {detail && <p className="mt-1 text-sm text-muted">{detail}</p>}
      {s.targetAt === null && s.verdict !== "summit" && (
        <Link href={`${base}/settings`} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-cyan hover:underline">
          Fixer une date dans les réglages
        </Link>
      )}
      {s.projectedAt !== null && s.verdict !== "summit" && (
        <p className="mt-2 text-xs text-muted">
          Estimation simple, sur le rythme moyen depuis le début de l&apos;ascension.
        </p>
      )}
    </section>
  );
}

/* ─────────────────────────── Par camp ─────────────────────────── */

function CampsCard({ camps }: { camps: CampRow[] }) {
  return (
    <section aria-labelledby="rep-camps" className={card}>
      <h2 id="rep-camps" className="px-4 pt-4 font-semibold">
        Tâches par camp
      </h2>
      <ul className="mt-2 divide-y divide-border">
        {camps.map((c) => {
          const total = c.done + c.open;
          const pct = total > 0 ? (c.done / total) * 100 : 0;
          return (
            <li key={c.key} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="flex min-w-0 items-center gap-1.5">
                  <FlagIcon className={`h-3.5 w-3.5 shrink-0 ${c.crossed ? "text-emerald" : "text-muted"}`} />
                  <span className="truncate font-medium">{c.name}</span>
                </p>
                <span className="shrink-0 text-xs text-muted">
                  {c.threshold === null
                    ? ""
                    : c.crossed
                      ? c.crossedAt
                        ? `Franchi le ${formatShort(new Date(c.crossedAt))}`
                        : "Franchi"
                      : `à ${c.threshold} %`}
                </span>
              </div>
              {total === 0 ? (
                <p className="mt-1 text-xs text-muted">Aucune tâche rattachée</p>
              ) : (
                <>
                  <div
                    role="img"
                    aria-label={`${c.done} terminées sur ${total}`}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
                  >
                    <span className="block h-full rounded-full bg-emerald" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    {plural(c.done, "terminée")} · {plural(c.open, "ouverte")}
                  </p>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ─────────────────────────── Contributions ─────────────────────────── */

function MembersCard({ report, team }: { report: Report; team: TeamMember[] }) {
  const maxDone = Math.max(1, ...report.members.map((m) => m.done));
  const extras = [
    report.unassignedDone > 0 && `${plural(report.unassignedDone, "tâche terminée", "tâches terminées")} sans personne assignée`,
    report.formerMembersDone > 0 &&
      `${plural(report.formerMembersDone, "tâche terminée", "tâches terminées")} par des personnes qui ont quitté la cordée`,
  ].filter(Boolean) as string[];

  return (
    <section aria-labelledby="rep-members" className={card}>
      <h2 id="rep-members" className="px-4 pt-4 font-semibold">
        Contributions
      </h2>
      <p className="px-4 pt-1 text-xs text-muted">
        Tâches assignées à chacun. Une tâche à deux compte pour les deux.
      </p>
      <ul className="mt-2 divide-y divide-border">
        {report.members.map((m) => (
          <MemberLine key={m.uid} row={m} member={team.find((t) => t.uid === m.uid)} maxDone={maxDone} />
        ))}
      </ul>
      {extras.length > 0 && (
        <ul className="border-t border-border px-4 py-3 text-xs text-muted">
          {extras.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MemberLine({ row, member, maxDone }: { row: MemberRow; member?: TeamMember; maxDone: number }) {
  const name = member?.name ?? "Grimpeur";
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Avatar name={name} src={member?.photoURL} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">
            {name}
            {member?.isOwner && <span className="ml-1.5 text-xs font-normal text-cyan">Chef</span>}
          </span>
          <span className="shrink-0 text-sm tabular-nums">{row.done}</span>
        </p>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
          <span
            className="block h-full rounded-full bg-linear-to-r from-cyan to-emerald"
            style={{ width: `${(row.done / maxDone) * 100}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-muted">
          {plural(row.done, "terminée")} · {plural(row.open, "ouverte")} · {plural(row.merges, "fusion")}
        </p>
      </div>
    </li>
  );
}

/* ─────────────────────────── Dernières fusions ─────────────────────────── */

function RecentMerges({ merges, total, base }: { merges: MergeRow[]; total: number; base: string }) {
  return (
    <section aria-labelledby="rep-merges" className={card}>
      <h2 id="rep-merges" className="flex items-baseline justify-between px-4 pt-4 font-semibold">
        Dernières fusions
        {total > merges.length && <span className="text-sm font-normal text-muted">{total} au total</span>}
      </h2>
      {merges.length === 0 ? (
        <div className="px-4 pb-4 pt-2">
          <p className="text-sm text-muted">
            Aucune fusion pour l&apos;instant. Une tâche passe à Terminée quand le chef fusionne une PR qui cite son
            numéro (#task-N) dans la branche suivie.
          </p>
          <Link href={`${base}/github`} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-cyan hover:underline">
            Voir l&apos;écran GitHub
          </Link>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {merges.map((m) => (
            <MergeLine key={m.id} row={m} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MergeLine({ row }: { row: MergeRow }) {
  const title = row.kind === "push" ? "Push direct" : row.prNumber ? `PR n°${row.prNumber}` : "Fusion";
  const body = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald/40 bg-emerald/10 text-emerald">
        <GitIcon />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{title}</span>
          {row.at !== null && <span className="shrink-0 text-xs text-muted">{formatShort(new Date(row.at))}</span>}
        </span>
        <span className="block text-xs text-muted">
          {plural(row.taskCount, "tâche terminée", "tâches terminées")} · {row.progressBefore} → {row.progressAfter} %
        </span>
        {row.camps.length > 0 && (
          <span className="mt-0.5 block truncate text-xs text-amber-200">Camp franchi : {row.camps.join(", ")}</span>
        )}
      </span>
    </>
  );
  const cls = "flex min-h-14 items-center gap-3 px-4 py-2.5";
  if (!row.url) return <li className={cls}>{body}</li>;
  return (
    <li>
      <a href={row.url} target="_blank" rel="noopener noreferrer" className={`${cls} transition hover:bg-white/5`}>
        {body}
        <span className="sr-only">(ouvre GitHub)</span>
      </a>
    </li>
  );
}
