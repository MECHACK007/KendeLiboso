"use client";

/**
 * Vue d'Élan — 6e écran de la version stable (22 déc. 2026).
 * CDCF Phase C, étape 9 : en un coup d'œil, ce que j'ai à faire, où en est
 * la montagne et ce qui vient de se passer dans la cordée.
 *
 *   - Mes tâches : celles qui me sont assignées et pas encore terminées,
 *     En revue puis En cours puis À faire.
 *   - Progression : pourcentage, tâches terminées, prochain camp (25/50/75/100 %).
 *   - Activité récente : fusions du chef, tâches prises, arrivées, camps franchis.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { CAMP_THRESHOLDS, THEMES } from "@/components/ascension/themes";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import { CheckIcon, FlagIcon, GitIcon, Loading, PlusIcon, ProjectNotFound, StatusBadge } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { useNow } from "@/lib/clientHooks";
import type { Activity, Milestone, Project, Task, TaskStatus } from "@/lib/types";
import { joinNames, watchElanActivity } from "@/services/activity";
import { taskRef, type TeamMember } from "@/services/tasks";
import { formatSince } from "@/services/team";

/** Ordre de « Mes tâches » : ce qui est le plus près de la fusion d'abord. */
const MY_ORDER: Record<TaskStatus, number> = { IN_REVIEW: 0, IN_PROGRESS: 1, TODO: 2, DONE: 3 };
const MY_TASKS_SHOWN = 6;

export function ElanScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, milestones, tasks, team } = useTaskContext(projectId);

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  const base = `/projects/${project.id}`;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Vue d&apos;Élan</h1>
        <p className="mt-1 text-sm text-muted">Tes tâches, la progression de la montagne et ce qui bouge dans la cordée.</p>
      </header>

      <ProgressCard project={project} milestones={milestones} tasks={tasks} base={base} />
      <MyTasks tasks={tasks} uid={user.uid} base={base} />
      <RecentActivity projectId={project.id} team={team} base={base} />
    </section>
  );
}

/* ─────────────────────────── Progression ─────────────────────────── */

