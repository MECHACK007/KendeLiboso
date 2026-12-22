"use client";

/**
 * Création d'une tâche : titre, description, personne assignée, camp.
 * Feuille qui monte du bas sur téléphone, fenêtre centrée à partir de 640 px.
 * Le numéro #task-N est donné par le serveur au moment de l'enregistrement.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "@/components/profile/Avatar";
import type { Milestone, Project, Task } from "@/lib/types";
import {
  TASK_ASSIGNEES_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  createTask,
  taskErrorMessage,
  type TeamMember,
} from "@/services/tasks";
import { ErrorNote } from "./taskUi";

export function TaskCreateDialog({
  project,
  uid,
  team,
  milestones,
  onClose,
  onCreated,
}: {
  project: Project;
  uid: string;
  team: TeamMember[];
  milestones: Milestone[];
  onClose: () => void;
  onCreated: (task: Task) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const campId = useId();
  const headingId = useId();

  const isOwner = project.ownerId === uid;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // Le collaborateur crée en général sa propre tâche : assignée à lui par défaut.
  const [assignedTo, setAssignedTo] = useState<string[]>(isOwner ? [] : [uid]);
  const [milestoneId, setMilestoneId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const trimmed = title.trim();
  const titleTooLong = trimmed.length > TASK_TITLE_MAX;
  const descTooLong = description.trim().length > TASK_DESCRIPTION_MAX;
  // Le chef choisit n'importe qui ; le collaborateur seulement lui-même (firestore.rules).
  const choices = isOwner ? team : team.filter((m) => m.uid === uid);
  const camps = [...milestones].sort((a, b) => a.threshold - b.threshold);

  const toggle = (who: string) =>
    setAssignedTo((list) =>
      list.includes(who) ? list.filter((u) => u !== who) : list.length >= TASK_ASSIGNEES_MAX ? list : [...list, who],
    );

  async function submit() {
    if (busy) return;
    if (!trimmed) return setError("Donne un titre à la tâche.");
    if (titleTooLong) return setError(`Le titre fait plus de ${TASK_TITLE_MAX} caractères.`);
    if (descTooLong) return setError(`La description fait plus de ${TASK_DESCRIPTION_MAX} caractères.`);
    setBusy(true);
    setError(null);
    try {
      const task = await createTask(project.id, uid, {
        title: trimmed,
        description,
        assignedTo,
        milestoneId: milestoneId || null,
      });
      onCreated(task);
      dialog.current?.close();
    } catch (err) {
      console.error(err);
      setError(taskErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={onClose}
      // Un clic sur le voile (hors de la feuille) ferme, sauf pendant l'enregistrement.
      onClick={(e) => {
        if (e.target === dialog.current && !busy) dialog.current?.close();
      }}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      className="mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-border bg-surface text-foreground backdrop:bg-black/60 sm:m-auto sm:max-w-lg sm:rounded-2xl"
    >
      <form
        method="dialog"
        noValidate
        className="flex flex-col gap-6 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {/* Poignée de la feuille, sur téléphone */}
        <span className="mx-auto -mt-2 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden />

        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-cyan">Nouvelle tâche</p>
            <h2 id={headingId} className="mt-1 text-xl font-bold">
              Qu&apos;y a-t-il à faire ?
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            disabled={busy}
            className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-foreground disabled:opacity-50"
            aria-label="Fermer"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div>
          <label htmlFor={titleId} className="block text-sm text-muted">
            Titre <span className="text-cyan">*</span>
          </label>
          <input
            id={titleId}
            type="text"
            required
            autoFocus
            enterKeyHint="next"
            maxLength={TASK_TITLE_MAX + 20}
            placeholder="ex : Écran de connexion"
            aria-invalid={!!error && (!trimmed || titleTooLong)}
            value={title}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
          />
          <p className={`mt-1 text-right text-xs tabular-nums ${titleTooLong ? "text-red-300" : "text-muted"}`} aria-hidden>
            {trimmed.length}/{TASK_TITLE_MAX}
          </p>
        </div>

        <div>
          <label htmlFor={descId} className="block text-sm text-muted">
            Description <span className="text-xs">(facultatif)</span>
          </label>
          <textarea
            id={descId}
            rows={4}
            placeholder="Ce qui est attendu, les liens utiles…"
            value={description}
            disabled={busy}
            aria-invalid={descTooLong}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
          />
          {descTooLong && (
            <p className="mt-1 text-xs text-red-300">
              {description.trim().length}/{TASK_DESCRIPTION_MAX} caractères
            </p>
          )}
        </div>

        <fieldset>
          <legend className="text-sm text-muted">{isOwner ? "Assignée à" : "Qui s'en charge ?"}</legend>
          {choices.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Chargement de l&apos;équipe…</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {choices.map((m) => {
                const on = assignedTo.includes(m.uid);
                return (
                  <label
                    key={m.uid}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition has-focus-visible:ring-2 has-focus-visible:ring-cyan ${
                      on ? "border-cyan bg-cyan/10 text-foreground" : "border-border text-muted hover:border-muted"
                    } ${busy ? "pointer-events-none opacity-60" : ""}`}
                  >
                    <input type="checkbox" className="sr-only" checked={on} disabled={busy} onChange={() => toggle(m.uid)} />
                    <Avatar name={m.name} src={m.photoURL} size={32} />
                    <span className="max-w-40 truncate">{m.uid === uid ? `Moi (${m.name})` : m.name}</span>
                  </label>
                );
              })}
            </div>
          )}
          <p className="mt-2 text-xs text-muted">
            {isOwner
              ? `Personne, une ou plusieurs personnes (${TASK_ASSIGNEES_MAX} au plus).`
              : "Décoche pour laisser la tâche libre : quelqu'un d'autre pourra la prendre."}
          </p>
        </fieldset>

        <div>
          <label htmlFor={campId} className="block text-sm text-muted">
            Camp de base
          </label>
          <select
            id={campId}
            value={milestoneId}
            disabled={busy}
            onChange={(e) => setMilestoneId(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-cyan disabled:opacity-50"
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

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            disabled={busy}
            className="min-h-11 rounded-lg border border-border px-5 text-sm text-muted transition hover:border-muted hover:text-foreground disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Création…" : "Créer la tâche"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
