/**
 * Silhouette 2D d'une montagne (cartes « Mes montagnes », repli sans WebGL).
 * Coupe du même relief que la scène 3D (terrain.ts) : une carte ressemble
 * à sa montagne. Pur calcul : renvoie des chemins SVG et des points.
 */
import type { AscensionTheme } from "@/lib/types";
import { ISLAND_RADIUS, createNoise, heightAt, seedFrom, type Noise } from "./terrain";

export const ART_W = 320;
export const ART_H = 150;
const GROUND = 138; // ligne d'horizon (y SVG)
const SPAN = ISLAND_RADIUS + 0.3;

export interface Pt {
  x: number;
  y: number;
}

export interface Silhouette {
  /** Crêtes du fond vers l'avant : chemins fermés. */
  ridges: string[];
  /** Crête avant (pour la neige et le dégradé). */
  front: string;
  /** Chemin d'ascension, du pied au sommet. */
  trail: Pt[];
  /** Ligne de neige (y SVG), montagne uniquement. */
  snowLine: number;
  summit: Pt;
  stars: (Pt & { r: number; o: number })[];
}

/** Même graine que la scène 3D de création (thème + nom du projet). */
export function noiseFor(theme: AscensionTheme, seedText: string): Noise {
  return createNoise(seedFrom(`${theme}:${seedText || "kendeliboso"}`));
}

export function buildSilhouette(theme: AscensionTheme, seedText: string): Silhouette {
  const n = noiseFor(theme, seedText);
  const steps = 72;

  const profile = (z: number, shift: number) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const x = -SPAN + (2 * SPAN * i) / steps;
      return { x, h: heightAt(theme, n, x + shift, z) };
    });

  const front = profile(0, 0);
  const maxH = Math.max(...front.map((p) => p.h), 0.5);
  // La fusée garde un sol bas : la place au-dessus est pour la trajectoire.
  const scale = theme === "rocket" ? 26 : (GROUND - 24) / maxH;

  const toPt = (x: number, h: number, sx = 1, lift = 0): Pt => ({
    x: ART_W / 2 + (x / SPAN) * (ART_W / 2) * sx,
    y: GROUND - h * scale - lift,
  });

  const closed = (pts: Pt[]) =>
    `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}L${ART_W},${ART_H}L0,${ART_H}Z`;

  // Arrière-plans : coupes décalées, un peu étirées et surélevées (profondeur).
  const back = profile(-2.4, 1.3).map((p) => toPt(p.x, p.h * 0.75, 1.25, 10));
  const mid = profile(-1.2, -0.9).map((p) => toPt(p.x, p.h * 0.88, 1.12, 4));
  const frontPts = front.map((p) => toPt(p.x, p.h));

  // Sommet : le point le plus haut de la crête avant.
  let top = 0;
  front.forEach((p, i) => {
    if (p.h > front[top].h) top = i;
  });

  let trail: Pt[];
  if (theme === "rocket") {
    // Trajectoire : du pas de tir (centre) vers le coin supérieur droit.
    const pad = toPt(0, heightAt(theme, n, 0, 0));
    const lean = n.rand() > 0.5 ? 1 : -1;
    const end = { x: ART_W / 2 + lean * 104, y: 40 }; // sous les pastilles du haut
    trail = Array.from({ length: 40 }, (_, i) => {
      const t = i / 39;
      return { x: pad.x + (end.x - pad.x) * t * t, y: pad.y - 12 + (end.y - pad.y + 12) * t };
    });
  } else {
    // Sentier : on part du pied opposé au sommet et on suit la crête, juste dessous.
    const fromLeft = front[top].x > -1.5;
    const start = fromLeft ? Math.round(steps * 0.09) : Math.round(steps * 0.91);
    const dir = fromLeft ? 1 : -1;
    trail = [];
    for (let i = start; dir > 0 ? i <= top : i >= top; i += dir) {
      const p = frontPts[i];
      const inset = i === top ? 0 : 3.5;
      trail.push({ x: p.x, y: p.y + inset });
    }
  }

  const stars = Array.from({ length: theme === "rocket" ? 26 : 14 }, () => ({
    x: n.rand() * ART_W,
    y: n.rand() * (theme === "rocket" ? 110 : 60),
    r: 0.4 + n.rand() * 0.9,
    o: 0.25 + n.rand() * 0.6,
  }));

  return {
    ridges: [closed(back), closed(mid), closed(frontPts)],
    front: closed(frontPts),
    trail,
    snowLine: GROUND - maxH * scale * 0.64,
    summit: trail[trail.length - 1],
    stars,
  };
}

/** Point à la fraction t (0–1) de la longueur d'une polyligne, et sa direction. */
export function alongPolyline(pts: Pt[], t: number): Pt & { angle: number } {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    seg.push(d);
    total += d;
  }
  let left = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const k = seg[i] ? Math.min(1, left / seg[i]) : 0;
      const a = pts[i];
      const b = pts[i + 1];
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    left -= seg[i];
  }
  const last = pts[pts.length - 1];
  return { ...last, angle: 0 };
}

/** Partie de la polyligne parcourue jusqu'à t. */
export function polylineUntil(pts: Pt[], t: number): Pt[] {
  if (t <= 0) return [pts[0]];
  const end = alongPolyline(pts, t);
  const out: Pt[] = [pts[0]];
  let acc = 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc >= t * total) break;
    out.push(pts[i]);
  }
  out.push(end);
  return out;
}

export const toPath = (pts: Pt[]) => `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}`;
