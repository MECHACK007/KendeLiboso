"use client";

/**
 * Écran GitHub d'un projet — CDCF §1.4, décisions du 22 décembre 2026.
 *
 * Le chef :
 *   1. connecte son compte GitHub (ou le reconnecte si l'accès a expiré) ;
 *   2. choisit un dépôt dont il est administrateur ;
 *   3. choisit la branche suivie (develop par défaut) ;
 *   4. lie : le serveur crée le webhook et enregistre dépôt et branche.
 * Puis il voit le dépôt lié, peut changer de branche ou de dépôt, et un
 * rappel l'invite à protéger la branche suivie sur GitHub.
 *
 * Collaborateurs et observateurs voient le dépôt lié et la règle.
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import { useParams } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { ErrorNote, GitIcon, Loading, ProjectNotFound } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import type { Project } from "@/lib/types";
import { reconnectGithub } from "@/services/auth";
import {
  type GithubBranch,
  type GithubRepoSummary,
  createGithubWebhook,
  listGithubBranches,
  listGithubRepos,
  updateGithubBranch,
} from "@/services/functions";
import {
  DEFAULT_TRACKED_BRANCH,
  branchProtectionUrl,
  githubErrorMessage,
  isSoloProject,
  needsGithubReconnect,
  repoFullName,
  sortBranches,
  suggestedBranch,
  trackedBranchOf,
  watchGithubLogin,
} from "@/services/github";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";

export function GithubScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project } = useTaskContext(projectId, { withTasks: false });
  const [changingRepo, setChangingRepo] = useState(false);

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  const isChef = project.ownerId === user.uid;
  const linked = !!project.githubRepo;
  const showLinkFlow = isChef && (!linked || changingRepo);

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">GitHub</h1>
        <p className="mt-1 text-sm text-muted">
          Le dépôt lié fait avancer les tâches, et la fusion dans la branche suivie fait monter la montagne.
        </p>
      </header>

      {showLinkFlow ? (
        <LinkFlow
          project={project}
          uid={user.uid}
          onCancel={linked ? () => setChangingRepo(false) : undefined}
          onLinked={() => setChangingRepo(false)}
        />
      ) : linked ? (
        <>
          <LinkedRepo project={project} isChef={isChef} onChangeRepo={() => setChangingRepo(true)} />
          {isChef && <ProtectionReminder project={project} />}
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted">
          Le chef n&apos;a pas encore lié de dépôt GitHub à cette montagne.
        </div>
      )}

      <RuleCard project={project} />
    </section>
  );
}

/* ─────────────────────────── Liaison (chef) ─────────────────────────── */

