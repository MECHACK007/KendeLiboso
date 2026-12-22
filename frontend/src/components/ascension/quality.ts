/**
 * Garde de qualité de la scène 3D (version stable : au moins 30 images par
 * seconde sur mobile). Pur calcul, sans Three.js : testable avec node --test.
 *
 * Trois niveaux : « high » (ordinateur), « medium » (bon téléphone, tablette),
 * « low » (téléphone modeste). Le niveau de départ vient de l'appareil ; il
 * baisse ensuite tout seul si la scène rame (PerformanceMonitor), et la page
 * Montagne bascule sur le dessin 2D si même « low » ne tient pas.
 */

export type QualityTier = "high" | "medium" | "low";

export const TIER_ORDER: QualityTier[] = ["low", "medium", "high"];

export interface QualitySettings {
  /** Plafond du rapport de pixels (devicePixelRatio). */
  dprMax: number;
  /** Subdivisions de la grille du relief (par côté). */
  terrainSegments: number;
  /** Ombres portées (soleil) : seulement sur ordinateur. */
  shadows: boolean;
  /** Résolution de la carte d'environnement (reflets), rendue une seule fois. */
  envResolution: number;
  stars: number;
  /** Sapins de la montagne (instanciés). */
  trees: number;
  /** Braises du cratère. */
  embers: number;
  /** Bouffées de fumée du volcan. */
  smoke: number;
  /** Segments du chemin d'ascension. */
  pathSegments: number;
  /** Segments autour des pièces rondes (fusée, bases). */
  radial: number;
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: { dprMax: 2, terrainSegments: 160, shadows: true, envResolution: 128, stars: 1800, trees: 140, embers: 180, smoke: 10, pathSegments: 360, radial: 48 },
  medium: { dprMax: 1.5, terrainSegments: 112, shadows: false, envResolution: 64, stars: 1000, trees: 80, embers: 110, smoke: 7, pathSegments: 240, radial: 32 },
  low: { dprMax: 1.25, terrainSegments: 80, shadows: false, envResolution: 32, stars: 500, trees: 40, embers: 60, smoke: 4, pathSegments: 160, radial: 20 },
};

export interface DeviceInfo {
  /** Largeur de la fenêtre en pixels CSS. */
  width: number;
  devicePixelRatio: number;
  /** navigator.hardwareConcurrency (0 si inconnu). */
  cores: number;
  /** navigator.deviceMemory en Go (0 si inconnu : Safari, Firefox). */
  memory: number;
  /** Écran tactile principal (pointer: coarse). */
  touch: boolean;
}

/** Niveau de départ selon l'appareil. Prudent : en cas de doute, on descend. */
export function initialTier(d: DeviceInfo): QualityTier {
  const weakCpu = d.cores > 0 && d.cores <= 4;
  const weakMemory = d.memory > 0 && d.memory <= 3;
  const phone = d.touch && d.width < 820;
  if (weakMemory || (phone && weakCpu)) return "low";
  if (phone || d.touch || weakCpu) return "medium";
  return "high";
}

export function lowerTier(t: QualityTier): QualityTier | null {
  const i = TIER_ORDER.indexOf(t);
  return i > 0 ? TIER_ORDER[i - 1] : null;
}

export function higherTier(t: QualityTier, ceiling: QualityTier): QualityTier {
  const i = Math.min(TIER_ORDER.indexOf(t) + 1, TIER_ORDER.indexOf(ceiling));
  return TIER_ORDER[i];
}

/**
 * Seuils du moniteur d'images : sous 30 i/s on baisse, au-dessus de 55 on peut
 * remonter (sans dépasser le niveau de départ de l'appareil).
 */
export const FPS_BOUNDS: [number, number] = [30, 55];

/** Rapport de pixels effectif : celui de l'écran, plafonné par le niveau. */
export function dprFor(tier: QualityTier, devicePixelRatio: number): number {
  return Math.max(1, Math.min(devicePixelRatio || 1, QUALITY[tier].dprMax));
}

/** Lecture de l'appareil dans le navigateur (valeurs neutres côté serveur). */
export function readDevice(): DeviceInfo {
  if (typeof window === "undefined") return { width: 1280, devicePixelRatio: 1, cores: 0, memory: 0, touch: false };
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    width: window.innerWidth,
    devicePixelRatio: window.devicePixelRatio || 1,
    cores: nav.hardwareConcurrency ?? 0,
    memory: nav.deviceMemory ?? 0,
    touch: window.matchMedia?.("(pointer: coarse)").matches ?? false,
  };
}
