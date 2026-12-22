/**
 * Terrain procédural des scènes d'ascension (CDCF §3 : montagne procédurale).
 * Pur calcul, sans Three.js : hauteur, chemin d'ascension, couleurs.
 * Le relief est « semé » par le nom du projet : chaque montagne est unique.
 */
import type { AscensionTheme } from "@/lib/types";

export const ISLAND_RADIUS = 5;

/** Graine stable à partir d'un texte (FNV-1a). */
export function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bruit de valeur 2D lissé + fBm, déterministes pour une graine donnée. */
export function createNoise(seed: number) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const hash = (x: number, y: number) => perm[(perm[x & 255] + y) & 255] / 255;

  const noise = (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  };

  const fbm = (x: number, y: number, octaves = 5) => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, y * freq);
      freq *= 2.03;
      amp *= 0.5;
    }
    return sum;
  };

  /** Crêtes : bruit « plié », donne des arêtes rocheuses. */
  const ridged = (x: number, y: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(noise(x * freq, y * freq));
      sum += amp * n * n;
      freq *= 2.1;
      amp *= 0.5;
    }
    return sum;
  };

  return { noise, fbm, ridged, rand };
}

export type Noise = ReturnType<typeof createNoise>;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export const CRATER_RADIUS = 0.8;

/** Hauteur du terrain en (x, z) pour un thème. */
export function heightAt(theme: AscensionTheme, n: Noise, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const edge = smoothstep(ISLAND_RADIUS, ISLAND_RADIUS - 1.2, r); // bord de l'île à plat

  if (theme === "mountain") {
    const peak = 3.6 * Math.exp(-(r * r) / (2 * 1.5 * 1.5));
    const massif = 1.3 * Math.exp(-(r * r) / (2 * 2.6 * 2.6)) * n.ridged(x * 0.42 + 3.1, z * 0.42 - 1.7);
    const hills = 0.35 * n.fbm(x * 0.5, z * 0.5);
    return Math.max(0, (peak + massif + hills + 0.15) * edge);
  }

  if (theme === "volcano") {
    const cone = 3.1 * Math.pow(Math.max(0, 1 - r / 4.4), 1.25);
    const rough = 0.22 * n.fbm(x * 0.8, z * 0.8) * (0.4 + 0.6 * (1 - r / ISLAND_RADIUS));
    let h = cone + rough + 0.12;
    if (r < CRATER_RADIUS) {
      const rim = 3.1 * Math.pow(1 - CRATER_RADIUS / 4.4, 1.25) + 0.12;
      h = rim - 0.85 * (1 - (r / CRATER_RADIUS) ** 2);
    }
    return Math.max(0, h * edge);
  }

  // rocket : plateau de lancement plat au centre, collines douces autour
  const hills = (0.3 + 0.35 * n.fbm(x * 0.45, z * 0.45)) * smoothstep(1.6, 3.2, r);
  return Math.max(0, (0.18 + hills) * edge);
}

export type Vec3 = [number, number, number];

/** Chemin d'ascension (t de 0 à 1) : spirale sur le relief, ou trajectoire de la fusée. */
export function pathPoints(theme: AscensionTheme, n: Noise, count = 160): Vec3[] {
  const pts: Vec3[] = [];
  const a0 = n.rand() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    if (theme === "rocket") {
      // décollage vertical puis inclinaison vers les étoiles
      const y = 1.4 + t * 6;
      const lean = t * t * 2.4;
      pts.push([Math.cos(a0) * lean, y, Math.sin(a0) * lean]);
      continue;
    }
    const endR = theme === "volcano" ? CRATER_RADIUS * 1.08 : 0.05;
    const r = endR + (4.1 - endR) * Math.pow(1 - t, 1.15);
    const a = a0 + t * Math.PI * 2 * 1.65;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    pts.push([x, heightAt(theme, n, x, z) + 0.07, z]);
  }
  return pts;
}

