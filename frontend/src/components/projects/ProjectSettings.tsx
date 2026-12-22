"use client";

/**
 * Réglages du projet — 8e écran de la version stable (22 déc. 2026).
 *
 * Chef : nom, objectif, date cible, thème ; archiver ou restaurer la montagne.
 * Collaborateur : lecture seule. Le dépôt et la branche suivie se gèrent sur
 * l'écran GitHub. Une montagne archivée est en lecture seule pour tous
 * (tâches, camps, invitations, fusions GitHub ignorées) jusqu'à sa restauration.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { THEMES, THEME_ORDER } from "@/components/ascension/themes";
import { ThemeIcon } from "@/components/ascension/ThemeIcon";
import { ErrorNote, GitIcon, Loading, ProjectNotFound } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { formatShort, toInputDate, useToday } from "@/lib/clientHooks";
import type { AscensionTheme, Milestone, Project } from "@/lib/types";
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_NAME_MIN,
  archiveProject,
  campsToRename,
  isArchived,
  restoreProject,
  saveProjectSettings,
  settingsErrorMessage,
  targetFromInput,
} from "@/services/projectSettings";
import { isSummitReached } from "@/services/summit";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";
const danger =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-red-500/50 px-4 text-sm text-red-300 transition hover:bg-red-500/10 disabled:opacity-50";
const field =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base outline-none transition focus:border-cyan disabled:opacity-60";

export function ProjectSettingsScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, milestones } = useTaskContext(projectId, { withTasks: false });

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  const isChef = project.ownerId === user.uid;
  const archived = isArchived(project);

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Réglages du projet</h1>
        <p className="mt-1 text-sm text-muted">
          {isChef ? "Nom, objectif, date cible et décor de la montagne." : "Seul le chef modifie les réglages."}
        </p>
      </header>

      {archived && <ArchivedBanner project={project} isChef={isChef} />}

      <SettingsForm
        project={project}
        milestones={milestones}
        editable={isChef && !archived}
      />

      <GithubSummary project={project} isChef={isChef} />

      {isChef && !archived && <ArchiveSection project={project} />}
    </section>
  );
}

/* ─────────────────────────── Formulaire ─────────────────────────── */

