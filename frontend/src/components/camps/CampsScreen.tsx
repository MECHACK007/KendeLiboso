"use client";

/**
 * Écran Camps de base d'une montagne existante — décision du 22 déc. 2026.
 *
 * Un camp est franchi quand la progression du projet atteint son seuil
 * (25, 50, 75, 100 %), comme sur la Montagne 3D. Les tâches rattachées à un
 * camp le regroupent seulement.
 *
 * Tout le monde voit les camps, ceux qui sont franchis et leurs tâches.
 * Le chef, en plus :
 *   - renomme un camp et change sa description ;
 *   - change l'ordre des camps pas encore franchis (ils échangent leur seuil,
 *     leurs tâches les suivent). Un camp franchi reste à sa place.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { CheckIcon, ErrorNote, FlagIcon, Loading, ProjectNotFound, StatusBadge } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { formatShort } from "@/lib/clientHooks";
import type { Task } from "@/lib/types";
import {
  CAMP_DESCRIPTION_MAX,
  CAMP_NAME_MAX,
  type CampRow,
  campErrorMessage,
  campRows,
  canSwapCamps,
  createCamp,
  swapCamps,
  updateCamp,
} from "@/services/camps";
import { taskRef } from "@/services/tasks";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";
const iconButton =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted transition hover:border-muted hover:text-foreground disabled:opacity-30 disabled:hover:border-border disabled:hover:text-muted";
const field =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base outline-none transition focus:border-cyan";

export function CampsScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, milestones, tasks } = useTaskContext(projectId);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  // Montagne archivée : lecture seule pour tous, chef compris.
  const archived = project.status === "ARCHIVED";
  const isChef = project.ownerId === user.uid && !archived;
  const { rows, unassigned, progress } = campRows(project, milestones, tasks ?? []);
  const base = `/projects/${project.id}`;

  async function move(a: CampRow, b: CampRow) {
    setError(null);
    setMoving(true);
    try {
      await swapCamps(project!.id, a, b);
    } catch (err) {
      setError(campErrorMessage(err));
    } finally {
      setMoving(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Camps de base</h1>
        <p className="mt-1 text-sm text-muted">
          Un camp est franchi quand la montagne atteint son seuil.
          {archived
            ? " Montagne archivée : lecture seule."
            : isChef
              ? " Tu peux renommer les camps et changer l'ordre de ceux qui restent à atteindre."
              : " Seul le chef modifie les camps."}
        </p>
      </header>

      <ProgressSummary progress={progress} rows={rows} />

      <ErrorNote message={error} />

      <ol className="flex flex-col gap-3" aria-label="Camps, du premier au sommet">
        {rows.map((row, i) => (
          <CampCard
            key={row.milestone?.id ?? `seuil-${row.threshold}`}
            projectId={project.id}
            row={row}
            base={base}
            isChef={isChef}
            loadingTasks={tasks === undefined}
            canMoveUp={isChef && !moving && canSwapCamps(row, rows[i - 1])}
            canMoveDown={isChef && !moving && canSwapCamps(row, rows[i + 1])}
            onMoveUp={() => move(row, rows[i - 1])}
            onMoveDown={() => move(row, rows[i + 1])}
          />
        ))}
      </ol>

      {tasks && unassigned.length > 0 && (
        <section aria-labelledby="camps-unassigned" className="rounded-xl border border-border bg-surface">
          <h2 id="camps-unassigned" className="flex items-baseline justify-between px-4 pt-4 font-semibold">
            Sans camp
            <span className="text-sm font-normal text-muted">
              {unassigned.length} tâche{unassigned.length > 1 ? "s" : ""}
            </span>
          </h2>
          <p className="px-4 pt-1 text-sm text-muted">Elles comptent dans la progression comme les autres.</p>
          <TaskList tasks={unassigned} base={base} />
        </section>
      )}
      {tasks === null && <ErrorNote message="Impossible de lire les tâches de ce projet." />}
    </section>
  );
}

/* ─────────────────────────── Progression ─────────────────────────── */

