"use client";

/**
 * Fenêtre après fusion — page Montagne (5e écran de la version stable).
 *
 * Après une fusion du chef dans la branche suivie, chaque membre voit une fois :
 * les tâches que la fusion vient de terminer (barrées), la progression gagnée,
 * le camp franchi s'il y en a un, et « il te reste N tâches ».
 *
 * Panneau non bloquant posé sur la scène : feuille en bas sur mobile (360 px),
 * carte à droite sur grand écran. Boutons de 44 px, Échap pour fermer,
 * aucune animation si le mouvement est réduit.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MergeEvent, ProjectRole } from "@/lib/types";
import { summarizeMerges, watchMyOpenTaskCount } from "@/services/merges";

const SUMMIT = "#38ea9c";
/** Après ce délai à l'écran, la fusion compte comme vue même sans fermer. */
const SEEN_AFTER_MS = 3000;

export interface MergeWindowProps {
  projectId: string;
  uid: string;
  role: ProjectRole;
  events: MergeEvent[];
  /** Tâches ouvertes du projet, en temps réel (compteurs du projet). */
  remaining: number;
  /** Noms des camps affichés sur la page, par seuil (repli si le webhook n'en a pas). */
  campName: (threshold: number) => string;
  accent: string;
  reduceMotion: boolean;
  /** Marque les fusions vues (au bout de 3 s, ou à la fermeture). */
  onSeen: (mergeIds: string[]) => void;
  onClose: () => void;
  /** Ferme et envole la caméra vers le camp franchi. */
  onShowCamp: (threshold: number) => void;
}