function SettingsForm({ project, milestones, editable }: { project: Project; milestones: Milestone[]; editable: boolean }) {
  const today = useToday();
  const initialDate = project.targetDate ? toInputDate(project.targetDate.toDate()) : "";
  const [name, setName] = useState(project.name ?? "");
  const [description, setDescription] = useState(project.description ?? "");
  const [targetDate, setTargetDate] = useState(initialDate);
  const [theme, setTheme] = useState<AscensionTheme>(project.ascensionTheme ?? "mountain");
  const [renameCamps, setRenameCamps] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const trimmed = name.trim().replace(/\s+/g, " ");
  const dirty =
    trimmed !== (project.name ?? "") ||
    description.trim() !== (project.description ?? "") ||
    targetDate !== initialDate ||
    theme !== (project.ascensionTheme ?? "mountain");
  const toRename = campsToRename(milestones, project.ascensionTheme ?? "mountain", theme);
  const target = targetFromInput(targetDate);
  const start = today ? new Date(`${today}T00:00:00`) : null;
  const days = target && start ? Math.round((target.getTime() - start.getTime()) / 86_400_000) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!editable) return;
    if (trimmed.length < PROJECT_NAME_MIN) return setError(`Le nom fait au moins ${PROJECT_NAME_MIN} caractères.`);
    // Une date passée déjà enregistrée reste acceptée ; une nouvelle date doit être à venir.
    if (targetDate !== initialDate && days !== null && days <= 0) return setError("La nouvelle date cible doit être dans le futur.");
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      await saveProjectSettings(
        project,
        { name: trimmed, description, targetDate, ascensionTheme: theme },
        { renameCamps: renameCamps ? toRename : [] },
      );
      setSaved(true);
    } catch (err) {
      setError(settingsErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const ids = { name: `ps-name-${project.id}`, desc: `ps-desc-${project.id}`, date: `ps-date-${project.id}` };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-4 sm:p-5" noValidate>
      <div>
        <label htmlFor={ids.name} className="flex items-baseline justify-between text-sm font-medium">
          Nom de la montagne
          <span className="text-xs font-normal tabular-nums text-muted">
            {trimmed.length}/{PROJECT_NAME_MAX}
          </span>
        </label>
        <input
          id={ids.name}
          className={`${field} mt-1`}
          value={name}
          maxLength={PROJECT_NAME_MAX}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
          disabled={!editable}
          required
        />
      </div>

      <div>
        <label htmlFor={ids.desc} className="flex items-baseline justify-between text-sm font-medium">
          Objectif
          <span className="text-xs font-normal tabular-nums text-muted">
            {description.length}/{PROJECT_DESCRIPTION_MAX}
          </span>
        </label>
        <textarea
          id={ids.desc}
          className={`${field} mt-1 min-h-24 resize-none py-2`}
          value={description}
          maxLength={PROJECT_DESCRIPTION_MAX}
          onChange={(e) => {
            setDescription(e.target.value);
            setSaved(false);
          }}
          placeholder={editable ? "Ce que l'équipe aura accompli au sommet (facultatif)" : "Pas d'objectif écrit"}
          disabled={!editable}
        />
      </div>

      <div>
        <label htmlFor={ids.date} className="text-sm font-medium">
          Date cible
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id={ids.date}
            type="date"
            className={`${field} scheme-dark`}
            value={targetDate}
            onChange={(e) => {
              setTargetDate(e.target.value);
              setSaved(false);
            }}
            disabled={!editable}
          />
          {editable && targetDate && (
            <button type="button" className={`${secondary} shrink-0`} onClick={() => setTargetDate("")}>
              Retirer
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-muted">
          {!targetDate
            ? "Aucune date cible."
            : days === null
              ? ""
              : days > 0
                ? `Sommet visé le ${formatShort(target!)} · dans ${days} jour${days > 1 ? "s" : ""}`
                : `Date passée (${formatShort(target!)})`}
        </p>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">Décor</legend>
        <div role="radiogroup" aria-label="Thème visuel" className="mt-2 grid grid-cols-3 gap-2 sm:gap-3">
          {THEME_ORDER.map((t) => {
            const selected = t === theme;
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!editable}
                onClick={() => {
                  setTheme(t);
                  setSaved(false);
                }}
                className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border px-1 py-3 text-sm transition disabled:cursor-default ${
                  selected ? "bg-background text-foreground" : "border-border text-muted enabled:hover:border-muted"
                } ${!editable && !selected ? "opacity-50" : ""}`}
                style={selected ? { borderColor: THEMES[t].accent } : undefined}
              >
                <ThemeIcon theme={t} color={selected ? THEMES[t].accent : "currentColor"} size={30} />
                {THEMES[t].label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-sm text-muted">{THEMES[theme].tagline}</p>
        {editable && toRename.length > 0 && (
          <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0 accent-cyan"
              checked={renameCamps}
              onChange={(e) => setRenameCamps(e.target.checked)}
            />
            <span>
              Renommer {toRename.length > 1 ? `les ${toRename.length} camps` : "le camp"} qui {toRename.length > 1 ? "portent" : "porte"} encore les
              noms de l&apos;ancien décor
              <span className="block text-xs text-muted">{toRename.map((c) => c.name).join(" · ")}</span>
            </span>
          </label>
        )}
      </fieldset>

      <ErrorNote message={error} />
      {saved && !dirty && (
        <p role="status" className="text-sm text-emerald">
          Réglages enregistrés.
        </p>
      )}

      {editable && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="submit" className={primary} disabled={busy || !dirty}>
            {busy ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      )}
    </form>
  );
}

/* ─────────────────────────── GitHub ─────────────────────────── */

function GithubSummary({ project, isChef }: { project: Project; isChef: boolean }) {
  const repo = project.githubRepo;
  const branch = repo?.trackedBranch ?? repo?.defaultBranch ?? "develop";
  return (
    <section aria-labelledby="ps-github" className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <h2 id="ps-github" className="flex items-center gap-2 font-semibold">
        <GitIcon className="h-4 w-4" /> Dépôt GitHub
      </h2>
      <p className="mt-1 break-words text-sm text-muted">
        {repo ? (
          <>
            <span className="font-mono text-foreground">{repo.fullName ?? `${repo.owner}/${repo.name}`}</span> · branche suivie{" "}
            <span className="font-mono text-foreground">{branch}</span>
          </>
        ) : (
          "Aucun dépôt lié pour l'instant."
        )}
      </p>
      <Link href={`/projects/${project.id}/github`} className={`${secondary} mt-3 w-full sm:w-auto`}>
        {isChef ? (repo ? "Changer de dépôt ou de branche" : "Lier un dépôt") : "Voir l'écran GitHub"}
      </Link>
    </section>
  );
}

/* ─────────────────────────── Archivage ─────────────────────────── */

function ArchiveSection({ project }: { project: Project }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function archive() {
    setError(null);
    setBusy(true);
    try {
      await archiveProject(project.id);
    } catch (err) {
      setError(settingsErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="ps-archive" className="rounded-xl border border-red-500/25 bg-surface p-4 sm:p-5">
      <h2 id="ps-archive" className="font-semibold">
        Archiver la montagne
      </h2>
      <p className="mt-1 text-sm text-muted">
        Elle passe en lecture seule pour toute l&apos;équipe : plus de tâches, de camps ni d&apos;invitations, et les fusions GitHub ne la font plus
        monter. Tu pourras la restaurer ici.
      </p>
      <ErrorNote message={error} />
      {confirming ? (
        <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={secondary} onClick={() => setConfirming(false)} disabled={busy}>
            Annuler
          </button>
          <button type="button" className={danger} onClick={archive} disabled={busy}>
            {busy ? "Archivage…" : "Oui, archiver"}
          </button>
        </div>
      ) : (
        <button type="button" className={`${danger} mt-3 w-full sm:w-auto`} onClick={() => setConfirming(true)}>
          Archiver…
        </button>
      )}
    </section>
  );
}

function ArchivedBanner({ project, isChef }: { project: Project; isChef: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summit = isSummitReached(project);

  async function restore() {
    setError(null);
    setBusy(true);
    try {
      await restoreProject(project);
    } catch (err) {
      setError(settingsErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div role="status" className="rounded-xl border border-border bg-white/5 p-4">
      <p className="font-semibold">Montagne archivée</p>
      <p className="mt-1 text-sm text-muted">
        Lecture seule pour toute l&apos;équipe.
        {isChef ? ` En la restaurant, elle repasse ${summit ? "« sommet atteint »" : "en cours"}.` : " Seul le chef peut la restaurer."}
      </p>
      <ErrorNote message={error} />
      {isChef && (
        <button type="button" className={`${secondary} mt-3 w-full sm:w-auto`} onClick={restore} disabled={busy}>
          {busy ? "Restauration…" : "Restaurer la montagne"}
        </button>
      )}
    </div>
  );
}