function ProgressCard({
  project,
  milestones,
  tasks,
  base,
}: {
  project: Project;
  milestones: Milestone[];
  tasks: Task[] | null | undefined;
  base: string;
}) {
  // Les compteurs du projet viennent du trigger onTaskWrite ; en attendant
  // qu'il passe (ou s'il n'a jamais tourné), on compte les tâches chargées.
  const counted = tasks ? { total: tasks.length, done: tasks.filter((t) => t.status === "DONE").length } : null;
  const total = project.tasksTotal ?? counted?.total ?? 0;
  const done = project.tasksDone ?? counted?.done ?? 0;
  const raw = project.progress ?? (total > 0 ? (done / total) * 100 : 0);
  const progress = Math.round(Math.min(100, Math.max(0, raw)));

  const info = THEMES[project.ascensionTheme] ?? THEMES.mountain;
  const camps = CAMP_THRESHOLDS.map((threshold, i) => ({
    threshold,
    name: milestones.find((m) => m.threshold === threshold)?.name ?? info.camps[i],
  }));
  const next = camps.find((c) => progress < c.threshold);
  const summit = progress >= 100;

  return (
    <section aria-labelledby="elan-progress" className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="elan-progress" className="font-semibold">
          Progression
        </h2>
        <span className="text-sm text-muted">
          {total > 0 ? `${done}/${total} tâche${total > 1 ? "s" : ""} terminée${done > 1 ? "s" : ""}` : "Aucune tâche"}
        </span>
      </div>

      <p className="mt-3 flex items-baseline gap-1">
        <span className="text-4xl font-bold tabular-nums">{progress}</span>
        <span className="text-lg text-muted">%</span>
      </p>

      <div
        role="progressbar"
        aria-label="Progression de la montagne"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-white/10"
      >
        <span
          className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 motion-reduce:transition-none ${
            summit ? "bg-emerald" : "bg-linear-to-r from-cyan to-emerald"
          }`}
          style={{ width: `${progress}%` }}
        />
        {/* Repères des camps à 25, 50 et 75 % */}
        {CAMP_THRESHOLDS.slice(0, -1).map((t) => (
          <span key={t} aria-hidden className="absolute inset-y-0 w-px bg-background/70" style={{ left: `${t}%` }} />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <p className="flex min-w-0 items-center gap-1.5 text-muted">
          <FlagIcon className="h-4 w-4 shrink-0 text-emerald" />
          {summit ? (
            <span>Sommet atteint 🏁</span>
          ) : next ? (
            <span className="min-w-0 truncate">
              Prochain camp : <span className="font-medium text-foreground">{next.name}</span> à {next.threshold} %
            </span>
          ) : null}
        </p>
        <Link href={base} className="flex min-h-11 items-center text-sm font-medium text-cyan hover:underline">
          Voir la montagne
        </Link>
      </div>
    </section>
  );
}

/* ─────────────────────────── Mes tâches ─────────────────────────── */

function MyTasks({
  tasks,
  uid,
  base,
}: {
  tasks: Task[] | null | undefined;
  uid: string;
  base: string;
}) {
  const [showAll, setShowAll] = useState(false);

  const mine = (tasks ?? [])
    .filter((t) => t.status !== "DONE" && t.assignedTo.includes(uid))
    .sort((a, b) => MY_ORDER[a.status] - MY_ORDER[b.status] || a.number - b.number);
  const free = (tasks ?? []).filter((t) => t.status !== "DONE" && t.assignedTo.length === 0).length;
  const shown = showAll ? mine : mine.slice(0, MY_TASKS_SHOWN);

  return (
    <section aria-labelledby="elan-mine" className="rounded-xl border border-border bg-surface">
      <h2 id="elan-mine" className="flex items-baseline justify-between px-4 pt-4 font-semibold">
        Mes tâches
        {tasks && <span className="text-sm font-normal text-muted">{mine.length} ouverte{mine.length > 1 ? "s" : ""}</span>}
      </h2>

      {tasks === undefined ? (
        <p className="px-4 py-6 text-sm text-muted" role="status">
          Chargement de tes tâches…
        </p>
      ) : tasks === null ? (
        <p className="px-4 py-6 text-sm text-muted">Impossible de lire les tâches de ce projet.</p>
      ) : mine.length === 0 ? (
        <div className="px-4 pb-4 pt-2">
          <p className="text-sm text-muted">
            {free > 0
              ? `Rien ne t'est assigné pour l'instant. ${free} tâche${free > 1 ? "s" : ""} libre${free > 1 ? "s" : ""} t'attend${free > 1 ? "ent" : ""}.`
              : "Rien ne t'est assigné pour l'instant."}
          </p>
          <div className="mt-3">
            <Link
              href={`${base}/tasks`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm transition hover:border-muted"
            >
              {free > 0 ? "Prendre une tâche" : "Voir les tâches"}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-border">
            {shown.map((t) => (
              <li key={t.id}>
                <Link
                  href={`${base}/tasks/${t.id}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition hover:bg-white/5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted tabular-nums">{taskRef(t)}</span>
                    <span className="block truncate font-medium">{t.title}</span>
                  </span>
                  <StatusBadge status={t.status} className="shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
          {mine.length > MY_TASKS_SHOWN && (
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="flex min-h-11 w-full items-center justify-center border-t border-border text-sm text-cyan hover:underline"
            >
              {showAll ? "Afficher moins" : `Afficher les ${mine.length} tâches`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/* ─────────────────────────── Activité récente ─────────────────────────── */

function RecentActivity({ projectId, team, base }: { projectId: string; team: TeamMember[]; base: string }) {
  const [feed, setFeed] = useState<{ id: string; list: Activity[] | null } | null>(null);
  const now = useNow();

  useEffect(() => watchElanActivity(projectId, (list) => setFeed({ id: projectId, list })), [projectId]);

  const entries = feed?.id === projectId ? feed.list : undefined;
  const nameOf = (uid: string) => team.find((m) => m.uid === uid)?.name ?? "Un grimpeur";
  const memberOf = (uid: string) => team.find((m) => m.uid === uid);

  return (
    <section aria-labelledby="elan-activity" className="rounded-xl border border-border bg-surface">
      <h2 id="elan-activity" className="px-4 pt-4 font-semibold">
        Activité récente
      </h2>

      {entries === undefined ? (
        <p className="px-4 py-6 text-sm text-muted" role="status">
          Chargement de l&apos;activité…
        </p>
      ) : entries === null ? (
        <p className="px-4 py-6 text-sm text-muted">Impossible de lire l&apos;activité de ce projet.</p>
      ) : entries.length === 0 ? (
        <p className="px-4 pb-4 pt-2 text-sm text-muted">
          Rien pour l&apos;instant. Les fusions du chef, les tâches prises et les arrivées dans la cordée s&apos;afficheront ici.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {entries.map((a) => (
            <ActivityRow
              key={a.id}
              entry={a}
              when={now ? formatSince(a.createdAt.toMillis(), now) : ""}
              nameOf={nameOf}
              memberOf={memberOf}
              base={base}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ActivityRow({
  entry,
  when,
  nameOf,
  memberOf,
  base,
}: {
  entry: Activity;
  when: string;
  nameOf: (uid: string) => string;
  memberOf: (uid: string) => TeamMember | undefined;
  base: string;
}) {
  let icon: ReactNode;
  let text: ReactNode;
  let href: string | null = null;
  let external = false;

  switch (entry.type) {
    case "merge":
      icon = (
        <Bubble className="border-emerald/40 bg-emerald/10 text-emerald">
          <GitIcon />
        </Bubble>
      );
      text = entry.message;
      if (entry.url?.startsWith("https://github.com/")) {
        href = entry.url;
        external = true;
      }
      break;
    case "task_taken": {
      const people = entry.assignees ?? [];
      const first = people.length === 1 ? memberOf(people[0]) : undefined;
      icon = first ? (
        <Avatar name={first.name} src={first.photoURL} size={32} />
      ) : (
        <Bubble className="border-cyan/40 bg-cyan/10 text-cyan">
          <CheckIcon className="h-3.5 w-3.5" />
        </Bubble>
      );
      const who = joinNames(people.map(nameOf));
      const ref = entry.taskNumber ? `#task-${entry.taskNumber}` : "une tâche";
      text = (
        <>
          <span className="font-medium">{who}</span> {people.length > 1 ? "ont pris" : "a pris"} {ref}
          {entry.taskTitle ? <span className="text-muted"> · {entry.taskTitle}</span> : null}
        </>
      );
      if (entry.taskId) href = `${base}/tasks/${entry.taskId}`;
      break;
    }
    case "member_joined": {
      const m = entry.uid ? memberOf(entry.uid) : undefined;
      icon = m ? (
        <Avatar name={m.name} src={m.photoURL} size={32} />
      ) : (
        <Bubble className="border-cyan/40 bg-cyan/10 text-cyan">
          <PlusIcon className="h-3.5 w-3.5" />
        </Bubble>
      );
      text = (
        <>
          <span className="font-medium">{entry.uid ? nameOf(entry.uid) : "Un nouveau grimpeur"}</span> a rejoint la cordée
        </>
      );
      href = `${base}/team`;
      break;
    }
    default:
      // milestone : « Camp "…" franchi ! », écrit par le trigger des tâches.
      icon = (
        <Bubble className="border-amber-300/40 bg-amber-300/10 text-amber-200">
          <FlagIcon className="h-3.5 w-3.5" />
        </Bubble>
      );
      text = entry.message;
  }

  const body = (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm">{text}</span>
        {when && <span className="mt-0.5 block text-xs text-muted">{when}</span>}
      </span>
    </>
  );
  const row = "flex min-h-14 items-center gap-3 px-4 py-2.5";

  if (!href) return <li className={row}>{body}</li>;
  return (
    <li>
      {external ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={`${row} transition hover:bg-white/5`}>
          {body}
          <span className="sr-only">(ouvre GitHub)</span>
        </a>
      ) : (
        <Link href={href} className={`${row} transition hover:bg-white/5`}>
          {body}
        </Link>
      )}
    </li>
  );
}

function Bubble({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`flex h-8 w-8 items-center justify-center rounded-full border ${className}`}>{children}</span>;
}
