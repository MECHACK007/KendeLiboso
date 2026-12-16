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
  mountain: { low: hex("#174a3e"), mid: hex("#1e5a47"), rock: hex("#4a585c"), dark: hex("#2a3639"), top: hex("#f2fbfb") },
  volcano: { low: hex("#2b211d"), mid: hex("#3a2a24"), rock: hex("#231a18"), dark: hex("#150f0e"), top: hex("#ff6a2b") },
  rocket: { low: hex("#13282b"), mid: hex("#1b383a"), rock: hex("#2a4447"), dark: hex("#0f1e20"), top: hex("#3c5a5e") },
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
  const P = PALETTES[theme];
  const jitter = 0.08 * n.noise(x * 3.1, z * 3.1);
  const r = Math.hypot(x, z);

  if (theme === "volcano") {
    if (r < CRATER_RADIUS * 0.92) return mix(hex("#ff4d12"), hex("#ffb347"), 0.5 + jitter * 3);
    const rimGlow = smoothstep(CRATER_RADIUS * 1.9, CRATER_RADIUS, r);
    const base = h < 0.5 ? mix(P.low, P.mid, h / 0.5) : mix(P.mid, P.rock, smoothstep(0.5, 2.2, h));
    const steep = mix(base, P.dark, smoothstep(0.75, 0.45, slopeUp));
    return mix(steep, hex("#8a2f14"), rimGlow * 0.85);
  }

  if (theme === "rocket") {
    const c = mix(P.low, P.mid, smoothstep(0, 0.6, h));
    return mix(c, P.rock, smoothstep(0.8, 0.5, slopeUp) * 0.6);
  }

  // Montagne : prairie → forêt → roche → neiges éternelles
  let c: RGB = mix(P.low, P.mid, smoothstep(0, 0.12, hn));
  c = mix(c, P.rock, smoothstep(0.36 + jitter, 0.52 + jitter, hn));
  c = mix(c, P.dark, smoothstep(0.72, 0.42, slopeUp) * 0.75);
  const snowLine = 0.64 + jitter * 1.5;
  const snow = smoothstep(snowLine, snowLine + 0.07, hn) * smoothstep(0.42, 0.62, slopeUp);
  c = mix(c, P.top, snow);
  return mix(c, [c[0] * 1.15, c[1] * 1.15, c[2] * 1.15], jitter + 0.08);
}
