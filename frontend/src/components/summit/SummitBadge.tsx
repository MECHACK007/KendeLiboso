/**
 * Insigne « Sommet Atteint » (badge SUMMIT écrit par le trigger onTaskWrite).
 * Dessin simple en SVG : pas de 3D ni d'animation dans la version stable.
 */
const SUMMIT = "#38ea9c";

export function SummitBadgeIcon({ size = 64, accent = "#1ae4e4", muted = false }: { size?: number; accent?: string; muted?: boolean }) {
  const ring = muted ? "rgb(255 255 255 / 0.25)" : SUMMIT;
  const peak = muted ? "rgb(255 255 255 / 0.35)" : accent;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <circle cx="32" cy="32" r="29" fill="rgb(255 255 255 / 0.04)" stroke={ring} strokeWidth="3" />
      <circle cx="32" cy="32" r="22" fill="none" stroke={ring} strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="2 3" />
      <path d="M14 44 27 22l6 9 4-6 13 19Z" fill={peak} fillOpacity="0.25" stroke={peak} strokeWidth="2" strokeLinejoin="round" />
      <path d="M33 31V14" stroke={ring} strokeWidth="2" strokeLinecap="round" />
      <path d="M33 14h9l-2.5 3.5L42 21h-9Z" fill={ring} />
    </svg>
  );
}

/** Pastille avec l'insigne et son nom, pour le Profil et l'écran du sommet. */
export function SummitBadgeChip({ earnedOn, accent }: { earnedOn?: string | null; accent?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-emerald/40 bg-emerald/10 p-3 pr-4">
      <SummitBadgeIcon size={48} accent={accent} />
      <div className="min-w-0">
        <p className="font-semibold">Sommet Atteint</p>
        <p className="text-xs text-muted">{earnedOn ? `Badge gagné le ${earnedOn}` : "Badge gagné"}</p>
      </div>
    </div>
  );
}
