"use client";

/**
 * Écran des tâches d'un projet — CDCF §4.6.
 * Téléphone (360 px et plus) : une liste simple, filtrée par statut.
 * Tablette et plus (768 px) : quatre colonnes À faire → En cours → En revue → Terminée.
 * Les statuts avancent avec GitHub (#task-N dans un commit ou une PR) ;
 * « Terminée » n'arrive qu'à la fusion de la PR, jamais à la main.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import type { Milestone, Task, TaskStatus } from "@/lib/types";
import { roleIn } from "@/services/projects";
import { STATUS_LABEL, STATUS_ORDER, canCreateTask, taskRef, type TeamMember } from "@/services/tasks";
import { TaskCreateDialog } from "./TaskCreateDialog";
import {
  AssigneeStack,
  CampChip,
  GitIcon,
  Loading,
  PlusIcon,
  ProjectNotFound,
  STATUS_STYLE,
  StatusBadge,
  campName,
} from "./taskUi";
import { useTaskContext } from "./useTaskContext";

type Filter = "ALL" | "MINE" | TaskStatus;

export function TasksBoard() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, milestones, tasks, team } = useTaskContext(projectId);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Task | null>(null);

  if (project === undefined) return <Loading label="Chargement des tâches…" />;
  if (!project || !user) return <ProjectNotFound />;
  if (tasks === undefined) return <Loading label="Chargement des tâches…" />;
  if (tasks === null) return <ProjectNotFound />;

  const uid = user.uid;
  const role = roleIn(project, uid);
  const mayCreate = canCreateTask(project, uid);
  const base = `/projects/${projectId}`;

  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<
    TaskStatus,
    number
  >;
  const mine = tasks.filter((t) => t.assignedTo.includes(uid));
  const visible = filter === "ALL" ? tasks : filter === "MINE" ? mine : tasks.filter((t) => t.status === filter);

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "ALL", label: "Toutes", count: tasks.length },
    ...(role !== "observer" ? [{ key: "MINE" as Filter, label: "Les miennes", count: mine.length }] : []),
    ...STATUS_ORDER.map((s) => ({ key: s as Filter, label: STATUS_LABEL[s], count: counts[s] })),
  ];

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 md:py-8">
      {/* ── En-tête ── */}
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Tâches</h1>
          <p className="mt-1 text-sm text-muted">
            {counts.DONE} terminée{counts.DONE > 1 ? "s" : ""} sur {tasks.length}
          </p>
        </div>
        {mayCreate && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="hidden min-h-11 shrink-0 items-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-4 font-semibold text-background transition hover:opacity-90 sm:flex"
          >
            <PlusIcon />
            Nouvelle tâche
          </button>
        )}
      </div>

      {created && (
        <div
          role="status"
          className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-emerald/40 bg-emerald/10 px-4 py-3 text-sm"
        >
          <p>
            <Link href={`${base}/tasks/${created.id}`} className="font-semibold text-emerald hover:underline">
              {taskRef(created)}
            </Link>{" "}
            est créée. Cite <code className="rounded bg-black/30 px-1 font-mono">{taskRef(created)}</code> dans un commit ou une PR
            pour la faire avancer.
          </p>
          <button
            type="button"
            onClick={() => setCreated(null)}
            className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-muted hover:text-foreground"
            aria-label="Masquer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Filtres (téléphone) ── */}
      <div
        role="group"
        aria-label="Filtrer les tâches"
        className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:hidden"
      >
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm transition ${
              filter === f.key ? "border-cyan bg-cyan/10 text-foreground" : "border-border text-muted"
            }`}
          >
            {f.label}
            <span className="tabular-nums text-xs text-muted">{f.count}</span>
          </button>
        ))}
      </div>

      {tasks.length === 0 ? (
        <EmptyState mayCreate={mayCreate} onCreate={() => setCreating(true)} />
      ) : (
        <>
          {/* ── Téléphone : liste simple ── */}
          <div className="mt-4 pb-20 sm:pb-0 md:hidden">
            {visible.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted">
                Aucune tâche dans ce filtre.
              </p>
            ) : (
              <ul className="space-y-2">
                {visible.map((t) => (
                  <li key={t.id}>
                    <TaskCard task={t} href={`${base}/tasks/${t.id}`} team={team} milestones={milestones} showStatus />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* ── Tablette et plus : colonnes ── */}
          <div className="-mx-4 mt-6 hidden flex-1 gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 md:flex">
            {STATUS_ORDER.map((status) => {
              const list = tasks.filter((t) => t.status === status);
              return (
                <section
                  key={status}
                  aria-label={STATUS_LABEL[status]}
                  className={`flex w-72 shrink-0 flex-col rounded-xl border border-t-2 border-border bg-surface/60 lg:w-auto lg:min-w-0 lg:flex-1 ${STATUS_STYLE[status].column}`}
                >
                  <header className="flex items-center justify-between px-3 py-3">
                    <h2 className="text-sm font-semibold">{STATUS_LABEL[status]}</h2>
                    <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted">{list.length}</span>
                  </header>
                  {status === "DONE" && (
                    <p className="flex items-center gap-1.5 px-3 pb-2 text-[11px] text-muted">
                      <GitIcon className="h-3 w-3" />
                      Arrive à la fusion de la PR
                    </p>
                  )}
                  <ul className="flex flex-col gap-2 px-2 pb-3">
                    {list.map((t) => (
                      <li key={t.id}>
                        <TaskCard task={t} href={`${base}/tasks/${t.id}`} team={team} milestones={milestones} />
                      </li>
                    ))}
                    {list.length === 0 && (
                      <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted">Vide</li>
                    )}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}

      {/* ── Bouton flottant (téléphone) ── */}
      {mayCreate && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex h-14 items-center gap-2 rounded-full bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background shadow-lg shadow-black/40 sm:hidden"
        >
          <PlusIcon />
          Tâche
        </button>
      )}

      {creating && (
        <TaskCreateDialog
          project={project}
          uid={uid}
          team={team}
          milestones={milestones}
          onClose={() => setCreating(false)}
          onCreated={(t) => setCreated(t)}
        />
      )}
    </section>
  );
}

function TaskCard({
  task,
  href,
  team,
  milestones,
  showStatus = false,
}: {
  task: Task;
  href: string;
  team: TeamMember[];
  milestones: Milestone[];
  showStatus?: boolean;
}) {
  const done = task.status === "DONE";
  return (
    <Link
      href={href}
      className="group flex min-h-11 flex-col gap-2 rounded-lg border border-border bg-surface p-3 transition hover:border-muted focus-visible:outline-2 focus-visible:outline-cyan"
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`min-w-0 text-sm font-medium leading-snug ${done ? "text-muted line-through decoration-emerald/60" : ""}`}>
          {task.title}
        </span>
        <span className="shrink-0 font-mono text-xs text-muted">{taskRef(task)}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {showStatus && <StatusBadge status={task.status} />}
          <CampChip name={campName(milestones, task.milestoneId)} />
        </div>
        <AssigneeStack uids={task.assignedTo} team={team} />
      </div>
    </Link>
  );
}

function EmptyState({ mayCreate, onCreate }: { mayCreate: boolean; onCreate: () => void }) {
  return (
    <div className="mt-8 flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
      <p className="text-4xl" aria-hidden>
        🧗
      </p>
      <h2 className="text-lg font-semibold">Aucune tâche pour l&apos;instant</h2>
      <p className="max-w-sm text-sm text-muted">
        Chaque tâche reçoit un numéro, comme <code className="font-mono text-foreground">#task-1</code>. Citée dans un commit ou une
        PR, elle avance toute seule, et la montagne monte quand la PR est fusionnée.
      </p>
      {mayCreate && (
        <button
          type="button"
          onClick={onCreate}
          className="flex min-h-11 items-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90"
        >
          <PlusIcon />
          Créer la première tâche
        </button>
      )}
    </div>
  );
}
