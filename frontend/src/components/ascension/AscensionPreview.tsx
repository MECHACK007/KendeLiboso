"use client";

/**
 * Aperçu 3D d'une montagne (React Three Fiber) — CDCF §3.
 * Île flottante low-poly, chemin d'ascension lumineux, camps de base,
 * grimpeur animé. Thèmes : montagne, volcan, fusée.
 * Chargé uniquement dans le navigateur (next/dynamic, ssr: false).
 *
 * Les étiquettes des camps sont de simples éléments HTML posés sur le
 * canvas et repositionnés à chaque image (projection 3D → écran) : pas de
 * racine React imbriquée, donc rien à démonter quand la scène change.
 */
import { Environment, Lightformer, OrbitControls, PerformanceMonitor, Stars } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { AscensionTheme, CameraMode } from "@/lib/types";
import {
  CRATER_RADIUS,
  ISLAND_RADIUS,
  colorAt,
  createNoise,
  heightAt,
  lavaFlows,
  pathPoints,
  pointAt,
  seedFrom,
  treeSpots,
  type Noise,
  type Vec3,
} from "./terrain";
import {
  FPS_BOUNDS,
  QUALITY,
  dprFor,
  higherTier,
  initialTier,
  lowerTier,
  readDevice,
  type QualitySettings,
  type QualityTier,
} from "./quality";

export interface PreviewCamp {
  name: string;
  threshold: number;
}

interface Props {
  theme: AscensionTheme;
  /** Texte qui sème le relief (le nom du projet). */
  seedText: string;
  projectName: string;
  camps: PreviewCamp[];
  /** Camp mis en avant (champ en cours d'édition). */
  activeCamp: number | null;
  reduceMotion: boolean;
  /**
   * Avancement réel du projet (0–100). Absent : le grimpeur parcourt le
   * chemin en boucle (aperçu de création). Présent : il se tient à la
   * progression et les camps franchis s'allument.
   */
  progress?: number;
  /**
   * Page Montagne : mode de caméra piloté (CDCF §3). Absent : cadrage libre
   * de l'aperçu de création.
   */
  mode?: CameraMode;
  /** Vol vers un camp ; key change à chaque demande, même pour le même camp. */
  focus?: { camp: number; key: number } | null;
  /** Clic sur l'étiquette d'un camp. */
  onCampClick?: (index: number) => void;
  /** Position de la caméra à chaque image (mini-carte). */
  onFrame?: (camera: { x: number; z: number; tx: number; tz: number }) => void;
  /** L'utilisateur a repris la main (glisser) : on quitte le suivi automatique. */
  onUserControl?: () => void;
  /**
   * La scène reste sous 30 images par seconde même au niveau le plus léger :
   * la page peut basculer sur le dessin 2D (MountainArt).
   */
  onLowPerformance?: () => void;
  /**
   * Bandes du canvas couvertes par l'interface (pixels CSS), sur téléphone :
   * la scène est cadrée et centrée dans la zone libre entre les deux.
   */
  insets?: { top: number; bottom: number };
}

type LabelRefs = RefObject<(HTMLDivElement | null)[]>;
type Insets = { top: number; bottom: number };
const NO_INSETS: Insets = { top: 0, bottom: 0 };

/**
 * Encombrement de chaque décor vu de face (unités) : demi-largeur de l'île et
 * demi-hauteur de ce qui doit rester visible (sommet, trajectoire de la fusée).
 */
const EXTENT: Record<AscensionTheme, { half: number; tall: number }> = {
  mountain: { half: 5.3, tall: 3.4 },
  volcano: { half: 5.3, tall: 3.1 },
  rocket: { half: 5.3, tall: 4.6 },
};

/**
 * Recul de la caméra sur un écran vertical : coefficient (≥ 1) appliqué aux
 * distances du cadrage d'origine, pensé pour un écran large, pour que l'île
 * tienne en largeur et en hauteur dans la zone libre du canvas.
 */
function fitFactor(theme: AscensionTheme, fov: number, width: number, height: number, insets: Insets, baseDistance: number) {
  if (width >= height || height <= 0) return 1;
  const free = Math.max(120, height - insets.top - insets.bottom);
  const t = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const halfH = Math.atan((t * width) / height);
  const halfV = Math.atan((t * free) / height);
  const { half, tall } = EXTENT[theme];
  const need = Math.max(half / Math.tan(halfH) + half * 0.35, tall / Math.tan(halfV) + half * 0.35);
  return Math.round(Math.max(1, need / baseDistance) * 100) / 100;
}

/**
 * Hauteur de la vue Satellite (21 sur écran large) : l'île, vue du dessus,
 * doit tenir dans la plus petite dimension de la zone libre.
 */
function overheadHeight(fov: number, width: number, height: number, insets: Insets) {
  if (height <= 0) return 21;
  const free = Math.max(120, height - insets.top - insets.bottom);
  const t = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const half = Math.atan((t * Math.min(width, free)) / height);
  return Math.max(21, Math.round((ISLAND_RADIUS * 1.08) / Math.tan(half) + 0.6));
}

/** Champ de vision : 38° partout ; un peu plus ouvert en portrait, sans déformer. */
const fovFor = (aspect: number) => (aspect < 1 ? 42 : 38);

/**
 * Éclairage (skill rendu-3d) : un soleil dominant placé de côté (environ 60°
 * de l'axe de la caméra, en hauteur) pour donner du volume, un remplissage
 * faible (ciel + reflets d'environnement) et un contre-jour froid ou chaud
 * qui détache la silhouette du fond.
 */
const SCENE: Record<
  AscensionTheme,
  {
    camera: Vec3;
    target: Vec3;
    fog: string;
    sun: string;
    sunIntensity: number;
    rim: string;
    rimIntensity: number;
    sky: string;
    ground: string;
    /** Couleur de fond des reflets (environnement). */
    env: string;
    accent: string;
    accent2: string;
  }
> = {
  mountain: { camera: [10.8, 6.4, 10.8], target: [0, 1.7, 0], fog: "#0f1c20", sun: "#fff1dc", sunIntensity: 2.6, rim: "#6fd6e6", rimIntensity: 1.3, sky: "#cdeeff", ground: "#10241f", env: "#16292c", accent: "#1ae4e4", accent2: "#38ea9c" },
  volcano: { camera: [10.6, 6.2, 10.6], target: [0, 1.3, 0], fog: "#1b0f0c", sun: "#ffd2b0", sunIntensity: 2.1, rim: "#ff6a2b", rimIntensity: 1.6, sky: "#ffb595", ground: "#1d0e0a", env: "#2a1611", accent: "#ff7a35", accent2: "#ffc247" },
  rocket: { camera: [13.5, 6.2, 13.5], target: [0, 3.4, 0], fog: "#080d18", sun: "#e6edff", sunIntensity: 2.5, rim: "#7aa2ff", rimIntensity: 1.4, sky: "#a9bcff", ground: "#0a1420", env: "#141c33", accent: "#7aa2ff", accent2: "#1ae4e4" },
};

/** Soleil : de côté par rapport à la caméra (azimut 45°), haut dans le ciel. */
const SUN_POSITION: Vec3 = [9, 10, -3.5];

const SUMMIT_COLOR = "#38ea9c";

