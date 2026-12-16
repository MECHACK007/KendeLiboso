"use client";

/**
 * Mini-carte holographique (CDCF §3) : l'île vue du dessus, le sentier,
 * les camps, le grimpeur et le champ de vision de la caméra.
 * Le relief est peint une fois dans un <canvas> 2D ; le cône de vision est
 * déplacé directement dans le DOM (via ref) à chaque image de la scène 3D.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { AscensionTheme } from "@/lib/types";
import { noiseFor } from "./silhouette";
import { ISLAND_RADIUS, heightAt, pathPoints, pointAt } from "./terrain";
import { CAMP_THRESHOLDS, THEMES } from "./themes";

export interface MiniMapHandle {
  /** Position de la caméra et de sa cible (coordonnées de la scène). */
  setView(view: { x: number; z: number; tx: number; tz: number }): void;
}

const SIZE = 132;
const R = SIZE / 2 - 6;
const toMap = (v: number) => SIZE / 2 + (v / ISLAND_RADIUS) * R;

const RAMPS: Record<AscensionTheme, [number, number, number][]> = {
  mountain: [[23, 74, 62], [30, 90, 71], [74, 88, 92], [242, 251, 251]],
  volcano: [[43, 33, 29], [58, 42, 36], [80, 40, 28], [255, 106, 43]],
  rocket: [[19, 40, 43], [27, 56, 58], [42, 68, 71], [60, 90, 94]],
};

export const MiniMap = forwardRef<MiniMapHandle, { theme: AscensionTheme; seedText: string; progress: number; onCampClick?: (i: number) => void }>(
  function MiniMap({ theme, seedText, progress, onCampClick }, ref) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const cone = useRef<SVGGElement>(null);
    const accent = THEMES[theme].accent;

    const { trail, camps, climber } = useMemo(() => {
      const n = noiseFor(theme, seedText);
      const pts = pathPoints(theme, n, 120);
      const t = Math.min(100, Math.max(0, progress)) / 100;
      return {
        trail: pts.map(([x, , z]) => `${toMap(x).toFixed(1)},${toMap(z).toFixed(1)}`).join(" "),
        camps: CAMP_THRESHOLDS.map((th) => {
          const [x, , z] = pointAt(pts, th / 100);
          return { th, x: toMap(x), y: toMap(z), reached: progress >= th };
        }),
        climber: (() => {
          const [x, , z] = pointAt(pts, t);
          return { x: toMap(x), y: toMap(z) };
        })(),
      };
    }, [theme, seedText, progress]);

    // Relief peint en dégradé d'altitude, ombré par la pente (lumière au nord-ouest).
    useEffect(() => {
      const c = canvas.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const n = noiseFor(theme, seedText);
      const res = 66;
      const img = ctx.createImageData(res, res);
      const h = (i: number, j: number) => {
        const x = ((i / (res - 1)) * 2 - 1) * ISLAND_RADIUS * (SIZE / 2 / R);
        const z = ((j / (res - 1)) * 2 - 1) * ISLAND_RADIUS * (SIZE / 2 / R);
        return { v: heightAt(theme, n, x, z), r: Math.hypot(x, z) };
      };
      let max = 0.01;
      const cache: { v: number; r: number }[] = [];
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const s = h(i, j);
        cache.push(s);
        max = Math.max(max, s.v);
      }
      const ramp = RAMPS[theme];
      for (let j = 0; j < res; j++) {
        for (let i = 0; i < res; i++) {
          const { v, r } = cache[j * res + i];
          const o = (j * res + i) * 4;
          if (r > ISLAND_RADIUS) {
            img.data[o + 3] = 0;
            continue;
          }
          const hn = Math.min(0.999, v / max) * (ramp.length - 1);
          const k = Math.floor(hn);
          const f = hn - k;
          const a = ramp[k];
          const b = ramp[k + 1];
          const left = cache[j * res + Math.max(0, i - 1)].v;
          const up = cache[Math.max(0, j - 1) * res + i].v;
          const shade = Math.max(0.55, Math.min(1.35, 1 + (v - left + (v - up)) * 1.6));
          for (let ch = 0; ch < 3; ch++) img.data[o + ch] = Math.min(255, (a[ch] + (b[ch] - a[ch]) * f) * shade);
          img.data[o + 3] = 235;
        }
      }
      // Rendu basse définition puis agrandi : effet « pixels holographiques ».
      const tmp = document.createElement("canvas");
      tmp.width = res;
      tmp.height = res;
      tmp.getContext("2d")?.putImageData(img, 0, 0);
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, SIZE, SIZE);
    }, [theme, seedText]);

    useImperativeHandle(ref, () => ({
      setView({ x, z, tx, tz }) {
        const g = cone.current;
        if (!g) return;
        // Le cône part de la caméra (bornée au bord de la carte) vers sa cible.
        const angle = (Math.atan2(tz - z, tx - x) * 180) / Math.PI;
        const d = Math.hypot(x, z);
        const k = d > ISLAND_RADIUS * 1.05 ? (ISLAND_RADIUS * 1.05) / d : 1;
        g.setAttribute("transform", `translate(${toMap(x * k).toFixed(1)} ${toMap(z * k).toFixed(1)}) rotate(${angle.toFixed(1)})`);
      },
    }));

    return (
      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <canvas ref={canvas} width={SIZE} height={SIZE} className="absolute inset-0 rounded-full opacity-90" aria-hidden />
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 overflow-visible" aria-hidden={!onCampClick}>
          {/* Anneaux holographiques */}
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R + 3} fill="none" stroke={accent} strokeOpacity="0.55" />
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R + 3} fill="none" stroke={accent} strokeOpacity="0.9" strokeDasharray="2 10" className="origin-center motion-safe:animate-[spin_24s_linear_infinite]" />
          {[0.33, 0.66].map((f) => (
            <circle key={f} cx={SIZE / 2} cy={SIZE / 2} r={R * f} fill="none" stroke="#ffffff" strokeOpacity="0.08" />
          ))}
          <polyline points={trail} fill="none" stroke={accent} strokeOpacity="0.8" strokeWidth="1.3" strokeLinejoin="round" />
          {camps.map((c, i) => (
            <circle
              key={c.th}
              cx={c.x}
              cy={c.y}
              r={c.th === 100 ? 3.6 : 2.8}
              fill={c.reached ? (c.th === 100 ? "#38ea9c" : accent) : "#0b1416"}
              stroke={c.th === 100 ? "#38ea9c" : accent}
              strokeWidth="1.2"
              className={onCampClick ? "cursor-pointer" : undefined}
              onClick={onCampClick ? () => onCampClick(i) : undefined}
            >
              <title>{`Camp ${c.th} %`}</title>
            </circle>
          ))}
          <circle cx={climber.x} cy={climber.y} r="3" fill="#ffffff" />
          <circle cx={climber.x} cy={climber.y} r="6" fill={accent} opacity="0.35" className="kdl-pulse" />
          {/* Champ de vision de la caméra */}
          <g ref={cone} transform={`translate(${SIZE - 8} ${SIZE - 8})`}>
            <path d="M0,0 L26,-11 A28,28 0 0 1 26,11 Z" fill="#ffffff" fillOpacity="0.14" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="0.8" />
            <circle r="3" fill="#ffffff" />
          </g>
        </svg>
      </div>
    );
  },
);
