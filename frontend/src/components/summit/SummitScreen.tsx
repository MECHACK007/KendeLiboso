"use client";

/**
 * Le Sommet — 9e écran de la version stable (22 déc. 2026).
 *
 * Écran de félicitations simple : la montagne a atteint 100 %, chaque membre
 * de la cordée a le badge « Sommet Atteint », et on remercie chacun avec ses
 * tâches terminées. Pas de cérémonie filmée ni d'effets 3D avancés ici.
 * Ouvrir cet écran pose la marque « vu » (la fenêtre de la page Montagne ne
 * se rouvre plus).
 *
 * Avant le sommet, l'écran dit simplement où en est la montée.
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { THEMES } from "@/components/ascension/themes";
import { Avatar } from "@/components/profile/Avatar";
import { SummitBadgeChip, SummitBadgeIcon } from "@/components/summit/SummitBadge";
import { Loading, ProjectNotFound } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { formatShort } from "@/lib/clientHooks";
import type { Badge } from "@/lib/types";
import { projectProgress } from "@/services/camps";
import { doneTasksByMember, isSummitReached, markSummitSeen, watchSummitBadge } from "@/services/summit";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted";

export function SummitScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, tasks, team } = useTaskContext(projectId);
  const reached = !!project && isSummitReached(project);
  const uid = user?.uid;

  // Badge de l'utilisateur pour ce projet (undefined = chargement).
  const [badge, setBadge] = useState<{ key: string; value: Badge | null } | null>(null);
  const badgeKey = `${projectId}:${uid ?? ""}`;
  useEffect(() => {
    if (!uid || !reached) return;
    return watchSummitBadge(projectId, uid, (value) => setBadge({ key: `${projectId}:${uid}`, value }));
  }, [projectId, uid, reached]);

  // Les félicitations sont vues dès que cet écran les montre.
  useEffect(() => {
    if (uid && reached) markSummitSeen(projectId, uid);
  }, [projectId, uid, reached]);

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  const theme = THEMES[project.ascensionTheme] ?? THEMES.mountain;
  const base = `/projects/${project.id}`;

  if (!reached) {
    const progress = projectProgress(project);
    return (
      <section className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-12 text-center">
        <SummitBadgeIcon size={72} muted />
        <h1 className="text-2xl font-bold">Le sommet t&apos;attend</h1>
        <p className="text-muted">
          {project.name} est à <span className="font-semibold text-foreground tabular-nums">{progress} %</span>. Quand toutes les tâches seront
          terminées, la cordée recevra ici ses félicitations et le badge « Sommet Atteint ».
        </p>
        <Link href={`${base}/camps`} className={`${secondary} w-full sm:w-auto`}>
          Voir les camps de base
        </Link>
      </section>
    );
  }

  const myBadge = badge?.key === badgeKey ? badge.value : undefined;
  const reachedOn = project.completedAt ? formatShort(project.completedAt.toDate()) : null;
  const done = doneTasksByMember(tasks ?? []);
  const total = project.tasksTotal ?? tasks?.length ?? 0;
  const cordee = [...team].sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || (done.get(b.uid) ?? 0) - (done.get(a.uid) ?? 0));
  const myName = team.find((m) => m.uid === user.uid)?.name ?? user.displayName ?? "";

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-10">
      {/* Félicitations */}
      <div
        className="kdl-rise flex flex-col items-center gap-3 rounded-2xl border border-emerald/30 px-4 py-8 text-center"
        style={{ background: theme.background }}
      >
        <SummitBadgeIcon size={88} accent={theme.accent} />
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald">Sommet atteint</p>
        <h1 className="text-2xl font-bold text-white sm:text-3xl">
          Bravo{myName ? `, ${myName.split(" ")[0]}` : ""} !
        </h1>
        <p className="max-w-md text-white/75">
          <span className="font-semibold text-white">{project.name}</span> est arrivé au sommet
          {reachedOn ? ` le ${reachedOn}` : ""} : {total} tâche{total > 1 ? "s" : ""} terminée{total > 1 ? "s" : ""}, validées sur
          GitHub.
        </p>
      </div>

      {/* Badge */}
      <section aria-labelledby="summit-badge" className="rounded-xl border border-border bg-surface p-4">
        <h2 id="summit-badge" className="font-semibold">
          Ton badge
        </h2>
        <div className="mt-3">
          {myBadge === undefined ? (
            <p className="text-sm text-muted">Chargement du badge…</p>
          ) : myBadge ? (
            <SummitBadgeChip earnedOn={myBadge.earnedAt ? formatShort(myBadge.earnedAt.toDate()) : null} accent={theme.accent} />
          ) : (
            <p className="text-sm text-muted">
              Le badge « Sommet Atteint » revient aux membres présents dans la cordée le jour du sommet.
            </p>
          )}
        </div>
      </section>

      {/* La cordée */}
      <section aria-labelledby="summit-team" className="rounded-xl border border-border bg-surface">
        <h2 id="summit-team" className="px-4 pt-4 font-semibold">
          Merci à la cordée
        </h2>
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {cordee.map((m) => {
            const n = done.get(m.uid) ?? 0;
            return (
              <li key={m.uid} className="flex min-h-14 items-center gap-3 px-4 py-2">
                <Avatar name={m.name} src={m.photoURL} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {m.name}
                    {m.uid === user.uid && <span className="font-normal text-muted"> (toi)</span>}
                  </span>
                  <span className="block text-xs text-muted">{m.isOwner ? "Chef de cordée" : "Collaborateur"}</span>
                </span>
                <span className="shrink-0 text-right text-sm tabular-nums">
                  {n} <span className="text-xs text-muted">tâche{n > 1 ? "s" : ""}</span>
                </span>
              </li>
            );
          })}
          {cordee.length === 0 && <li className="px-4 py-3 text-sm text-muted">Chargement de la cordée…</li>}
        </ul>
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Link href="/projects" className={secondary}>
          Mes montagnes
        </Link>
        <Link href={base} className={primary}>
          Voir la montagne
        </Link>
      </div>
    </section>
  );
}