function ProgressSummary({ progress, rows }: { progress: number; rows: CampRow[] }) {
  const next = rows.find((r) => !r.crossed);
  const crossedCount = rows.filter((r) => r.crossed).length;
  return (
    <section aria-labelledby="camps-progress" className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="camps-progress" className="font-semibold">
          Progression
        </h2>
        <span className="text-sm text-muted">
          {crossedCount} camp{crossedCount > 1 ? "s" : ""} franchi{crossedCount > 1 ? "s" : ""} sur {rows.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Progression de la montagne"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="relative mt-3 h-2.5 rounded-full bg-white/10"
      >
        <div className="h-full rounded-full bg-linear-to-r from-cyan to-emerald" style={{ width: `${progress}%` }} />
        {rows.map((r) => (
          <span
            key={r.threshold}
            aria-hidden
            className={`absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ${r.crossed ? "bg-emerald" : "bg-muted"}`}
            style={{ left: `${Math.min(r.threshold, 99.5)}%` }}
          />
        ))}
      </div>
      <p className="mt-2 text-sm">
        <span className="font-semibold tabular-nums">{progress} %</span>
        <span className="text-muted">
          {next ? ` · prochain camp : ${next.name} à ${next.threshold} %` : " · sommet atteint"}
        </span>
      </p>
    </section>
  );
}

/* ─────────────────────────── Un camp ─────────────────────────── */

interface CampCardProps {
  projectId: string;
  row: CampRow;
  base: string;
  isChef: boolean;
  loadingTasks: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

function CampCard({ projectId, row, base, isChef, loadingTasks, canMoveUp, canMoveDown, onMoveUp, onMoveDown }: CampCardProps) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const done = row.tasks.filter((t) => t.status === "DONE").length;
  const crossedOn = row.crossed && row.milestone?.completedAt ? formatShort(row.milestone.completedAt.toDate()) : null;
  const titleId = `camp-${row.threshold}`;

  return (
    <li
      aria-labelledby={titleId}
      className={`rounded-xl border bg-surface ${row.crossed ? "border-emerald/40" : "border-border"}`}
    >
      <div className="flex items-start gap-3 p-4">
        <span
          aria-hidden
          className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums ${
            row.crossed ? "border-emerald/50 bg-emerald/15 text-emerald" : "border-border text-muted"
          }`}
        >
          {row.crossed ? <CheckIcon className="h-5 w-5" /> : `${row.threshold}`}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="break-words font-semibold leading-snug">
            {row.name}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {row.threshold} % ·{" "}
            {row.crossed ? (
              <span className="text-emerald">{crossedOn ? `Franchi le ${crossedOn}` : "Franchi"}</span>
            ) : (
              "À atteindre"
            )}
            {!row.milestone && " · pas encore enregistré"}
          </p>
          {row.description && !editing && <p className="mt-2 whitespace-pre-line break-words text-sm text-muted">{row.description}</p>}
        </div>
        {isChef && !editing && (
          <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
            <button type="button" className={iconButton} onClick={onMoveUp} disabled={!canMoveUp} aria-label={`Monter ${row.name}`}>
              <ArrowIcon up />
            </button>
            <button type="button" className={iconButton} onClick={onMoveDown} disabled={!canMoveDown} aria-label={`Descendre ${row.name}`}>
              <ArrowIcon />
            </button>
          </div>
        )}
      </div>

      {editing && (
        <CampEditor projectId={projectId} row={row} onDone={() => setEditing(false)} />
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2">
        {row.milestone ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex min-h-11 flex-1 items-center gap-2 text-left text-sm text-muted hover:text-foreground"
          >
            <FlagIcon className="h-4 w-4 shrink-0" />
            {loadingTasks
              ? "Chargement des tâches…"
              : row.tasks.length === 0
                ? "Aucune tâche rattachée"
                : `${row.tasks.length} tâche${row.tasks.length > 1 ? "s" : ""} rattachée${row.tasks.length > 1 ? "s" : ""} · ${done} terminée${done > 1 ? "s" : ""}`}
            {row.tasks.length > 0 && <ChevronIcon open={open} />}
          </button>
        ) : (
          <span className="flex min-h-11 flex-1 items-center text-sm text-muted">Nom proposé par le thème</span>
        )}
        {isChef && !editing && (
          <button type="button" className={secondary} onClick={() => setEditing(true)}>
            {row.milestone ? "Modifier" : "Enregistrer"}
          </button>
        )}
      </div>

      {open && row.tasks.length > 0 && <TaskList tasks={row.tasks} base={base} />}
    </li>
  );
}

function CampEditor({ projectId, row, onDone }: { projectId: string; row: CampRow; onDone: () => void }) {
  const [name, setName] = useState(row.name);
  const [description, setDescription] = useState(row.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (row.milestone) await updateCamp(projectId, row.milestone.id, { name, description });
      else await createCamp(projectId, row.threshold, { name, description });
      onDone();
    } catch (err) {
      setError(campErrorMessage(err));
      setBusy(false);
    }
  }

  const nameId = `camp-name-${row.threshold}`;
  const descId = `camp-desc-${row.threshold}`;
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t border-border p-4">
      <div>
        <label htmlFor={nameId} className="text-sm font-medium">
          Nom du camp
        </label>
        <input
          id={nameId}
          className={`${field} mt-1`}
          value={name}
          maxLength={CAMP_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          required
          autoFocus
        />
      </div>
      <div>
        <label htmlFor={descId} className="flex items-baseline justify-between text-sm font-medium">
          Description
          <span className="text-xs font-normal text-muted">
            {description.length}/{CAMP_DESCRIPTION_MAX}
          </span>
        </label>
        <textarea
          id={descId}
          className={`${field} mt-1 min-h-24 py-2`}
          value={description}
          maxLength={CAMP_DESCRIPTION_MAX}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ce qui doit être prêt quand on arrive à ce camp (facultatif)"
        />
      </div>
      <ErrorNote message={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className={secondary} onClick={onDone} disabled={busy}>
          Annuler
        </button>
        <button type="submit" className={primary} disabled={busy || !name.trim()}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}

/* ─────────────────────────── Tâches d'un camp ─────────────────────────── */

function TaskList({ tasks, base }: { tasks: Task[]; base: string }) {
  return (
    <ul className="mt-1 divide-y divide-border border-t border-border">
      {tasks.map((t) => (
        <li key={t.id}>
          <Link href={`${base}/tasks/${t.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-white/5">
            <span className="shrink-0 font-mono text-xs text-muted">{taskRef(t)}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
            <StatusBadge status={t.status} className="shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ─────────────────────────── Icônes ─────────────────────────── */

function ArrowIcon({ up = false }: { up?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2}>
      <path strokeLinecap="round" strokeLinejoin="round" d={up ? "M12 19V5m-6 6 6-6 6 6" : "M12 5v14m-6-6 6 6 6-6"} />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`ml-auto h-4 w-4 transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  );
}
