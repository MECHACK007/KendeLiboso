"use client";

/**
 * Détail d'une tâche — CDCF §4.6, étape 10.
 * Numéro #task-N à copier, statut (« Terminée » en lecture seule : il vient
 * de la fusion de la PR sur GitHub), assignés, camp, description, commits liés.
 * Chaque bouton n'apparaît que si firestore.rules accepte l'action.
 */
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import type { Commit, Task, TaskStatus } from "@/lib/types";
import {
  MANUAL_STATUSES,
  STATUS_LABEL,
  TASK_ASSIGNEES_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  claimTask,
  deleteTask,
  taskErrorMessage,
  taskRef,
  taskRights,
  updateTaskAssignees,
  updateTaskContent,
  updateTaskStatus,
  watchTask,
  watchTaskCommits,
} from "@/services/tasks";
import { CampChip, CheckIcon, ErrorNote, GitIcon, Loading, ProjectNotFound, STATUS_STYLE, StatusBadge, campName } from "./taskUi";
import { useTaskContext } from "./useTaskContext";

export function TaskDetail() {
  const { projectId, taskId } = useParams<{ projectId: string; taskId: string }>();
  const { user } = useAuth();
  const router = useRouter();
  const { project, milestones, team } = useTaskContext(projectId, { withTasks: false });
  const key = `${projectId}/${taskId}`;
  const [taskState, setTaskState] = useState<{ key: string; task: Task | null } | null>(null);
  const [commitState, setCommitState] = useState<{ key: string; list: (Commit & { id: string })[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingAssignees, setEditingAssignees] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => watchTask(projectId, taskId, (task) => setTaskState({ key, task })), [projectId, taskId, key]);
  useEffect(() => watchTaskCommits(projectId, taskId, (list) => setCommitState({ key, list })), [projectId, taskId, key]);

  const task = taskState?.key === key ? taskState.task : undefined;
  const commits = commitState?.key === key ? commitState.list : [];
  const base = `/projects/${projectId}`;

  if (project === undefined || task === undefined) return <Loading label="Chargement de la tâche…" />;
  if (!project || !user) return <ProjectNotFound />;
  if (!task) return <TaskNotFound href={`${base}/tasks`} />;

  const uid = user.uid;
  const rights = taskRights(project, task, uid);
  const people = task.assignedTo.map((u) => team.find((m) => m.uid === u) ?? { uid: u, name: "…", photoURL: null });
  const creator = team.find((m) => m.uid === task.createdBy);
  const camp = campName(milestones, task.milestoneId);
  const ref = taskRef(task);

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      console.error(err);
      setError(taskErrorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function copyRef() {
    try {
      await navigator.clipboard.writeText(ref);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Presse-papiers indisponible (http, navigateur ancien) : le numéro reste lisible à l'écran.
    }
  }

  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 md:py-10">
      <Link href={`${base}/tasks`} className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-sm text-muted hover:text-foreground">
        <span aria-hidden>←</span> Toutes les tâches
      </Link>

      {/* ── En-tête ── */}
      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyRef}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 font-mono text-sm text-cyan transition hover:border-cyan"
            aria-label={`Copier ${ref}`}
          >
            {ref}
            <span className="font-sans text-xs text-muted" aria-live="polite">
              {copied ? "Copié" : "Copier"}
            </span>
          </button>
          <StatusBadge status={task.status} />
        </div>

        {editing ? (
          <ContentForm
            task={task}
            milestones={milestones}
            busy={busy === "content"}
            onCancel={() => setEditing(false)}
            onSave={async (input) => {
              if (await run("content", () => updateTaskContent(projectId, taskId, input))) setEditing(false);
            }}
          />
        ) : (
          <>
            <h1 className={`mt-4 text-2xl font-bold leading-tight sm:text-3xl ${task.status === "DONE" ? "text-muted" : ""}`}>{task.title}</h1>
            {rights.editContent && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="-ml-2 mt-1 min-h-11 px-2 text-sm text-cyan hover:underline"
              >
                Modifier le titre, la description ou le camp
              </button>
            )}
          </>
        )}
      </header>

      <div className="mt-4">
        <ErrorNote message={error} />
      </div>

      {/* ── Statut ── */}
      <section aria-labelledby="statut" className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <h2 id="statut" className="text-sm text-muted">
          Statut
        </h2>
        {task.status === "DONE" ? (
          <p className="mt-3 flex items-start gap-2 text-sm">
            <span className="mt-0.5 text-emerald">
              <CheckIcon />
            </span>
            <span>
              Terminée : la PR qui cite <span className="font-mono">{ref}</span> a été fusionnée.
              {task.lastGithubSync?.url && (
                <>
                  {" "}
                  <a href={task.lastGithubSync.url} target="_blank" rel="noreferrer" className="text-cyan hover:underline">
                    Voir sur GitHub
                  </a>
                </>
              )}
            </span>
          </p>
        ) : (
          <>
            <div role="radiogroup" aria-label="Statut de la tâche" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MANUAL_STATUSES.map((s) => (
                <StatusOption
                  key={s}
                  status={s}
                  active={task.status === s}
                  disabled={!rights.changeStatus || !!busy}
                  onChoose={() => run("status", () => updateTaskStatus(projectId, taskId, s))}
                />
              ))}
              {/* Terminée : visible mais jamais cliquable */}
              <div
                role="radio"
                aria-checked={false}
                aria-disabled
                className="flex min-h-11 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-dashed border-border px-2 text-sm text-muted"
              >
                <LockIcon />
                Terminée
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">
              {rights.changeStatus
                ? "« Terminée » arrive tout seul quand la PR qui cite ce numéro est fusionnée."
                : "Seuls le chef et les personnes assignées changent le statut. « Terminée » vient de GitHub."}
            </p>
          </>
        )}
      </section>

      {/* ── Comment la faire avancer ── */}
      {task.status !== "DONE" && (
        <section className="mt-4 rounded-2xl border border-border p-4 text-sm sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <GitIcon /> La faire avancer avec GitHub
          </h2>
          <ol className="mt-3 space-y-1.5 text-muted">
            <li>
              Un commit qui cite <span className="font-mono text-foreground">{ref}</span> la passe en <b className="font-medium text-foreground">En cours</b>.
            </li>
            <li>
              Une PR ouverte qui le cite la passe en <b className="font-medium text-foreground">En revue</b>.
            </li>
            <li>
              La PR fusionnée la passe en <b className="font-medium text-foreground">Terminée</b>, et la montagne monte.
            </li>
          </ol>
          <code className="mt-3 block overflow-x-auto whitespace-nowrap rounded-lg bg-background px-3 py-2 font-mono text-xs">
            git commit -m &quot;{task.title.length > 30 ? `${task.title.slice(0, 30)}…` : task.title} {ref}&quot;
          </code>
        </section>
      )}

      {/* ── Détails ── */}
      <dl className="mt-6 divide-y divide-border rounded-2xl border border-border">
        <div className="p-4 sm:p-5">
          <dt className="text-sm text-muted">Assignée à</dt>
          <dd className="mt-2">
            {editingAssignees ? (
              <AssigneesForm
                team={team}
                initial={task.assignedTo}
                busy={busy === "assign"}
                onCancel={() => setEditingAssignees(false)}
                onSave={async (list) => {
                  if (await run("assign", () => updateTaskAssignees(projectId, taskId, list))) setEditingAssignees(false);
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {people.length === 0 && <span className="text-sm text-muted">Personne pour l&apos;instant</span>}
                {people.map((p) => (
                  <span key={p.uid} className="flex items-center gap-2 rounded-full border border-border py-1 pl-1 pr-3 text-sm">
                    <Avatar name={p.name} src={p.photoURL} size={28} />
                    <span className="max-w-40 truncate">{p.uid === uid ? `${p.name} (moi)` : p.name}</span>
                  </span>
                ))}
                {rights.assign && (
                  <button type="button" onClick={() => setEditingAssignees(true)} className="min-h-11 px-2 text-sm text-cyan hover:underline">
                    Changer
                  </button>
                )}
                {rights.claim && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => run("claim", () => claimTask(projectId, taskId, uid))}
                    className="min-h-11 rounded-lg border border-cyan px-4 text-sm text-cyan transition hover:bg-cyan/10 disabled:opacity-50"
                  >
                    {busy === "claim" ? "…" : "Je la prends"}
                  </button>
                )}
              </div>
            )}
          </dd>
        </div>

        <div className="p-4 sm:p-5">
          <dt className="text-sm text-muted">Camp de base</dt>
          <dd className="mt-2 text-sm">{camp ? <CampChip name={camp} /> : <span className="text-muted">Aucun camp</span>}</dd>
        </div>

        <div className="p-4 sm:p-5">
          <dt className="text-sm text-muted">Description</dt>
          <dd className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
            {task.description || <span className="text-muted">Pas de description.</span>}
          </dd>
        </div>

        <div className="p-4 text-xs text-muted sm:p-5">
          Créée{creator ? ` par ${creator.name}` : ""}
          {task.createdAt ? ` le ${formatDate(task.createdAt.toDate())}` : ""}
          {task.updatedAt && task.createdAt && task.updatedAt.toMillis() - task.createdAt.toMillis() > 60_000
            ? ` · modifiée le ${formatDate(task.updatedAt.toDate())}`
            : ""}
        </div>
      </dl>

      {/* ── Commits liés ── */}
      <section aria-labelledby="commits" className="mt-6">
        <h2 id="commits" className="text-sm text-muted">
          Commits qui citent {ref}
        </h2>
        {commits.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted">
            Aucun commit pour l&apos;instant.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
            {commits.map((c) => (
              <li key={c.id}>
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center gap-3 px-4 py-3 text-sm transition hover:bg-surface"
                >
                  <span className="shrink-0 font-mono text-xs text-cyan">{c.sha}</span>
                  <span className="min-w-0 flex-1 truncate">{c.message.split("\n")[0]}</span>
                  <span className="hidden shrink-0 text-xs text-muted sm:inline">{c.author}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Suppression (chef) ── */}
      {rights.delete && (
        <div className="mt-10 border-t border-border pt-6">
          {confirmDelete ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <p className="text-sm">Supprimer {ref} ? Son numéro ne sera pas réutilisé.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={async () => {
                    if (await run("delete", () => deleteTask(projectId, taskId))) router.replace(`${base}/tasks`);
                  }}
                  className="min-h-11 flex-1 rounded-lg bg-red-500/90 px-4 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none"
                >
                  {busy === "delete" ? "Suppression…" : "Supprimer"}
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-11 flex-1 rounded-lg border border-border px-4 text-sm text-muted sm:flex-none"
                >
                  Garder
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="-ml-2 min-h-11 px-2 text-sm text-red-300 hover:underline">
              Supprimer la tâche
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/* ─────────────────────────── Sous-éléments ─────────────────────────── */

function StatusOption({
  status,
  active,
  disabled,
  onChoose,
}: {
  status: TaskStatus;
  active: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled && !active}
      onClick={() => !active && !disabled && onChoose()}
      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 text-sm transition disabled:cursor-not-allowed ${
        active ? STATUS_STYLE[status].chip : "border-border text-muted hover:border-muted hover:text-foreground disabled:opacity-50"
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${STATUS_STYLE[status].dot}`} aria-hidden />
      {STATUS_LABEL[status]}
    </button>
  );
}

function ContentForm({
  task,
  milestones,
  busy,
  onCancel,
  onSave,
}: {
  task: Task;
  milestones: { id: string; name: string; threshold: number }[];
  busy: boolean;
  onCancel: () => void;
  onSave: (input: { title: string; description: string; milestoneId: string | null }) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [milestoneId, setMilestoneId] = useState(task.milestoneId ?? "");
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const descId = useId();
  const campId = useId();
  const camps = [...milestones].sort((a, b) => a.threshold - b.threshold);

  return (
    <form
      noValidate
      className="mt-4 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const t = title.trim();
        if (!t) return setError("Le titre ne peut pas être vide.");
        if (t.length > TASK_TITLE_MAX) return setError(`Le titre fait plus de ${TASK_TITLE_MAX} caractères.`);
        if (description.trim().length > TASK_DESCRIPTION_MAX)
          return setError(`La description fait plus de ${TASK_DESCRIPTION_MAX} caractères.`);
        setError(null);
        onSave({ title: t, description, milestoneId: milestoneId || null });
      }}
    >
      <div>
        <label htmlFor={titleId} className="block text-sm text-muted">
          Titre
        </label>
        <input
          id={titleId}
          value={title}
          disabled={busy}
          onChange={(e) => setTitle(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
        />
      </div>
      <div>
        <label htmlFor={descId} className="block text-sm text-muted">
          Description
        </label>
        <textarea
          id={descId}
          rows={5}
          value={description}
          disabled={busy}
          onChange={(e) => setDescription(e.target.value)}
          className="mt-1 w-full resize-y rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
        />
      </div>
      <div>
        <label htmlFor={campId} className="block text-sm text-muted">
          Camp de base
        </label>
        <select
          id={campId}
          value={milestoneId}
          disabled={busy}
          onChange={(e) => setMilestoneId(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
        >
          <option value="">Aucun camp</option>
          {camps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.threshold} %
            </option>
          ))}
        </select>
      </div>
      <ErrorNote message={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={busy} className="min-h-11 rounded-lg border border-border px-4 text-sm text-muted">
          Annuler
        </button>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background disabled:opacity-50"
        >
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}

function AssigneesForm({
  team,
  initial,
  busy,
  onCancel,
  onSave,
}: {
  team: { uid: string; name: string; photoURL: string | null }[];
  initial: string[];
  busy: boolean;
  onCancel: () => void;
  onSave: (list: string[]) => void;
}) {
  const [list, setList] = useState(initial);
  const toggle = (u: string) =>
    setList((l) => (l.includes(u) ? l.filter((x) => x !== u) : l.length >= TASK_ASSIGNEES_MAX ? l : [...l, u]));

  return (
    <fieldset disabled={busy}>
      <legend className="sr-only">Personnes assignées</legend>
      <div className="flex flex-wrap gap-2">
        {team.map((m) => {
          const on = list.includes(m.uid);
          return (
            <label
              key={m.uid}
              className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition has-focus-visible:ring-2 has-focus-visible:ring-cyan ${
                on ? "border-cyan bg-cyan/10" : "border-border text-muted"
              }`}
            >
              <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(m.uid)} />
              <Avatar name={m.name} src={m.photoURL} size={28} />
              <span className="max-w-40 truncate">{m.name}</span>
            </label>
          );
        })}
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onSave(list)}
          className="min-h-11 rounded-lg bg-linear-to-r from-cyan to-emerald px-4 text-sm font-semibold text-background disabled:opacity-50"
        >
          {busy ? "…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-lg border border-border px-4 text-sm text-muted">
          Annuler
        </button>
      </div>
    </fieldset>
  );
}

function TaskNotFound({ href }: { href: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <h1 className="text-2xl font-bold">Tâche introuvable</h1>
      <p className="max-w-md text-muted">Elle a peut-être été supprimée.</p>
      <Link href={href} className="flex min-h-11 items-center rounded-lg border border-border px-5 text-sm">
        Voir toutes les tâches
      </Link>
    </div>
  );
}

function LockIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function formatDate(d: Date) {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(d);
}