/** Point du chemin à la fraction t (interpolation linéaire). */
export function pointAt(pts: Vec3[], t: number): Vec3 {
  const f = Math.min(0.9999, Math.max(0, t)) * (pts.length - 1);
  const i = Math.floor(f);
  const k = f - i;
  const [a, b] = [pts[i], pts[i + 1] ?? pts[i]];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const v = parseInt(h.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const PALETTES = {
  mountain: {
    low: hex("#2f6b45"), // prairie
    mid: hex("#1d4d36"), // forêt
    rock: hex("#5d625f"), // roche claire
    strata: hex("#4a4744"), // strates plus sombres et plus chaudes
    dark: hex("#2b3133"), // parois raides
    top: hex("#eef6f7"), // neige (albédo 0,85 au plus)
  },
  volcano: {
    low: hex("#3a2c25"), // terre brûlée
    mid: hex("#2b211d"),
    rock: hex("#1f1917"), // basalte
    dark: hex("#140f0e"),
    ash: hex("#55504c"), // cendres près du sommet
    top: hex("#ff6a2b"),
  },
  rocket: {
    low: hex("#1f4a3c"),
    mid: hex("#2a5a46"),
    rock: hex("#3d4f50"),
    dark: hex("#1b2a2b"),
    apron: hex("#5f6a6e"), // béton de l'aire de lancement
    top: hex("#3c5a5e"),
  },
} satisfies Record<AscensionTheme, Record<string, RGB>>;

/** Couleur d'un sommet selon l'altitude, la pente et le thème (style low-poly). */
export function colorAt(
  theme: AscensionTheme,
  n: Noise,
  x: number,
  z: number,
  h: number,
  hn: number, // altitude normalisée : 0 = pied, 1 = point culminant de CE relief
  slopeUp: number, // composante Y de la normale : 1 = plat, 0 = vertical
): RGB {
  const jitter = 0.08 * n.noise(x * 3.1, z * 3.1);
  const r = Math.hypot(x, z);
  // Variation douce de luminosité : évite l'effet « plastique uniforme ».
  const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
  const vary = 1 + 0.6 * jitter;

  if (theme === "volcano") {
    const P = PALETTES.volcano;
    if (r < CRATER_RADIUS * 0.92) return mix(hex("#ff4d12"), hex("#ffb347"), 0.5 + jitter * 3);
    const rimGlow = smoothstep(CRATER_RADIUS * 1.7, CRATER_RADIUS, r);
    let c: RGB = h < 0.5 ? mix(P.low, P.mid, h / 0.5) : mix(P.mid, P.rock, smoothstep(0.5, 2.0, h));
    // Cendres claires sur les replats du haut, basalte sombre dans les pentes raides.
    c = mix(c, P.ash, smoothstep(0.55, 0.85, hn) * smoothstep(0.55, 0.8, slopeUp) * 0.7);
    c = mix(c, P.dark, smoothstep(0.75, 0.45, slopeUp));
    return shade(mix(c, hex("#8a2f14"), rimGlow * 0.8), vary);
  }

  if (theme === "rocket") {
    const P = PALETTES.rocket;
    let c: RGB = mix(P.low, P.mid, smoothstep(0, 0.6, h) + jitter);
    c = mix(c, P.rock, smoothstep(0.8, 0.5, slopeUp) * 0.6);
    // Aire de lancement en béton autour du pas de tir.
    return shade(mix(c, P.apron, smoothstep(1.9, 1.45, r)), vary);
  }

  // Montagne : prairie → forêt → roche striée → neiges éternelles
  const P = PALETTES.mountain;
  let c: RGB = mix(P.low, P.mid, smoothstep(0.04, 0.16, hn + jitter));
  const rock = mix(P.rock, P.strata, 0.5 + 0.5 * Math.sin(h * 9 + n.noise(x * 0.8, z * 0.8) * 2.5));
  c = mix(c, rock, smoothstep(0.34 + jitter, 0.5 + jitter, hn));
  c = mix(c, P.dark, smoothstep(0.72, 0.42, slopeUp) * 0.7);
  const snowLine = 0.64 + jitter * 1.5;
  const snow = smoothstep(snowLine, snowLine + 0.07, hn) * smoothstep(0.42, 0.62, slopeUp);
  c = mix(c, P.top, snow);
  return snow > 0.5 ? c : shade(c, vary);
}

/**
 * Emplacements des sapins : dans la bande de forêt (pied de la montagne),
 * sur les pentes douces, loin du sentier. Déterministe pour une graine.
 */
export function treeSpots(n: Noise, count: number, path: Vec3[]): { x: number; y: number; z: number; s: number; rot: number }[] {
  const out: { x: number; y: number; z: number; s: number; rot: number }[] = [];
  if (count <= 0) return out;
  const rand = createNoise(0x7ee5 ^ Math.floor(n.noise(1.7, 2.3) * 1e6)).rand;
  const peak = heightAt("mountain", n, 0, 0) || 1;
  for (let tries = 0; tries < count * 12 && out.length < count; tries++) {
    const a = rand() * Math.PI * 2;
    const r = 1.6 + rand() * (ISLAND_RADIUS - 2.1);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt("mountain", n, x, z);
    const hn = y / peak;
    if (hn < 0.05 || hn > 0.36) continue;
    // Pente : différence de hauteur sur un petit pas.
    const dx = heightAt("mountain", n, x + 0.08, z) - y;
    const dz = heightAt("mountain", n, x, z + 0.08) - y;
    if (Math.hypot(dx, dz) / 0.08 > 0.9) continue;
    // Bosquets : le bruit décide où la forêt est dense.
    if (n.fbm(x * 0.9 + 11, z * 0.9 - 4, 3) < -0.05) continue;
    if (path.some((p) => (p[0] - x) ** 2 + (p[2] - z) ** 2 < 0.06)) continue;
    out.push({ x, y, z, s: 0.75 + rand() * 0.55, rot: rand() * Math.PI * 2 });
  }
  return out;
}

/**
 * Coulées de lave : elles partent du bord du cratère et descendent la pente
 * en serpentant. Chaque coulée est une liste de points posés sur le relief.
 */
export function lavaFlows(n: Noise, count: number, path: Vec3[]): Vec3[][] {
  const flows: Vec3[][] = [];
  const a0 = n.noise(4.2, -1.3) * Math.PI;
  for (let f = 0; f < count; f++) {
    let a = a0 + (f / count) * Math.PI * 2 + n.noise(f * 3.3, 0.5) * 0.6;
    // Évite le sentier au départ : on décale la coulée si elle le croise.
    const startClash = path.some((p) => {
      const r = Math.hypot(p[0], p[2]);
      return r < CRATER_RADIUS * 1.6 && Math.abs(Math.atan2(p[2], p[0]) - a) < 0.35;
    });
    if (startClash) a += 0.7;
    const pts: Vec3[] = [];
    const steps = 28;
    const length = 1.6 + 0.9 * ((n.noise(f * 1.9, 7.1) + 1) / 2);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = CRATER_RADIUS * 0.98 + t * length;
      const wiggle = 0.25 * n.noise(f * 5.1, t * 3.4) * t;
      const x = Math.cos(a + wiggle) * r;
      const z = Math.sin(a + wiggle) * r;
      pts.push([x, heightAt("volcano", n, x, z) + 0.025, z]);
    }
    flows.push(pts);
  }
  return flows;
}