export function MergeWindow({
  projectId,
  uid,
  role,
  events,
  remaining,
  campName,
  accent,
  reduceMotion,
  onSeen,
  onClose,
  onShowCamp,
}: MergeWindowProps) {
  const { tasks, camps, progressBefore, progressAfter } = summarizeMerges(events);
  const gained = Math.max(0, progressAfter - progressBefore);
  const last = events[events.length - 1];
  const ids = events.map((e) => e.id).join(",");

  const titleRef = useRef<HTMLHeadingElement>(null);
  const [mine, setMine] = useState<{ key: string; count: number | null } | null>(null);
  const [barFull, setBarFull] = useState(reduceMotion);

  // Collaborateur : ses propres tâches encore ouvertes.
  const mineKey = `${projectId}/${uid}`;
  useEffect(() => {
    if (role !== "collaborator") return;
    return watchMyOpenTaskCount(projectId, uid, (count) => setMine({ key: mineKey, count }));
  }, [projectId, uid, role, mineKey]);
  const myCount = role === "collaborator" && mine?.key === mineKey ? mine.count : null;

  // Annonce aux lecteurs d'écran, focus rendu à la fermeture.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    titleRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, []);

  // Vue une fois : marque posée après 3 s à l'écran.
  useEffect(() => {
    const t = window.setTimeout(() => onSeen(ids.split(",")), SEEN_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [ids, onSeen]);

  // La barre se remplit de l'ancienne à la nouvelle progression.
  useEffect(() => {
    if (reduceMotion) return;
    const frame = requestAnimationFrame(() => setBarFull(true));
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const heading =
    events.length > 1
      ? `${events.length} fusions depuis ta dernière visite`
      : last?.kind === "push"
        ? `Push du chef sur ${last.branch ?? "la branche suivie"}`
        : `PR${last?.prNumber ? ` #${last.prNumber}` : ""} fusionnée par le chef`;
  const fullBar = (barFull || reduceMotion) ? progressAfter : progressBefore;
  const showFill = progressAfter >= 100 ? SUMMIT : `linear-gradient(90deg, ${accent}, ${SUMMIT})`;
  const topCamp = camps[camps.length - 1];

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="merge-window-title"
      className={`hud pointer-events-auto absolute inset-x-3 bottom-3 z-20 flex max-h-[calc(100%-1.5rem)] flex-col overflow-hidden sm:inset-x-auto sm:right-5 sm:top-5 sm:bottom-auto sm:w-[26rem] ${
        reduceMotion ? "" : "kdl-rise"
      }`}
      style={{ background: "rgb(6 12 14 / 0.82)" }}
    >
      {/* En-tête */}
      <div className="flex items-start gap-2 px-4 pt-3 sm:px-5 sm:pt-4">
        <div className="min-w-0 flex-1 pt-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/55">Après la fusion</p>
          <h2
            id="merge-window-title"
            ref={titleRef}
            tabIndex={-1}
            className="mt-1 text-lg font-bold leading-snug text-white outline-none"
          >
            {heading}
          </h2>
          {events.length === 1 && last?.githubLogin && (
            <p className="mt-0.5 truncate text-xs text-white/50">
              par @{last.githubLogin}
              {last.branch && last.kind === "merge" ? ` dans ${last.branch}` : ""}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer la fenêtre après fusion"
          className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-1 sm:px-5">
        {/* Progression gagnée */}
        <div className="mt-3">
          <p className="flex items-baseline gap-2 text-white">
            <span className="text-3xl font-bold tabular-nums">{progressAfter}</span>
            <span className="text-base text-white/50">%</span>
            {gained > 0 && (
              <span className="ml-auto rounded-full px-2 py-0.5 text-xs font-semibold text-black" style={{ background: SUMMIT }}>
                +{gained} %
              </span>
            )}
          </p>
          <div
            className="relative mt-2 h-2 rounded-full bg-white/10"
            role="img"
            aria-label={`Progression de ${progressBefore} % à ${progressAfter} %`}
          >
            <div className="absolute inset-y-0 left-0 rounded-full bg-white/25" style={{ width: `${progressBefore}%` }} />
            <div
              className={`absolute inset-y-0 left-0 rounded-full ${reduceMotion ? "" : "transition-[width] duration-1000 ease-out"}`}
              style={{ width: `${fullBar}%`, background: showFill }}
            />
            {[25, 50, 75].map((th) => (
              <span key={th} className="absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded bg-black/60" style={{ left: `${th}%` }} />
            ))}
          </div>
          <p className="mt-1 text-xs text-white/50">Avant la fusion : {progressBefore} %</p>
        </div>

        {/* Camp franchi */}
        {topCamp && (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-2 pl-3">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-black"
              style={{ background: topCamp.threshold === 100 ? SUMMIT : accent }}
              aria-hidden
            >
              ✓
            </span>
            <p className="min-w-0 flex-1 text-sm text-white">
              {topCamp.threshold === 100 ? "Sommet atteint : " : "Camp franchi : "}
              <span className="font-semibold">{topCamp.name || campName(topCamp.threshold)}</span>
              <span className="text-white/50"> · {topCamp.threshold} %</span>
              {camps.length > 1 && <span className="block text-xs text-white/50">et {camps.length - 1} autre{camps.length > 2 ? "s" : ""} camp{camps.length > 2 ? "s" : ""}</span>}
            </p>
            <button
              type="button"
              onClick={() => onShowCamp(topCamp.threshold)}
              className="min-h-11 shrink-0 rounded-lg px-3 text-sm text-white underline decoration-white/30 underline-offset-4 transition hover:bg-white/10 hover:decoration-white"
            >
              Voir le camp
            </button>
          </div>
        )}

        {/* Tâches terminées, barrées */}
        <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.18em] text-white/55">
          {tasks.length} tâche{tasks.length > 1 ? "s" : ""} terminée{tasks.length > 1 ? "s" : ""}
        </h3>
        <ul className="mt-1.5 space-y-0.5">
          {tasks.map((t) => (
            <li key={t.id}>
              <Link
                href={`/projects/${projectId}/tasks/${t.id}`}
                className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-sm transition hover:bg-white/10"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald/20 text-[11px] text-emerald" aria-hidden>
                  ✓
                </span>
                <span className="min-w-0 flex-1 truncate text-white/60 line-through decoration-white/40">
                  <span className="sr-only">Terminée : </span>
                  {t.title}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-white/40">#task-{t.number}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      {/* Ce qui reste, et la suite */}
      <div className="border-t border-white/10 px-4 py-3 sm:px-5">
        <p className="text-base font-semibold text-white" aria-live="polite">
          {remaining > 0
            ? `Il te reste ${remaining} tâche${remaining > 1 ? "s" : ""}`
            : progressAfter >= 100
              ? "Plus aucune tâche : le sommet est atteint"
              : "Plus aucune tâche ouverte pour l'instant"}
        </p>
        {myCount !== null && remaining > 0 && (
          <p className="text-xs text-white/60">
            {myCount === 0
              ? "Aucune ne t'est assignée."
              : `Dont ${myCount} qui ${myCount > 1 ? "te sont assignées" : "t'est assignée"}.`}
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Link
            href={`/projects/${projectId}/tasks`}
            className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-white/10 px-3 text-sm text-white transition hover:bg-white/20"
          >
            Voir les tâches
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold text-black transition hover:opacity-90"
            style={{ background: SUMMIT }}
          >
            Continuer l&apos;ascension
          </button>
        </div>
      </div>
    </section>
  );
}
