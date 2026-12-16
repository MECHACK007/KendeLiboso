"use client";

/**
 * Vignette SVG d'une montagne : silhouette en couches, sentier, camps de
 * base, grimpeur posé à la progression réelle. Légère (pas de WebGL) :
 * on peut en afficher autant que de projets.
 */
import { useId, useMemo } from "react";
import type { AscensionTheme } from "@/lib/types";
import { ART_H, ART_W, alongPolyline, buildSilhouette, polylineUntil, toPath } from "./silhouette";
import { CAMP_THRESHOLDS, THEMES } from "./themes";

const LAYERS: Record<AscensionTheme, { sky: [string, string]; ridges: [string, string, string]; frontTop: string; glow: string }> = {
  mountain: { sky: ["#163238", "#0c1518"], ridges: ["#183a3c", "#1d4a45", "#1a4f42"], frontTop: "#3d5a5c", glow: "#1ae4e4" },
  volcano: { sky: ["#3a1912", "#120a08"], ridges: ["#2a1712", "#33201a", "#2b1d18"], frontTop: "#4a2d22", glow: "#ff6a2b" },
  rocket: { sky: ["#18234a", "#05070e"], ridges: ["#101d33", "#13283a", "#173033"], frontTop: "#24434a", glow: "#7aa2ff" },
};

const SUMMIT = "#38ea9c";

interface Props {
  theme: AscensionTheme;
  seedText: string;
  /** 0–100 */
  progress: number;
  className?: string;
  /** Animation douce du grimpeur et des étoiles (désactivée si mouvement réduit). */
  animate?: boolean;
}