export default function AscensionPreview({
  theme,
  seedText,
  projectName,
  camps,
  activeCamp,
  reduceMotion,
  progress,
  mode,
  focus = null,
  onCampClick,
  onFrame,
  onUserControl,
  onLowPerformance,
  insets = NO_INSETS,
}: Props) {
  const s = SCENE[theme];
  // Garde de qualité : niveau de départ selon l'appareil (plafond), puis
  // ajusté selon les images par seconde mesurées.
  const [device] = useState(readDevice);
  const ceiling = useMemo(() => initialTier(device), [device]);
  const [tier, setTier] = useState<QualityTier>(ceiling);
  const q = QUALITY[tier];
  // Ombres et reflets suivent le plafond : on ne recompile pas les matériaux en cours de route.
  const base = QUALITY[ceiling];
  const lowStreak = useRef(0);
  const onDecline = useCallback(() => {
    const next = lowerTier(tier);
    if (next) {
      setTier(next);
      return;
    }
    lowStreak.current += 1;
    if (lowStreak.current >= 2) onLowPerformance?.();
  }, [tier, onLowPerformance]);
  const onIncline = useCallback(() => {
    lowStreak.current = 0;
    setTier((t) => higherTier(t, ceiling));
  }, [ceiling]);
  const noise = useMemo(() => createNoise(seedFrom(`${theme}:${seedText || "kendeliboso"}`)), [theme, seedText]);
  const path = useMemo(() => pathPoints(theme, noise), [theme, noise]);
  const labels = useRef<(HTMLDivElement | null)[]>([]);

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: s.camera, fov: 38, near: 0.1, far: 200 }}
        dpr={dprFor(tier, device.devicePixelRatio)}
        shadows={base.shadows ? "percentage" : false}
        gl={{ antialias: tier !== "low", alpha: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.05 }}
        frameloop={reduceMotion ? "demand" : "always"}
        aria-label={`Aperçu 3D de la montagne « ${projectName || "Nouvelle montagne"} »`}
        role="img"
      >
        <fog attach="fog" args={[s.fog, 16, 34]} />
        <FogFollow />
        <PerformanceMonitor bounds={() => FPS_BOUNDS} ms={400} iterations={8} flipflops={4} onDecline={onDecline} onIncline={onIncline} />
        <Framing theme={theme} insets={insets}>
          {(fit, overhead) =>
            mode ? (
              <CameraDirector
                mode={mode}
                focus={focus}
                camps={camps}
                path={path}
                progress={progress ?? 0}
                home={s.camera}
                homeTarget={s.target}
                fit={fit}
                overhead={overhead}
                reduceMotion={reduceMotion}
                onFrame={onFrame}
                onUserControl={onUserControl}
              />
            ) : (
              <CameraRig position={s.camera} target={s.target} fit={fit} reduceMotion={reduceMotion} />
            )
          }
        </Framing>
        <hemisphereLight args={[s.sky, s.ground, 0.32]} />
        <Sun color={s.sun} intensity={s.sunIntensity} shadows={base.shadows && tier === "high"} />
        <directionalLight position={[-7, 3.5, -6]} intensity={s.rimIntensity} color={s.rim} />
        <SceneEnvironment theme={theme} resolution={base.envResolution} />
        <Stars radius={60} depth={30} count={theme === "rocket" ? q.stars * 2 : q.stars} factor={3} saturation={0} fade speed={reduceMotion ? 0 : 0.6} />
        <World
          theme={theme}
          noise={noise}
          path={path}
          camps={camps}
          activeCamp={activeCamp}
          reduceMotion={reduceMotion}
          labels={labels}
          insets={insets}
          progress={progress}
          quality={q}
          shadows={base.shadows}
        />
        <HoloRings color={s.accent} reduceMotion={reduceMotion} />
        <OrbitControls
          makeDefault
          target={s.target}
          autoRotate={!reduceMotion && (!mode || ((mode === "orbital" || mode === "satellite") && !focus))}
          autoRotateSpeed={mode === "satellite" ? 0.25 : 0.45}
          enablePan={false}
          enableDamping
          minDistance={mode ? 1.4 : 8}
          maxDistance={mode ? 42 : 36}
          maxPolarAngle={Math.PI * 0.48}
        />
      </Canvas>

      {/* Étiquettes des camps, positionnées par World à chaque image */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {camps.map((camp, i) => {
          const summit = camp.threshold === 100;
          const active = activeCamp === i;
          const reached = progress !== undefined && progress >= camp.threshold;
          return (
            <div
              key={camp.threshold}
              ref={(el) => {
                labels.current[i] = el;
              }}
              className="absolute left-0 top-0 opacity-0 transition-opacity duration-300 will-change-transform"
              style={{ transformOrigin: "0 0" }}
            >
              <div
                onClick={onCampClick ? () => onCampClick(i) : undefined}
                className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs shadow-lg backdrop-blur-md transition-colors ${
                  onCampClick ? "pointer-events-auto cursor-pointer hover:border-white/50 " : ""
                }${
                  active
                    ? "border-white/60 bg-black/75 text-white"
                    : summit
                      ? "border-emerald/60 bg-black/55 text-white"
                      : "border-white/15 bg-black/45 text-white/85"
                }`}
              >
                <span className="mr-1.5 font-semibold" style={{ color: summit ? SUMMIT_COLOR : s.accent }}>
                  {reached ? "✓" : `${camp.threshold}%`}
                </span>
                <span className={summit ? "font-semibold" : ""}>{summit && projectName ? projectName : camp.name}</span>
                {summit && projectName && <span className="ml-1.5 text-white/55">· {camp.name}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Cadrage selon la forme du canvas (écran vertical surtout) :
 * - champ de vision modéré (pas de grand-angle qui déforme l'île) ;
 * - recul de la caméra (fit) pour que l'île tienne dans la zone libre ;
 * - décalage de l'image (setViewOffset) pour centrer la scène entre les
 *   bandes couvertes par l'interface, sans bouger la caméra ni la cible.
 *   Les étiquettes suivent : la projection tient compte du décalage.
 */
function Framing({ theme, insets, children }: { theme: AscensionTheme; insets: Insets; children: (fit: number, overhead: number) => ReactNode }) {
  const get = useThree((st) => st.get);
  const width = useThree((st) => st.size.width);
  const height = useThree((st) => st.size.height);
  const aspect = width / Math.max(1, height);
  const fov = fovFor(aspect);
  const s = SCENE[theme];
  const base = Math.hypot(s.camera[0] - s.target[0], s.camera[1] - s.target[1], s.camera[2] - s.target[2]);
  const portrait = aspect < 1;
  const top = portrait ? insets.top : 0;
  const bottom = portrait ? insets.bottom : 0;
  const fit = fitFactor(theme, fov, width, height, { top, bottom }, base);
  const overhead = overheadHeight(fov, width, height, { top, bottom });
  const shift = useRef(0);
  const goal = (top - bottom) / 2;

  useEffect(() => {
    const camera = get().camera as THREE.PerspectiveCamera;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    get().invalidate();
  }, [get, fov]);

  useFrame(({ camera, invalidate }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    shift.current += (goal - shift.current) * (1 - Math.exp(-dt * 6));
    if (Math.abs(goal - shift.current) < 0.5) shift.current = goal;
    const want = Math.abs(shift.current) < 0.01 ? null : shift.current;
    const view = cam.view?.enabled ? cam.view : null;
    if (want === null) {
      if (view) cam.clearViewOffset();
    } else if (!view || view.fullWidth !== width || view.fullHeight !== height || Math.abs(view.offsetY + want) > 0.01) {
      cam.setViewOffset(width, height, 0, -want, width, height);
    }
    if (shift.current !== goal) invalidate();
  });

  return <>{children(fit, overhead)}</>;
}

/**
 * Brouillard calé sur la distance de la caméra à sa cible : la scène ne se
 * noie pas quand la caméra recule (écran vertical), et l'arrière-plan lointain
 * se fond toujours dans le fond.
 */
function FogFollow() {
  const controls = useThree((st) => st.controls) as OrbitControlsImpl | null;
  useFrame(({ camera, scene }) => {
    const fog = scene.fog as THREE.Fog | null;
    if (!fog) return;
    const d = controls ? camera.position.distanceTo(controls.target) : camera.position.length();
    fog.near = Math.max(6, d);
    fog.far = fog.near + 18;
  });
  return null;
}

/** Soleil principal ; ses ombres sont cadrées serrées sur l'île (ordinateur seulement). */
function Sun({ color, intensity, shadows }: { color: string; intensity: number; shadows: boolean }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const light = ref.current;
    if (!light) return;
    const c = light.shadow.camera;
    c.left = c.bottom = -ISLAND_RADIUS - 0.8;
    c.right = c.top = ISLAND_RADIUS + 0.8;
    c.near = 2;
    c.far = 30;
    c.updateProjectionMatrix();
    light.shadow.needsUpdate = true;
  }, [shadows]);
  return (
    <directionalLight
      ref={ref}
      position={SUN_POSITION}
      intensity={intensity}
      color={color}
      castShadow={shadows}
      shadow-mapSize={[1024, 1024]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-radius={3}
    />
  );
}

/**
 * Reflets : petit studio de panneaux lumineux rendu UNE seule fois (frames=1),
 * sans fichier HDRI ni téléchargement. Sans lui, le métal de la fusée paraît
 * noir et le reste terne.
 */
function SceneEnvironment({ theme, resolution }: { theme: AscensionTheme; resolution: number }) {
  const s = SCENE[theme];
  return (
    <Environment key={theme} frames={1} resolution={resolution} environmentIntensity={0.45}>
      <color attach="background" args={[s.env]} />
      <Lightformer form="rect" intensity={4} color={s.sun} position={[SUN_POSITION[0], SUN_POSITION[1], SUN_POSITION[2]]} scale={[6, 6, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={1.6} color={s.sky} position={[0, 9, 0]} scale={[10, 10, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={2.2} color={s.rim} position={[-8, 3, -6]} scale={[2, 7, 1]} target={[0, 0, 0]} />
      <Lightformer form="circle" intensity={0.5} color={s.ground} position={[0, -6, 0]} scale={[14, 14, 1]} target={[0, 0, 0]} />
    </Environment>
  );
}

/** Changement de thème : la caméra glisse vers le cadrage du nouveau décor. */
function CameraRig({ position, target, fit, reduceMotion }: { position: Vec3; target: Vec3; fit: number; reduceMotion: boolean }) {
  const get = useThree((st) => st.get);
  const flying = useRef(false);
  // Écran vertical : même direction, plus de recul (fit).
  const goal = useMemo(() => {
    const t = new THREE.Vector3(...target);
    return new THREE.Vector3(...position).sub(t).multiplyScalar(fit).add(t);
  }, [position, target, fit]);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      // Cadrage initial : celui de <Canvas camera>, reculé d'emblée si besoin.
      get().camera.position.copy(goal);
      get().invalidate();
      return;
    }
    if (reduceMotion) {
      get().camera.position.copy(goal);
      get().invalidate();
    } else {
      flying.current = true;
    }
  }, [goal, reduceMotion, get]);

  useFrame(({ camera }, dt) => {
    if (!flying.current) return;
    camera.position.lerp(goal, 1 - Math.exp(-dt * 3));
    if (camera.position.distanceTo(goal) < 0.05) flying.current = false;
  });
  return null;
}

/**
 * Caméra de la page Montagne (CDCF §3) :
 * - Satellite : vue du dessus, toute l'île ;
 * - Orbitale : tour lent autour de la montagne ;
 * - Ascension : la caméra remonte le sentier jusqu'à la progression actuelle ;
 * - Macro : gros plan sur le grimpeur.
 * Un camp demandé (focus) déclenche un vol vers lui. Dès que l'utilisateur
 * fait glisser la vue, le vol s'arrête et OrbitControls reprend la main.
 */
function CameraDirector({
  mode,
  focus,
  camps,
  path,
  progress,
  home,
  homeTarget,
  fit,
  overhead,
  reduceMotion,
  onFrame,
  onUserControl,
}: {
  mode: CameraMode;
  focus: { camp: number; key: number } | null;
  camps: PreviewCamp[];
  path: Vec3[];
  progress: number;
  home: Vec3;
  homeTarget: Vec3;
  /** Recul supplémentaire sur écran vertical (1 = cadrage d'origine). */
  fit: number;
  /** Hauteur de la vue Satellite. */
  overhead: number;
  reduceMotion: boolean;
  onFrame?: Props["onFrame"];
  onUserControl?: () => void;
}) {
  const get = useThree((st) => st.get);
  const controls = useThree((st) => st.controls) as OrbitControlsImpl | null;
  const flying = useRef(false);
  const ascent = useRef(0);
  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalTarget = useMemo(() => new THREE.Vector3(), []);
  const out = useMemo(() => new THREE.Vector3(), []);

  /** Cadrage « près d'un point du sentier » : en retrait vers l'extérieur et au-dessus. */
  // Plans rapprochés sur écran vertical : un peu plus de recul, sans excès.
  const near = Math.min(1.3, fit);
  const frameNear = (t: number, back: number, up: number, look = 0) => {
    back *= near;
    up *= near;
    const [x, y, z] = pointAt(path, t);
    const [lx, ly, lz] = pointAt(path, Math.min(1, t + look));
    out.set(x, 0, z);
    if (out.lengthSq() < 0.09) {
      // Sur l'axe (sommet, fusée) : on garde la direction actuelle de la caméra.
      const cam = get().camera.position;
      out.set(cam.x, 0, cam.z);
    }
    out.normalize();
    goalPos.set(x + out.x * back, y + up, z + out.z * back);
    goalTarget.set(lx, ly + 0.15, lz);
  };

  // Nouvelle consigne : mode changé ou camp demandé.
  const p = progress / 100;
  useEffect(() => {
    const camp = focus ? camps[focus.camp] : null;
    if (camp) frameNear(camp.threshold / 100, 3.2, 1.8);
    else if (mode === "satellite") {
      goalPos.set(0.4 * (overhead / 21), overhead, 1.2 * (overhead / 21));
      goalTarget.set(0, 0.6, 0);
    } else if (mode === "orbital") {
      goalTarget.set(...homeTarget);
      goalPos.set(...home).sub(goalTarget).multiplyScalar(fit).add(goalTarget);
    } else if (mode === "macro") frameNear(p, 3.8, 2.4, 0.05);
    else frameNear(0, 4, 2.1, 0.08); // ascension : départ du pied
    ascent.current = mode === "ascension" && !camp && reduceMotion ? p : 0;
    if (mode === "ascension" && !camp && reduceMotion) frameNear(p, 4, 2.1, 0.08);

    if (reduceMotion) {
      const { camera, invalidate } = get();
      camera.position.copy(goalPos);
      controls?.target.copy(goalTarget);
      controls?.update();
      invalidate();
      flying.current = false;
    } else {
      flying.current = true;
    }
    // frameNear lit des refs stables : seule la consigne compte ici.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, focus?.key, p, reduceMotion, controls, path, fit, overhead]);

  // L'utilisateur fait glisser : on lui rend la main.
  useEffect(() => {
    if (!controls) return;
    const stop = () => {
      if (!flying.current) return;
      flying.current = false;
      onUserControl?.();
    };
    controls.addEventListener("start", stop);
    return () => controls.removeEventListener("start", stop);
  }, [controls, onUserControl]);

  useFrame(({ camera }, dt) => {
    if (flying.current && controls) {
      if (mode === "ascension" && !focus) {
        // Montée le long du sentier jusqu'à la progression réelle, puis arrêt.
        ascent.current = Math.min(p, ascent.current + dt * 0.09);
        frameNear(ascent.current, 4, 2.1, 0.08);
      }
      const k = 1 - Math.exp(-dt * (mode === "ascension" && !focus ? 5 : 2.6));
      camera.position.lerp(goalPos, k);
      controls.target.lerp(goalTarget, k);
      controls.update();
      const settled = camera.position.distanceTo(goalPos) < 0.03 && controls.target.distanceTo(goalTarget) < 0.03;
      if (settled && !(mode === "ascension" && !focus && ascent.current < p)) flying.current = false;
    }
    if (onFrame && controls) onFrame({ x: camera.position.x, z: camera.position.z, tx: controls.target.x, tz: controls.target.z });
  });
  return null;
}

/* ─────────────────────────── Monde (île + décor) ─────────────────────────── */

function World({
  theme,
  noise,
  path,
  camps,
  activeCamp,
  reduceMotion,
  labels,
  insets,
  progress,
  quality,
  shadows,
}: {
  theme: AscensionTheme;
  noise: Noise;
  path: Vec3[];
  camps: PreviewCamp[];
  activeCamp: number | null;
  reduceMotion: boolean;
  labels: LabelRefs;
  insets: Insets;
  progress?: number;
  quality: QualitySettings;
  /** Ombres portées possibles sur cet appareil. */
  shadows: boolean;
}) {
  const s = SCENE[theme];
  const segments = quality.terrainSegments;
  const terrain = useMemo(() => buildTerrain(theme, noise, segments), [theme, noise, segments]);
  const underside = useMemo(() => buildUnderside(noise), [noise]);
  // Libère la mémoire GPU de l'ancien relief à chaque régénération.
  useEffect(() => () => terrain.dispose(), [terrain]);
  useEffect(() => () => underside.dispose(), [underside]);

  // Entrée en scène, rejouée à chaque nouveau relief : l'île monte et grandit.
  const group = useRef<THREE.Group>(null);
  const born = useRef(reduceMotion ? 1 : 0);
  useEffect(() => {
    born.current = reduceMotion ? 1 : 0;
  }, [noise, reduceMotion]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const eye = useMemo(() => new THREE.Vector3(), []);
  const probe = useMemo(() => new THREE.Vector3(), []);
  const inverse = useMemo(() => new THREE.Matrix4(), []);

  /**
   * Le relief cache-t-il ce point (repère de l'île) vu de l'œil ? On suit le
   * rayon et on compare à la hauteur du terrain : pas de lancer de rayon sur
   * des dizaines de milliers de triangles à chaque image.
   */
  const hidden = (point: THREE.Vector3) => {
    const steps = 22;
    for (let k = 1; k < steps; k++) {
      probe.lerpVectors(eye, point, k / steps);
      if (Math.hypot(probe.x, probe.z) > ISLAND_RADIUS) continue;
      if (probe.y < heightAt(theme, noise, probe.x, probe.z) - 0.03) return true;
    }
    return false;
  };

  useFrame(({ camera, size }, dt) => {
    const g = group.current;
    if (!g) return;
    born.current = Math.min(1, born.current + dt * 1.4);
    const e = 1 - Math.pow(1 - born.current, 3);
    g.scale.setScalar(0.82 + 0.18 * e);
    g.position.y = -0.8 * (1 - e);
    g.updateMatrixWorld();
    inverse.copy(g.matrixWorld).invert();
    eye.copy(camera.position).applyMatrix4(inverse);

    // Projection des étiquettes : point 3D au-dessus du camp → pixels du canvas.
    const orbit = theme === "rocket";
    const margin = 6;
    const placed: { el: HTMLDivElement; left: number; top: number; w: number; h: number; k: number; depth: number }[] = [];
    camps.forEach((camp, i) => {
      const el = labels.current[i];
      if (!el) return;
      const [x, y, z] = pointAt(path, camp.threshold / 100);
      const lift = orbit ? 0.1 : (camp.threshold === 100 ? 0.75 : 0.5) + 0.22;
      // Le camp lui-même (pied du mât) doit être visible, pas seulement le haut de l'étiquette.
      const occluded = !orbit && hidden(tmp.set(x, y + 0.12, z));
      tmp.set(x + (orbit ? 0.62 : 0), y + lift, z).applyMatrix4(g.matrixWorld);
      const dist = camera.position.distanceTo(tmp);
      tmp.project(camera);
      if (occluded || tmp.z > 1 || Math.abs(tmp.x) > 1.02 || Math.abs(tmp.y) > 1.02) {
        el.style.opacity = "0";
        return;
      }
      const k = Math.min(1.2, Math.max(0.85, 14 / dist));
      const w = el.offsetWidth * k;
      const h = el.offsetHeight * k;
      const px = ((tmp.x + 1) / 2) * size.width;
      const py = ((1 - tmp.y) / 2) * size.height;
      // Ancre : centrée au-dessus du camp, ou à droite de l'orbite (fusée).
      let left = orbit ? px : px - w / 2;
      const top = orbit ? py - h / 2 : py - h;
      // Sous l'interface (carte en haut, commandes en bas) : on la masque.
      if (top < insets.top + 2 || top + h > size.height - insets.bottom - 2) {
        el.style.opacity = "0";
        return;
      }
      // Près d'un bord : l'étiquette reste entière dans le canvas.
      left = Math.min(Math.max(left, margin), Math.max(margin, size.width - w - margin));
      placed.push({ el, left, top, w, h, k, depth: dist });
    });
    // Deux étiquettes qui se chevauchent : la plus lointaine monte au-dessus de l'autre.
    placed.sort((a, b) => a.depth - b.depth);
    placed.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = placed[j];
        const overlap = a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h;
        if (overlap) a.top = b.top - a.h - 3;
      }
      const visible = a.top >= insets.top + 2;
      a.el.style.transform = `translate(${a.left}px, ${a.top}px) scale(${a.k})`;
      a.el.style.opacity = visible ? "1" : "0";
    });
  });

  return (
    <group ref={group}>
      <mesh geometry={terrain} castShadow={shadows} receiveShadow={shadows}>
        {/* Ombrage lissé : à cette densité de grille, des facettes plates
            donnaient un damier de petits carrés (« pixels ») sur les pentes. */}
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0} />
      </mesh>
      <mesh geometry={underside}>
        <meshStandardMaterial vertexColors flatShading roughness={0.95} />
      </mesh>

      <AscensionPath
        points={path}
        from={s.accent}
        to={s.accent2}
        reached={progress === undefined ? 1 : progress / 100}
        segments={theme === "rocket" ? Math.round(quality.pathSegments / 2) : quality.pathSegments}
      />
      <Climber points={path} color={s.accent2} reduceMotion={reduceMotion} at={progress === undefined ? undefined : progress / 100} />

      {camps.map((camp, i) => (
        <CampMarker
          key={camp.threshold}
          theme={theme}
          position={pointAt(path, camp.threshold / 100)}
          threshold={camp.threshold}
          active={activeCamp === i}
          reached={progress !== undefined && progress >= camp.threshold}
          accent={s.accent}
          reduceMotion={reduceMotion}
          shadows={shadows}
        />
      ))}

      {theme === "mountain" && (
        <>
          <Forest noise={noise} path={path} count={quality.trees} shadows={shadows} />
          <Clouds reduceMotion={reduceMotion} />
        </>
      )}
      {theme === "volcano" && (
        <>
          <LavaFlows noise={noise} path={path} glow={quality.pathSegments >= 240} />
          <Lava noise={noise} reduceMotion={reduceMotion} embers={quality.embers} />
          <Smoke noise={noise} count={quality.smoke} reduceMotion={reduceMotion} />
        </>
      )}
      {theme === "rocket" && <LaunchSite noise={noise} reduceMotion={reduceMotion} radial={quality.radial} shadows={shadows} />}
    </group>
  );
}

/* ─────────────────────────── Géométries ─────────────────────────── */

/**
 * Relief de l'île. La grille carrée est déformée en disque (correspondance
 * « elliptique » carré → disque) : le pourtour du carré tombe exactement sur
 * le cercle, sans les sommets écrasés au bord qui donnaient des dents de scie,
 * et toute la grille sert à l'île (aucun sommet perdu hors du disque).
 */
function buildTerrain(theme: AscensionTheme, noise: Noise, segments: number) {
  const g = new THREE.PlaneGeometry(2, 2, segments, segments);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getZ(i);
    const x = ISLAND_RADIUS * u * Math.sqrt(1 - (v * v) / 2);
    const z = ISLAND_RADIUS * v * Math.sqrt(1 - (u * u) / 2);
    // Pourtour : petite lèvre sous le niveau du sol, qui rejoint le dessous rocheux.
    const rim = Math.abs(Math.abs(u) - 1) < 1e-6 || Math.abs(Math.abs(v) - 1) < 1e-6;
    pos.setXYZ(i, x, rim ? -0.14 : heightAt(theme, noise, x, z), z);
  }
  g.computeVertexNormals();

  let maxH = 0.001;
  for (let i = 0; i < pos.count; i++) maxH = Math.max(maxH, pos.getY(i));
  const normals = g.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const [r, gg, b] = colorAt(theme, noise, pos.getX(i), pos.getZ(i), y, Math.max(0, y) / maxH, normals.getY(i));
    colors.set([r, gg, b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Dessous rocheux de l'île flottante (cône renversé, déchiqueté). */
function buildUnderside(noise: Noise) {
  const height = 3.4;
  const g = new THREE.ConeGeometry(ISLAND_RADIUS, height, 96, 7, true);
  g.rotateX(Math.PI);
  g.translate(0, -0.14 - height / 2, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const top = new THREE.Color("#233335");
  const bottom = new THREE.Color("#0b1213");
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const depth = (-0.14 - y) / height; // 0 en haut, 1 à la pointe
    if (depth > 0.02) {
      // Déchiqueté, mais jamais plus large que l'île : sinon la roche dépasse
      // du pourtour et dessine des dents vues d'en haut.
      let k = 1 + 0.28 * noise.noise(x * 1.3 + 9, z * 1.3 + y * 0.8) * (1 - depth * 0.6) * Math.min(1, depth / 0.3);
      const r = Math.hypot(x, z) * k;
      if (r > ISLAND_RADIUS * 0.97) k *= (ISLAND_RADIUS * 0.97) / r;
      pos.setXYZ(i, x * k, y + 0.25 * noise.noise(x * 2, z * 2) * depth, z * k);
    }
    c.copy(top).lerp(bottom, Math.min(1, depth * 1.2));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/* ─────────────────────────── Chemin & grimpeur ─────────────────────────── */

/**
 * Sentier d'ascension : la partie franchie brille (dégradé de l'accent), le
 * reste est estompé, et le halo ne couvre que le chemin parcouru.
 */
function AscensionPath({
  points,
  from,
  to,
  reached,
  segments,
}: {
  points: Vec3[];
  from: string;
  to: string;
  /** Fraction franchie (0–1). */
  reached: number;
  segments: number;
}) {
  const { core, glow } = useMemo(() => {
    const done = Math.min(1, Math.max(0, reached));
    const radial = 6;
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const a = new THREE.Color(from);
    const b = new THREE.Color(to);
    const dim = new THREE.Color("#2f4245");
    const c = new THREE.Color();
    const color = (g: THREE.TubeGeometry, tubular: number, span: number) => {
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < g.attributes.position.count; i++) {
        const t = (Math.floor(i / (radial + 1)) / tubular) * span;
        c.copy(a).lerp(b, t);
        if (t > done + 0.002) c.lerp(dim, 0.72);
        colors.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return g;
    };
    const core = color(new THREE.TubeGeometry(curve, segments, 0.03, radial, false), segments, 1);
    let glow: THREE.TubeGeometry | null = null;
    if (done > 0.01) {
      // Halo : seulement la partie franchie, recoupée à la progression exacte.
      const count = Math.max(2, Math.round(points.length * done));
      const sub = Array.from({ length: count + 1 }, (_, i) => new THREE.Vector3(...pointAt(points, (i / count) * done)));
      const tubular = Math.max(8, Math.round(segments * done));
      glow = color(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sub), tubular, 0.09, radial, false), tubular, done);
    }
    return { core, glow };
  }, [points, from, to, reached, segments]);
  useEffect(
    () => () => {
      core.dispose();
      glow?.dispose();
    },
    [core, glow],
  );

  return (
    <group>
      <mesh geometry={core}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      {glow && (
        <mesh geometry={glow}>
          <meshBasicMaterial vertexColors toneMapped={false} transparent opacity={0.24} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function Climber({ points, color, reduceMotion, at }: { points: Vec3[]; color: string; reduceMotion: boolean; at?: number }) {
  const ref = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const world = useMemo(() => new THREE.Vector3(), []);
  const rest = at ?? 0.12;
  useFrame(({ clock, camera }) => {
    if (!ref.current) return;
    if (at !== undefined) {
      // Progression réelle : il reste à sa place et respire légèrement.
      const [x, y, z] = pointAt(points, at);
      ref.current.position.set(x, y + (reduceMotion ? 0 : Math.sin(clock.elapsedTime * 2) * 0.04), z);
    } else {
      const t = reduceMotion ? rest : (clock.elapsedTime * 0.045) % 1;
      ref.current.position.set(...pointAt(points, t));
    }
    // De près (vue Macro), la boule et son halo rétrécissent et la lumière
    // baisse : sinon un gros soleil blanc brûle le premier plan.
    ref.current.getWorldPosition(world);
    const near = Math.min(1, Math.max(0.35, camera.position.distanceTo(world) / 10));
    ref.current.scale.setScalar(near);
    if (light.current) {
      light.current.intensity = 3 * near * near;
      light.current.distance = 2.5 * Math.max(0.6, near);
    }
  });
  return (
    <group ref={ref} position={pointAt(points, rest)}>
      <mesh>
        <sphereGeometry args={[0.085, 16, 16]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.2, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <pointLight ref={light} color={color} intensity={3} distance={2.5} decay={2} />
    </group>
  );
}

/* ─────────────────────────── Camps de base ─────────────────────────── */

function CampMarker({
  theme,
  position,
  threshold,
  active,
  reached = false,
  accent,
  reduceMotion,
  shadows,
}: {
  theme: AscensionTheme;
  position: Vec3;
  threshold: number;
  active: boolean;
  reached?: boolean;
  accent: string;
  reduceMotion: boolean;
  shadows: boolean;
}) {
  const ring = useRef<THREE.Mesh>(null);
  const summit = threshold === 100;
  const tone = reached ? SUMMIT_COLOR : accent;

  useFrame(({ clock }) => {
    if (!ring.current) return;
    const pulse = reduceMotion ? 0 : (Math.sin(clock.elapsedTime * 3) + 1) / 2;
    const base = active ? 1.6 : 1;
    ring.current.scale.setScalar(base + pulse * (active ? 0.5 : 0.15));
    (ring.current.material as THREE.MeshBasicMaterial).opacity = active ? 0.9 : reached ? 0.75 : 0.45 + pulse * 0.2;
  });

  const isOrbit = theme === "rocket";
  const flagH = summit ? 0.75 : 0.5;

  if (isOrbit) {
    // Fusée : chaque camp est une orbite ; franchie, elle passe au vert et se double d'un anneau.
    return (
      <group position={position}>
        <mesh ref={ring} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.55, reached ? 0.024 : 0.016, 8, 64]} />
          <meshBasicMaterial color={tone} transparent toneMapped={false} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
        {reached && (
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.66, 0.008, 6, 64]} />
            <meshBasicMaterial color={tone} transparent opacity={0.45} toneMapped={false} depthWrite={false} />
          </mesh>
        )}
      </group>
    );
  }

  return (
    <group position={position}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.15, 0.2, 32]} />
        <meshBasicMaterial color={tone} transparent toneMapped={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* Socle de pierre : ancre le camp sur le relief */}
      <mesh position={[0, 0.025, 0]} castShadow={shadows} receiveShadow={shadows}>
        <cylinderGeometry args={[0.09, 0.12, 0.07, 6]} />
        <meshStandardMaterial color="#6b6f6e" roughness={0.85} flatShading />
      </mesh>
      {/* Tente des camps intermédiaires ; cairn au sommet */}
      {summit ? (
        <mesh position={[-0.09, 0.1, 0.05]} castShadow={shadows}>
          <icosahedronGeometry args={[0.06, 0]} />
          <meshStandardMaterial color="#8a8d8b" roughness={0.9} flatShading />
        </mesh>
      ) : (
        <mesh position={[-0.13, 0.07, 0.08]} rotation={[0, Math.PI / 4, 0]} castShadow={shadows}>
          <coneGeometry args={[0.085, 0.12, 4]} />
          <meshStandardMaterial color={reached ? "#2f8f66" : "#c2633a"} roughness={0.7} flatShading />
        </mesh>
      )}
      {/* Mât */}
      <mesh position={[0, flagH / 2 + 0.05, 0]} castShadow={shadows}>
        <cylinderGeometry args={[0.012, 0.012, flagH, 6]} />
        <meshStandardMaterial color="#dfe9ea" metalness={1} roughness={0.3} />
      </mesh>
      {/* Fanion */}
      <Flag height={flagH + 0.05} color={summit || reached ? SUMMIT_COLOR : accent} big={summit} reduceMotion={reduceMotion} />
    </group>
  );
}

function Flag({ height, color, big, reduceMotion }: { height: number; color: string; big: boolean; reduceMotion: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => {
    const w = big ? 0.36 : 0.24;
    const h = big ? 0.22 : 0.15;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, w, -h / 2, 0, 0, -h, 0]), 3));
    g.computeVertexNormals();
    return g;
  }, [big]);
  useFrame(({ clock }) => {
    if (ref.current && !reduceMotion) ref.current.rotation.y = Math.sin(clock.elapsedTime * 2.2 + height * 9) * 0.35;
  });
  return (
    <mesh ref={ref} geometry={geometry} position={[0.01, height, 0]}>
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} side={THREE.DoubleSide} />
    </mesh>
  );
}

/* ─────────────────────────── Décors par thème ─────────────────────────── */

function Clouds({ reduceMotion }: { reduceMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const clouds = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        return {
          pos: [Math.cos(a) * (4.4 + (i % 2) * 0.7), 2.7 + (i % 3) * 0.35, Math.sin(a) * (4.4 + (i % 2) * 0.7)] as Vec3,
          rot: -a,
          // 3 à 4 boules par nuage
          puffs: [
            [0, 0, 0, 0.42],
            [0.42, -0.06, 0.05, 0.32],
            [-0.4, -0.08, -0.04, 0.3],
            ...(i % 2 ? [[0.12, 0.2, 0, 0.28]] : []),
          ],
        };
      }),
    [],
  );
  useFrame((_, dt) => {
    if (ref.current && !reduceMotion) ref.current.rotation.y -= dt * 0.04;
  });
  return (
    <group ref={ref}>
      {clouds.map((c, i) => (
        <group key={i} position={c.pos} rotation={[0, c.rot, 0]}>
          {c.puffs.map(([x, y, z, r], j) => (
            <mesh key={j} position={[x, y, z]} scale={[1, 0.72, 1]}>
              <icosahedronGeometry args={[r, 1]} />
              <meshStandardMaterial color="#f4fbfb" emissive="#9fc4c8" emissiveIntensity={0.35} flatShading roughness={1} transparent opacity={0.9} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Forêt de sapins low-poly, instanciée (un seul appel de dessin par matériau). */
function Forest({ noise, path, count, shadows }: { noise: Noise; path: Vec3[]; count: number; shadows: boolean }) {
  const foliage = useRef<THREE.InstancedMesh>(null);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => treeSpots(noise, count, path), [noise, count, path]);

  useEffect(() => {
    const f = foliage.current;
    const t = trunks.current;
    if (!f || !t) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    const dark = new THREE.Color("#173b2a");
    const light = new THREE.Color("#2c6040");
    spots.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      scl.setScalar(p.s);
      m.compose(pos.set(p.x, p.y + 0.06 * p.s + 0.13 * p.s, p.z), q, scl);
      f.setMatrixAt(i, m);
      m.compose(pos.set(p.x, p.y + 0.03 * p.s, p.z), q, scl);
      t.setMatrixAt(i, m);
      f.setColorAt(i, c.copy(dark).lerp(light, (Math.sin(i * 12.9898) + 1) / 2));
    });
    f.count = t.count = spots.length;
    f.instanceMatrix.needsUpdate = t.instanceMatrix.needsUpdate = true;
    if (f.instanceColor) f.instanceColor.needsUpdate = true;
    f.computeBoundingSphere();
    t.computeBoundingSphere();
  }, [spots]);

  if (spots.length === 0) return null;
  return (
    <group>
      <instancedMesh key={`f${spots.length}`} ref={foliage} args={[undefined, undefined, spots.length]} castShadow={shadows} receiveShadow={shadows}>
        <coneGeometry args={[0.1, 0.3, 6]} />
        <meshStandardMaterial roughness={0.85} flatShading />
      </instancedMesh>
      <instancedMesh key={`t${spots.length}`} ref={trunks} args={[undefined, undefined, spots.length]}>
        <cylinderGeometry args={[0.014, 0.02, 0.07, 5]} />
        <meshStandardMaterial color="#4a3426" roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

/** Coulées de lave : rubans incandescents du bord du cratère vers le pied. */
function LavaFlows({ noise, path, glow }: { noise: Noise; path: Vec3[]; glow: boolean }) {
  const geometries = useMemo(() => {
    const hot = new THREE.Color("#ffd27a");
    const mid = new THREE.Color("#ff5a1f");
    const cold = new THREE.Color("#5a1a0c");
    const c = new THREE.Color();
    return lavaFlows(noise, 3, path).map((pts) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      const make = (radius: number) => {
        const tubular = 48;
        const radial = 5;
        const g = new THREE.TubeGeometry(curve, tubular, radius, radial, false);
        const colors = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < g.attributes.position.count; i++) {
          const t = Math.floor(i / (radial + 1)) / tubular;
          // La lave refroidit en descendant : jaune au cratère, rouge sombre au bout.
          if (t < 0.5) c.copy(hot).lerp(mid, t / 0.5);
          else c.copy(mid).lerp(cold, (t - 0.5) / 0.5);
          colors.set([c.r, c.g, c.b], i * 3);
        }
        g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        return g;
      };
      return { core: make(0.032), halo: glow ? make(0.075) : null };
    });
  }, [noise, path, glow]);
  useEffect(
    () => () =>
      geometries.forEach(({ core, halo }) => {
        core.dispose();
        halo?.dispose();
      }),
    [geometries],
  );
  return (
    <group>
      {geometries.map(({ core, halo }, i) => (
        <group key={i}>
          <mesh geometry={core}>
            <meshBasicMaterial vertexColors toneMapped={false} />
          </mesh>
          {halo && (
            <mesh geometry={halo}>
              <meshBasicMaterial vertexColors toneMapped={false} transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

const SMOKE_HOT = new THREE.Color("#ffb48a");
const SMOKE_ASH = new THREE.Color("#d2c8c1");
const SMOKE_SKY = new THREE.Color("#8a7870");

/** Panache de fumée au-dessus du cratère : quelques bouffées qui montent et s'étalent. */
function Smoke({ noise, count, reduceMotion }: { noise: Noise; count: number; reduceMotion: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const floor = heightAt("volcano", noise, 0, 0);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const place = useCallback(
    (time: number) => {
      const mesh = ref.current;
      if (!mesh) return;
      for (let i = 0; i < count; i++) {
        const life = (time * 0.07 + i / count) % 1; // 0 = naissance, 1 = dissipée
        const drift = life * 1.4;
        tmp.position.set(0.35 * Math.sin(i * 2.4) * life + drift * 0.5, floor + 0.9 + life * 3.2, 0.3 * Math.cos(i * 1.7) * life - drift * 0.2);
        tmp.scale.setScalar(0.25 + life * 0.85);
        tmp.rotation.set(i, i * 0.7 + time * 0.1, 0);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        // Teinte : éclairée par la lave à la naissance, gris cendre clair en
        // montant, puis fondue dans le ciel en se dissipant.
        if (life < 0.25) color.copy(SMOKE_HOT).lerp(SMOKE_ASH, life / 0.25);
        else if (life < 0.65) color.copy(SMOKE_ASH);
        else color.copy(SMOKE_ASH).lerp(SMOKE_SKY, (life - 0.65) / 0.35);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    [count, floor, tmp, color],
  );
  useEffect(() => place(4), [place]);
  useFrame(({ clock }) => {
    if (!reduceMotion) place(clock.elapsedTime);
  });
  if (count <= 0) return null;
  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <icosahedronGeometry args={[0.5, 2]} />
      {/* Fumée claire, légèrement teintée par la lueur du cratère, même côté ombre */}
      <meshStandardMaterial color="#ffffff" emissive="#8a5e4c" emissiveIntensity={0.6} roughness={1} transparent opacity={0.36} depthWrite={false} />
    </instancedMesh>
  );
}

function Lava({ noise, reduceMotion, embers }: { noise: Noise; reduceMotion: boolean; embers: number }) {
  const floor = heightAt("volcano", noise, 0, 0) + 0.06;
  const light = useRef<THREE.PointLight>(null);
  const points = useRef<THREE.Points>(null);
  // Nombre fixé au montage : le tirage aléatoire de la graine reste le même.
  const [COUNT] = useState(embers);
  const top = floor + 4;

  const { positions, speeds } = useMemo(() => {
    const positions = new Float32Array(COUNT * 3);
    const speeds = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      const a = noise.rand() * Math.PI * 2;
      const r = noise.rand() * CRATER_RADIUS * 0.8;
      positions.set([Math.cos(a) * r, floor + noise.rand() * 4, Math.sin(a) * r], i * 3);
      speeds[i] = 0.4 + noise.rand() * 0.9;
    }
    return { positions, speeds };
  }, [noise, floor, COUNT]);

  useFrame(({ clock }, dt) => {
    if (light.current) light.current.intensity = 14 + Math.sin(clock.elapsedTime * 4) * 3 + Math.sin(clock.elapsedTime * 11) * 1.5;
    if (!points.current || reduceMotion) return;
    const attr = points.current.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < COUNT; i++) {
      let y = attr.getY(i) + dt * speeds[i];
      let x = attr.getX(i) + Math.sin(clock.elapsedTime + i) * dt * 0.15;
      let z = attr.getZ(i);
      if (y > top) {
        y = floor;
        const a = (i * 2.399) % (Math.PI * 2);
        x = Math.cos(a) * CRATER_RADIUS * 0.5;
        z = Math.sin(a) * CRATER_RADIUS * 0.5;
      }
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, floor, 0]}>
        <circleGeometry args={[CRATER_RADIUS * 0.95, 40]} />
        <meshBasicMaterial color="#ff5a1f" toneMapped={false} />
      </mesh>
      <pointLight ref={light} position={[0, floor + 0.8, 0]} color="#ff6a2b" intensity={14} distance={7} decay={2} />
      <points ref={points}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial color="#ffb347" size={0.07} transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </points>
    </group>
  );
}

/** Profil de la fusée (rayon, hauteur) : jupe, fût, ogive. Tourné autour de Y par LatheGeometry. */
function rocketProfile(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.27, 0), new THREE.Vector2(0.3, 0.22), new THREE.Vector2(0.3, 1.95)];
  // Ogive tangente : courbe douce jusqu'à la pointe.
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    pts.push(new THREE.Vector2(Math.max(0.004, 0.3 * Math.cos((t * Math.PI) / 2) ** 0.85), 1.95 + t * 0.85));
  }
  return pts;
}

/** Aileron au contour arrondi, extrudé avec un léger biseau (les arêtes accrochent la lumière). */
function finGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, 0.62);
  shape.quadraticCurveTo(0.12, 0.42, 0.3, 0.12);
  shape.lineTo(0.32, -0.06);
  shape.quadraticCurveTo(0.16, -0.02, 0, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.013);
  return g;
}

function Rocket({ radial, shadows }: { radial: number; shadows: boolean }) {
  const parts = useMemo(() => {
    const body = new THREE.LatheGeometry(rocketProfile(), radial);
    const bell = new THREE.LatheGeometry(
      [new THREE.Vector2(0.11, 0.02), new THREE.Vector2(0.13, -0.05), new THREE.Vector2(0.17, -0.16), new THREE.Vector2(0.21, -0.26), new THREE.Vector2(0.19, -0.27)],
      radial,
    );
    const fin = finGeometry();
    return { body, bell, fin };
  }, [radial]);
  useEffect(
    () => () => {
      parts.body.dispose();
      parts.bell.dispose();
      parts.fin.dispose();
    },
    [parts],
  );

  return (
    <group>
      {/* Fût peint : blanc cassé, satiné (pas de blanc pur qui délave) */}
      <mesh geometry={parts.body} castShadow={shadows} receiveShadow={shadows}>
        <meshStandardMaterial color="#e6ebee" roughness={0.38} metalness={0} />
      </mesh>
      {/* Pointe et bandes de couleur */}
      <mesh position={[0, 2.62, 0]} castShadow={shadows}>
        <coneGeometry args={[0.105, 0.19, radial]} />
        <meshStandardMaterial color="#1ae4e4" roughness={0.3} />
      </mesh>
      {[0.62, 1.9].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <cylinderGeometry args={[0.304, 0.304, 0.07, radial, 1, true]} />
          <meshStandardMaterial color="#7aa2ff" roughness={0.35} />
        </mesh>
      ))}
      {/* Hublot : cerclage métal + vitre sombre qui reflète le ciel */}
      <group position={[0, 1.48, 0.3]}>
        <mesh>
          <torusGeometry args={[0.085, 0.016, 10, 28]} />
          <meshStandardMaterial color="#c9d2d8" metalness={1} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0, -0.004]}>
          <circleGeometry args={[0.078, 28]} />
          <meshStandardMaterial color="#0d1b2e" roughness={0.06} metalness={0} emissive="#1d4a8a" emissiveIntensity={0.35} />
        </mesh>
      </group>
      {/* Ailerons */}
      {[0, 1, 2, 3].map((i) => (
        <group key={i} rotation={[0, (i / 4) * Math.PI * 2 + Math.PI / 4, 0]}>
          <mesh geometry={parts.fin} position={[0.28, 0.02, 0]} castShadow={shadows}>
            <meshStandardMaterial color="#38ea9c" roughness={0.35} />
          </mesh>
        </group>
      ))}
      {/* Tuyère métallique */}
      <mesh geometry={parts.bell} castShadow={shadows}>
        <meshStandardMaterial color="#9aa3aa" metalness={1} roughness={0.32} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function LaunchSite({ noise, reduceMotion, radial, shadows }: { noise: Noise; reduceMotion: boolean; radial: number; shadows: boolean }) {
  const ground = heightAt("rocket", noise, 0, 0);
  const flame = useRef<THREE.Group>(null);
  const rocket = useRef<THREE.Group>(null);
  const beacons = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(({ clock }) => {
    if (reduceMotion) return;
    const t = clock.elapsedTime;
    if (flame.current) flame.current.scale.set(1, 0.85 + Math.sin(t * 30) * 0.12 + Math.sin(t * 13) * 0.08, 1);
    if (rocket.current) rocket.current.position.x = Math.sin(t * 40) * 0.004; // vibration moteur
    if (beacons.current) beacons.current.opacity = Math.sin(t * 3) > 0.2 ? 1 : 0.25; // feux de la tour
  });

  const padTop = ground + 0.12;
  const engine = 0.3; // hauteur de la tuyère sous le fût
  return (
    <group>
      {/* Plateforme en béton avec liseré lumineux */}
      <mesh position={[0, ground + 0.06, 0]} receiveShadow={shadows} castShadow={shadows}>
        <cylinderGeometry args={[1.15, 1.3, 0.12, radial]} />
        <meshStandardMaterial color="#59646a" roughness={0.82} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, padTop + 0.005, 0]}>
        <ringGeometry args={[0.85, 0.92, 64]} />
        <meshBasicMaterial color="#7aa2ff" toneMapped={false} />
      </mesh>
      {/* Fosse des gaz sous la fusée */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, padTop + 0.004, 0]}>
        <circleGeometry args={[0.34, radial]} />
        <meshStandardMaterial color="#1b2226" roughness={0.95} />
      </mesh>

      {/* Fusée */}
      <group ref={rocket} position={[0, padTop + engine, 0]}>
        <Rocket radial={radial} shadows={shadows} />
        <group ref={flame} position={[0, -0.27, 0]}>
          <mesh position={[0, -0.25, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.17, 0.5, 20, 1, true]} />
            <meshBasicMaterial color="#ff8a2a" transparent opacity={0.6} toneMapped={false} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, -0.14, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[0.08, 0.28, 16]} />
            <meshBasicMaterial color="#fff2c4" transparent opacity={0.9} toneMapped={false} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
        </group>
        <pointLight position={[0, -0.45, 0]} color="#ff9a3c" intensity={6} distance={3} decay={2} />
      </group>

      {/* Tour de lancement */}
      <group position={[0.95, padTop, 0]}>
        {[-0.14, 0.14].map((z) => (
          <mesh key={z} position={[0, 1.6, z]} castShadow={shadows}>
            <boxGeometry args={[0.05, 3.2, 0.05]} />
            <meshStandardMaterial color="#7d8a90" metalness={1} roughness={0.45} />
          </mesh>
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[0, 0.3 + i * 0.38, 0]} castShadow={shadows}>
            <boxGeometry args={[0.04, 0.04, 0.3]} />
            <meshStandardMaterial color="#7d8a90" metalness={1} roughness={0.45} />
          </mesh>
        ))}
        {/* Bras d'accès vers le hublot */}
        <mesh position={[-0.33, engine + 1.48, 0]}>
          <boxGeometry args={[0.6, 0.05, 0.1]} />
          <meshStandardMaterial color="#7aa2ff" emissive="#7aa2ff" emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
        {/* Feux d'obstacle en haut de la tour */}
        <mesh position={[0, 3.25, 0]}>
          <sphereGeometry args={[0.035, 10, 10]} />
          <meshBasicMaterial ref={beacons} color="#ff4d4d" transparent toneMapped={false} />
        </mesh>
      </group>

      {/* Planète lointaine : hors brouillard (sinon un disque noir) */}
      <Planet />
    </group>
  );
}

/**
 * Planète lointaine, hors brouillard : à cette distance le brouillard la
 * noyait dans la couleur du fond (un disque noir). Bandes de couleur peintes
 * dans les sommets, anneau incliné qui passe devant et derrière elle.
 */
function Planet() {
  const sphere = useMemo(() => {
    const g = new THREE.SphereGeometry(1.6, 48, 32);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const a = new THREE.Color("#6f86e0");
    const b = new THREE.Color("#3e4f9c");
    const c = new THREE.Color("#a9b8f2");
    const out = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 1.6;
      const band = 0.5 + 0.5 * Math.sin(y * 9 + Math.sin(y * 3) * 1.5);
      out.copy(a).lerp(b, band);
      out.lerp(c, Math.max(0, Math.abs(y) - 0.75) * 2);
      colors.set([out.r, out.g, out.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return g;
  }, []);
  useEffect(() => () => sphere.dispose(), [sphere]);
  return (
    <group position={[-15, 7, -6]} rotation={[0.25, 0, -0.35]}>
      <mesh geometry={sphere}>
        <meshStandardMaterial vertexColors roughness={0.85} emissive="#1d2a6a" emissiveIntensity={0.45} fog={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2 - 0.25, 0, 0]}>
        <ringGeometry args={[2.1, 2.85, 96]} />
        <meshBasicMaterial color="#b4c4ff" transparent opacity={0.4} side={THREE.DoubleSide} depthWrite={false} fog={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Anneaux holographiques sous l'île (HUD). */
function HoloRings({ color, reduceMotion }: { color: string; reduceMotion: boolean }) {
  const a = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (a.current && !reduceMotion) a.current.rotation.y += dt * 0.12;
  });
  return (
    <group position={[0, -1.1, 0]}>
      <group ref={a}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[6.1, 6.16, 96, 1, (i / 3) * Math.PI * 2, Math.PI * 0.5]} />
            <meshBasicMaterial color={color} transparent opacity={0.55} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        ))}
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.25, 0]}>
        <ringGeometry args={[6.7, 6.72, 128]} />
        <meshBasicMaterial color={color} transparent opacity={0.25} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}
