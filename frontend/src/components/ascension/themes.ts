/**
 * Thèmes visuels d'ascension (CDCF §5.2 : ascensionTheme).
 * Sans Three.js : utilisable par le formulaire sans charger la 3D.
 */
import type { AscensionTheme } from "@/lib/types";

export interface ThemeInfo {
  label: string;
  tagline: string;
  /** Noms proposés pour les camps de base à 25 / 50 / 75 / 100 %. */
  camps: [string, string, string, string];
  accent: string;
  /** Fond CSS derrière le canvas (le brouillard 3D s'y fond). */
  background: string;
}

export const THEMES: Record<AscensionTheme, ThemeInfo> = {
  mountain: {
    label: "Montagne",
    tagline: "L'ascension classique, des forêts aux neiges éternelles.",
    camps: ["Camp de base", "Camp des glaciers", "Arête finale", "Sommet"],
    accent: "#1ae4e4",
    background: "radial-gradient(ellipse 80% 70% at 50% 45%, #1b3a40 0%, #0f1c20 55%, #0a1316 100%)",
  },
  volcano: {
    label: "Volcan",
    tagline: "Pour les projets brûlants : jusqu'au cœur du cratère.",
    camps: ["Pied du volcan", "Coulées de lave", "Bord du cratère", "Cœur du cratère"],
    accent: "#ff7a35",
    background: "radial-gradient(ellipse 80% 70% at 50% 45%, #3a1a12 0%, #1b0f0c 55%, #0f0807 100%)",
  },
  rocket: {
    label: "Fusée",
    tagline: "Décoller, passer les orbites, viser les étoiles.",
    camps: ["Pas de tir", "Décollage", "Orbite", "Les étoiles"],
    accent: "#7aa2ff",
    background: "radial-gradient(ellipse 80% 70% at 50% 40%, #16224a 0%, #080d18 55%, #04060c 100%)",
  },
};

export const THEME_ORDER: AscensionTheme[] = ["mountain", "volcano", "rocket"];

export const CAMP_THRESHOLDS = [25, 50, 75, 100] as const;