export function MountainArt({ theme, seedText, progress, className, animate = true }: Props) {
  const uid = useId().replace(/:/g, "");
  const s = useMemo(() => buildSilhouette(theme, seedText), [theme, seedText]);
  const L = LAYERS[theme];
  const accent = THEMES[theme].accent;
  const t = Math.min(100, Math.max(0, progress)) / 100;
  const done = polylineUntil(s.trail, t);
  const climber = alongPolyline(s.trail, t);
  const summitReached = progress >= 100;
  const id = (k: string) => `${k}-${uid}`;

  return (
    <svg viewBox={`0 0 ${ART_W} ${ART_H}`} preserveAspectRatio="xMidYMax slice" className={className} aria-hidden>
      <defs>
        <linearGradient id={id("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={L.sky[0]} />
          <stop offset="1" stopColor={L.sky[1]} />
        </linearGradient>
        <linearGradient id={id("front")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={L.frontTop} />
          <stop offset="0.7" stopColor={L.ridges[2]} />
        </linearGradient>
        <radialGradient id={id("halo")}>
          <stop offset="0" stopColor={L.glow} stopOpacity="0.55" />
          <stop offset="1" stopColor={L.glow} stopOpacity="0" />
        </radialGradient>
        <clipPath id={id("clip")}>
          <path d={s.front} />
        </clipPath>
        <filter id={id("blur")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>

      <rect width={ART_W} height={ART_H} fill={`url(#${id("sky")})`} />

      {s.stars.map((st, i) => (
        <circle
          key={i}
          cx={st.x}
          cy={st.y}
          r={st.r}
          fill="#fff"
          opacity={st.o}
          className={animate ? "kdl-twinkle" : undefined}
          style={animate ? { animationDelay: `${(i * 0.37) % 3}s` } : undefined}
        />
      ))}

      {theme === "rocket" && (
        <g opacity="0.85">
          <circle cx={s.trail[0].x > ART_W / 2 ? 52 : ART_W - 52} cy="34" r="13" fill="#2b3b78" />
          <ellipse cx={s.trail[0].x > ART_W / 2 ? 52 : ART_W - 52} cy="34" rx="22" ry="5" fill="none" stroke="#7aa2ff" strokeOpacity="0.5" />
        </g>
      )}

      {/* Halo derrière le sommet */}
      <circle cx={s.summit.x} cy={s.summit.y} r="46" fill={`url(#${id("halo")})`} opacity={theme === "volcano" ? 1 : 0.55} />

      <path d={s.ridges[0]} fill={L.ridges[0]} opacity="0.75" />
      <path d={s.ridges[1]} fill={L.ridges[1]} opacity="0.9" />
      <path d={s.ridges[2]} fill={`url(#${id("front")})`} />

      {theme === "mountain" && (
        <g clipPath={`url(#${id("clip")})`}>
          <rect x="0" y="0" width={ART_W} height={s.snowLine} fill="#eef8f8" opacity="0.92" />
          <rect x="0" y={s.snowLine} width={ART_W} height="4" fill="#eef8f8" opacity="0.35" />
        </g>
      )}

      {theme === "volcano" && (
        <g>
          <ellipse cx={s.summit.x} cy={s.summit.y + 2} rx="9" ry="3" fill="#ffb347" />
          <ellipse cx={s.summit.x} cy={s.summit.y + 2} rx="14" ry="6" fill="#ff6a2b" opacity="0.6" filter={`url(#${id("blur")})`} />
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              cx={s.summit.x + (i - 1) * 5}
              cy={s.summit.y - 6 - i * 4}
              r="1.2"
              fill="#ffc247"
              className={animate ? "kdl-ember" : undefined}
              style={animate ? { animationDelay: `${i * 0.6}s` } : undefined}
            />
          ))}
        </g>
      )}

      {theme === "rocket" && (
        <g>
          <rect x={s.trail[0].x - 14} y={s.trail[0].y + 9} width="28" height="3" rx="1" fill="#5b7a80" />
          <path d={`M${s.trail[0].x - 9},${s.trail[0].y + 9}V${s.trail[0].y - 14}`} stroke="#5b7a80" strokeWidth="1.5" />
        </g>
      )}

      {/* Sentier complet (pointillé) puis partie parcourue (lumineuse) */}
      <path d={toPath(s.trail)} fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="2 3" strokeLinecap="round" />
      {t > 0 && (
        <>
          <path d={toPath(done)} fill="none" stroke={accent} strokeWidth="5" strokeOpacity="0.35" strokeLinecap="round" filter={`url(#${id("blur")})`} />
          <path d={toPath(done)} fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}

      {/* Camps de base */}
      {CAMP_THRESHOLDS.map((th) => {
        const p = alongPolyline(s.trail, th / 100);
        const reached = progress >= th;
        const top = th === 100;
        return (
          <g key={th} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
            {theme === "rocket" ? (
              <ellipse rx="9" ry="2.6" fill="none" stroke={reached ? accent : "#ffffff"} strokeOpacity={reached ? 0.9 : 0.35} />
            ) : (
              <>
                <line x1="0" y1="0" x2="0" y2={top ? -13 : -9} stroke="#dfe9ea" strokeWidth="0.9" />
                <path
                  d={top ? "M0,-13L9,-10.5L0,-8Z" : "M0,-9L6,-7.2L0,-5.4Z"}
                  fill={reached ? (top ? SUMMIT : accent) : "#ffffff"}
                  fillOpacity={reached ? 1 : 0.4}
                />
              </>
            )}
          </g>
        );
      })}

      {/* Grimpeur (ou fusée) à la progression actuelle */}
      {theme === "rocket" ? (
        <g transform={`translate(${climber.x.toFixed(1)} ${climber.y.toFixed(1)}) rotate(${((climber.angle * 180) / Math.PI + 90).toFixed(1)}) scale(1.8)`}>
          <circle r="7" fill={accent} opacity="0.3" className={animate ? "kdl-pulse" : undefined} />
          <path d="M0,4L-2,8L2,8Z" fill="#ffb347" className={animate ? "kdl-flame" : undefined} />
          <path d="M0,-7C2.6,-4 3,0 2.4,4H-2.4C-3,0 -2.6,-4 0,-7Z" fill="#eef6ff" />
          <circle cy="-1.5" r="1" fill={accent} />
        </g>
      ) : (
        <g transform={`translate(${climber.x.toFixed(1)} ${climber.y.toFixed(1)})`}>
          <circle r="7" fill={summitReached ? SUMMIT : accent} opacity="0.3" className={animate ? "kdl-pulse" : undefined} />
          <circle r="2.6" fill="#ffffff" />
        </g>
      )}
    </svg>
  );
}