function LinkFlow({
  project,
  uid,
  onCancel,
  onLinked,
}: {
  project: Project;
  uid: string;
  onCancel?: () => void;
  onLinked: () => void;
}) {
  // undefined = lecture du profil, null = aucun compte GitHub lié.
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [repos, setRepos] = useState<GithubRepoSummary[] | null>(null);
  const [search, setSearch] = useState("");
  const [repo, setRepo] = useState<GithubRepoSummary | null>(null);
  const [branches, setBranches] = useState<GithubBranch[] | null>(null);
  const [branch, setBranch] = useState<string>(DEFAULT_TRACKED_BRANCH);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => watchGithubLogin(uid, setLogin), [uid]);

  // Liste des dépôts dès que le compte GitHub est connu.
  const [reposKey, setReposKey] = useState(0);
  useEffect(() => {
    if (!login) return;
    let alive = true;
    listGithubRepos({ projectId: project.id })
      .then(({ data }) => {
        if (!alive) return;
        setRepos(data.repos);
        setNeedsReconnect(false);
      })
      .catch((err) => {
        if (!alive) return;
        if (needsGithubReconnect(err)) setNeedsReconnect(true);
        else setError(githubErrorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, [login, project.id, reposKey]);

  async function connect() {
    setBusy(true);
    setError(null);
    setRepos(null);
    try {
      const { tokenStored } = await reconnectGithub();
      if (!tokenStored) {
        setError("GitHub est connecté, mais le serveur n'a pas pu enregistrer l'accès. Réessaie dans un instant.");
      } else {
        setNeedsReconnect(false);
        setReposKey((k) => k + 1);
      }
    } catch (err) {
      setError(githubErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function chooseRepo(r: GithubRepoSummary) {
    setRepo(r);
    setBranches(null);
    setError(null);
    try {
      const { data } = await listGithubBranches({ projectId: project.id, owner: r.owner, repo: r.name });
      setBranches(sortBranches(data.branches, data.defaultBranch));
      setBranch(suggestedBranch(data.branches, data.defaultBranch));
    } catch (err) {
      if (needsGithubReconnect(err)) setNeedsReconnect(true);
      setError(githubErrorMessage(err));
      setRepo(null);
    }
  }

  async function link() {
    if (!repo || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createGithubWebhook({ projectId: project.id, owner: repo.owner, repo: repo.name, branch });
      onLinked();
    } catch (err) {
      if (needsGithubReconnect(err)) setNeedsReconnect(true);
      setError(githubErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (repos ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q));
  }, [repos, search]);

  return (
    <div className="flex flex-col gap-4">
      {/* ── 1. Compte GitHub ── */}
      <Step n={1} title="Ton compte GitHub">
        {login === undefined ? (
          <p className="text-sm text-muted">Lecture du profil…</p>
        ) : login && !needsReconnect ? (
          <p className="flex items-center gap-2 text-sm">
            <span className="text-emerald" aria-hidden>
              ✓
            </span>
            Connecté en tant que <span className="font-mono">@{login}</span>
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted">
              {needsReconnect
                ? "Ton accès GitHub a expiré ou n'est pas enregistré. Reconnecte-le pour voir tes dépôts."
                : "Connecte GitHub pour choisir le dépôt de cette montagne."}
            </p>
            <button type="button" onClick={connect} disabled={busy} className={primary}>
              <GitIcon />
              {busy ? "Connexion…" : needsReconnect ? "Reconnecter GitHub" : "Connecter GitHub"}
            </button>
          </div>
        )}
      </Step>

      {/* ── 2. Dépôt ── */}
      {login && !needsReconnect && (
        <Step n={2} title="Le dépôt">
          {!repos && !error ? (
            <p className="text-sm text-muted" role="status">
              Lecture de tes dépôts…
            </p>
          ) : repo ? (
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate font-mono text-sm">{repo.fullName}</span>
              <button type="button" onClick={() => setRepo(null)} className={`${secondary} shrink-0`}>
                Changer
              </button>
            </div>
          ) : repos && repos.length === 0 ? (
            <p className="text-sm text-muted">
              Aucun dépôt dont tu es administrateur. Il faut ce droit sur GitHub pour créer le webhook.
            </p>
          ) : repos ? (
            <div className="flex flex-col gap-2">
              <label className="sr-only" htmlFor="repo-search">
                Chercher un dépôt
              </label>
              <input
                id="repo-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Chercher un dépôt"
                className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base outline-none focus:border-cyan sm:text-sm"
              />
              <ul className="max-h-80 overflow-y-auto rounded-lg border border-border" aria-label="Tes dépôts">
                {filtered.map((r) => (
                  <li key={r.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => chooseRepo(r)}
                      className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-surface"
                    >
                      <span className="min-w-0 truncate font-mono">{r.fullName}</span>
                      {r.private && <span className="shrink-0 text-xs text-muted">privé</span>}
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted">Aucun dépôt trouvé.</li>}
              </ul>
            </div>
          ) : null}
        </Step>
      )}

      {/* ── 3. Branche suivie ── */}
      {repo && (
        <Step n={3} title="La branche suivie">
          {branches === null ? (
            <p className="text-sm text-muted" role="status">
              Lecture des branches…
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">
                Seule une fusion dans cette branche par toi fera monter la montagne.
              </p>
              {!branches.some((b) => b.name === DEFAULT_TRACKED_BRANCH) && (
                <p className="rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-sm text-amber-200">
                  Ce dépôt n&apos;a pas de branche develop. Crée-la sur GitHub puis recharge, ou suis une autre branche.
                </p>
              )}
              <BranchList branches={branches} value={branch} onChange={setBranch} />
            </div>
          )}
        </Step>
      )}

      <ErrorNote message={error} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy} className={secondary}>
            Annuler
          </button>
        )}
        {repo && branches && (
          <button type="button" onClick={link} disabled={busy || !branch} className={primary}>
            {busy ? "Liaison…" : "Lier le dépôt"}
          </button>
        )}
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4" aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan/15 text-xs text-cyan">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function BranchList({
  branches,
  value,
  onChange,
}: {
  branches: GithubBranch[];
  value: string;
  onChange: (name: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Branche suivie" className="max-h-72 overflow-y-auto rounded-lg border border-border">
      {branches.map((b) => (
        <label
          key={b.name}
          className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-border px-3 py-2 text-sm last:border-b-0 hover:bg-surface has-checked:bg-cyan/10"
        >
          <input
            type="radio"
            name="tracked-branch"
            value={b.name}
            checked={value === b.name}
            onChange={() => onChange(b.name)}
            className="h-5 w-5 shrink-0 accent-cyan"
          />
          <span className="min-w-0 flex-1 truncate font-mono">{b.name}</span>
          {b.protected && <span className="shrink-0 text-xs text-emerald">protégée</span>}
        </label>
      ))}
    </div>
  );
}

/* ─────────────────────────── Dépôt lié ─────────────────────────── */

function LinkedRepo({ project, isChef, onChangeRepo }: { project: Project; isChef: boolean; onChangeRepo: () => void }) {
  const repo = project.githubRepo!;
  const fullName = repoFullName(project)!;
  const tracked = trackedBranchOf(project);
  const [editing, setEditing] = useState(false);
  const [branches, setBranches] = useState<GithubBranch[] | null>(null);
  const [branch, setBranch] = useState(tracked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startEditing() {
    setEditing(true);
    setError(null);
    setBranch(tracked);
    try {
      const { data } = await listGithubBranches({ projectId: project.id, owner: repo.owner, repo: repo.name });
      setBranches(sortBranches(data.branches, data.defaultBranch));
    } catch (err) {
      setError(
        needsGithubReconnect(err)
          ? "Ton accès GitHub a expiré. Passe par « Changer de dépôt » pour le reconnecter."
          : githubErrorMessage(err),
      );
    }
  }

  async function save() {
    if (busy) return;
    // Même branche : on repasse quand même par le serveur, qui relit sa protection.
    setBusy(true);
    setError(null);
    try {
      await updateGithubBranch({ projectId: project.id, branch });
      setEditing(false);
    } catch (err) {
      setError(githubErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface p-4" aria-label="Dépôt lié">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
          <GitIcon />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Dépôt lié{repo.private ? " · privé" : ""}</p>
          <a
            href={`https://github.com/${fullName}`}
            target="_blank"
            rel="noreferrer"
            className="block truncate font-mono text-sm font-medium hover:underline"
          >
            {fullName}
          </a>
          <p className="mt-2 text-xs text-muted">Branche suivie</p>
          <p className="flex flex-wrap items-center gap-2 font-mono text-sm">
            {tracked}
            {repo.trackedBranchProtected && <span className="font-sans text-xs text-emerald">protégée</span>}
          </p>
        </div>
      </div>

      {isChef && editing && (
        <div className="mt-4 flex flex-col gap-2">
          {branches === null && !error ? (
            <p className="text-sm text-muted" role="status">
              Lecture des branches…
            </p>
          ) : branches ? (
            <BranchList branches={branches} value={branch} onChange={setBranch} />
          ) : null}
          <ErrorNote message={error} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setEditing(false)} disabled={busy} className={secondary}>
              Annuler
            </button>
            {branches && (
              <button type="button" onClick={save} disabled={busy} className={primary}>
                {busy ? "Enregistrement…" : "Suivre cette branche"}
              </button>
            )}
          </div>
        </div>
      )}

      {isChef && !editing && (
        <div className="mt-4 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
          <button type="button" onClick={startEditing} className={secondary}>
            Changer de branche
          </button>
          <button type="button" onClick={onChangeRepo} className={secondary}>
            Changer de dépôt
          </button>
        </div>
      )}
    </section>
  );
}

/** Rappel : protéger la branche suivie, pour que personne ne la contourne. */
function ProtectionReminder({ project }: { project: Project }) {
  const repo = project.githubRepo;
  const fullName = repoFullName(project);
  if (!repo || !fullName || repo.trackedBranchProtected) return null;
  const tracked = trackedBranchOf(project);
  const solo = isSoloProject(project);

  return (
    <section
      aria-label="Protéger la branche suivie"
      className="rounded-xl border border-amber-300/40 bg-amber-300/10 p-4 text-sm"
    >
      <h2 className="font-semibold text-amber-200">Protège la branche {tracked} sur GitHub</h2>
      {solo ? (
        <p className="mt-2 text-muted">
          Tu travailles seul, donc tu pousses directement sur {tracked} : la protection peut attendre. Active-la dès qu&apos;un
          collaborateur rejoint la montagne, pour que tout passe par une PR que tu fusionnes.
        </p>
      ) : (
        <>
          <p className="mt-2 text-muted">
            Sans protection, un collaborateur peut pousser sur {tracked} sans PR. Rien ne sera terminé, mais le code entrera sans
            ta revue.
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
            <li>Ouvre les réglages des branches du dépôt.</li>
            <li>Ajoute une règle pour {tracked}.</li>
            <li>Coche « Require a pull request before merging ».</li>
          </ol>
        </>
      )}
      <a
        href={branchProtectionUrl(fullName)}
        target="_blank"
        rel="noreferrer"
        className={`${secondary} mt-3 border-amber-300/40 text-amber-100`}
      >
        Ouvrir les réglages des branches
      </a>
      <p className="mt-2 text-xs text-muted">Une fois la règle créée, choisis à nouveau la branche pour mettre ce rappel à jour.</p>
    </section>
  );
}

/* ─────────────────────────── La règle ─────────────────────────── */

function RuleCard({ project }: { project: Project }) {
  const tracked = trackedBranchOf(project);
  const solo = isSoloProject(project);
  const steps: { label: string; effect: string; tone: string }[] = [
    { label: "Commit qui cite #task-N sur une branche de travail", effect: "En cours", tone: "text-cyan" },
    { label: "PR ouverte qui cite #task-N", effect: "En revue", tone: "text-amber-200" },
    { label: `Fusion de la PR dans ${tracked} par le chef`, effect: "Terminée", tone: "text-emerald" },
  ];
  if (solo) steps.push({ label: `Seul sur le projet : push direct du chef sur ${tracked}`, effect: "Terminée", tone: "text-emerald" });

  return (
    <section className="rounded-xl border border-border p-4" aria-label="Comment la montagne monte">
      <h2 className="text-sm font-semibold">Comment la montagne monte</h2>
      <ul className="mt-3 space-y-2">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start justify-between gap-3 text-sm">
            <span className="min-w-0 text-muted">{s.label}</span>
            <span className={`shrink-0 font-medium ${s.tone}`}>{s.effect}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Une fusion par quelqu&apos;un d&apos;autre, ou dans une autre branche, ne termine rien. « Terminée » ne se pose jamais à la
        main.
      </p>
    </section>
  );
}
