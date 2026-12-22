"use client";

/**
 * Fenêtre « Sommet atteint » de la page Montagne : s'ouvre une fois par
 * membre quand le projet passe COMPLETED, après la fenêtre après fusion.
 * Mène vers l'écran du sommet (félicitations et badge).
 *
 * Feuille en bas sur mobile (360 px), carte à droite sur grand écran,
 * boutons de 44 px, Échap pour fermer, pas d'animation si le mouvement est réduit.
 */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { SummitBadgeIcon } from "@/components/summit/SummitBadge";

/** Après ce délai à l'écran, les félicitations comptent comme vues. */
const SEEN_AFTER_MS = 3000;

export function SummitWindow({
  projectId,
  projectName,
  accent,
  reduceMotion,
  onSeen,
  onClose,
}: {
  projectId: string;
  projectName: string;
  accent: string;
  reduceMotion: boolean;
  onSeen: () => void;
  onClose: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    const t = setTimeout(onSeen, SEEN_AFTER_MS);
    return () => clearTimeout(t);
  }, [onSeen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="summit-window-title"
      className={`hud pointer-events-auto absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-3 px-4 pb-4 pt-5 text-center sm:inset-x-auto sm:right-5 sm:top-5 sm:bottom-auto sm:w-[24rem] ${
        reduceMotion ? "" : "kdl-rise"
      }`}
      style={{ background: "rgb(6 12 14 / 0.86)" }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer la fenêtre du sommet"
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
        </svg>
      </button>
      <SummitBadgeIcon size={72} accent={accent} />
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald">Sommet atteint</p>
        <h2 id="summit-window-title" ref={titleRef} tabIndex={-1} className="mt-1 text-xl font-bold text-white outline-none">
          {projectName} est au sommet !
        </h2>
        <p className="mt-1 text-sm text-white/70">Toutes les tâches sont terminées : la cordée reçoit le badge « Sommet Atteint ».</p>
      </div>
      <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
        <Link
          href={`/projects/${projectId}/summit`}
          onClick={onSeen}
          className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-linear-to-r from-cyan to-emerald px-4 font-semibold text-background transition hover:opacity-90"
        >
          Voir les félicitations
        </Link>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-white/15 px-4 text-sm text-white transition hover:bg-white/10"
        >
          Fermer
        </button>
      </div>
    </section>
  );
}
