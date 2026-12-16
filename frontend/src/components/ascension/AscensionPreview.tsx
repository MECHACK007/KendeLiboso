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
import { OrbitControls, Stars } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { AscensionTheme, CameraMode } from "@/lib/types";
import {
  CRATER_RADIUS,
  ISLAND_RADIUS,
  colorAt,
  createNoise,
  heightAt,
  pathPoints,
  pointAt,
  seedFrom,
  type Noise,
  type Vec3,
} from "./terrain";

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
}

type LabelRefs = RefObject<(HTMLDivElement | null)[]>;

const SCENE: Record<
  AscensionTheme,
  { camera: Vec3; target: Vec3; fog: string; sun: string; rim: string; sky: string; ground: string; accent: string; accent2: string }
> = {
  mountain: { camera: [10.8, 6.4, 10.8], target: [0, 1.7, 0], fog: "#0f1c20", sun: "#fff3df", rim: "#3fe0e0", sky: "#cdeeff", ground: "#0d2022", accent: "#1ae4e4", accent2: "#38ea9c" },
  volcano: { camera: [10.6, 6.2, 10.6], target: [0, 1.3, 0], fog: "#1b0f0c", sun: "#ffd9bd", rim: "#ff6a2b", sky: "#ffb595", ground: "#1d0e0a", accent: "#ff7a35", accent2: "#ffc247" },
  rocket: { camera: [13.5, 6.2, 13.5], target: [0, 3.4, 0], fog: "#080d18", sun: "#e2eaff", rim: "#7aa2ff", sky: "#a9bcff", ground: "#0a1420", accent: "#7aa2ff", accent2: "#1ae4e4" },
};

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
}: Props) {
  const s = SCENE[theme];
  const noise = useMemo(() => createNoise(seedFrom(`${theme}:${seedText || "kendeliboso"}`)), [theme, seedText]);
  const path = useMemo(() => pathPoints(theme, noise), [theme, noise]);
  const labels = useRef<(HTMLDivElement | null)[]>([]);

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: s.camera, fov: 38, near: 0.1, far: 200 }}
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true }}
        frameloop={reduceMotion ? "demand" : "always"}
        aria-label={`Aperçu 3D de la montagne « ${projectName || "Nouvelle montagne"} »`}
        role="img"
      >
        <fog attach="fog" args={[s.fog, 16, 34]} />
        <ResponsiveFov />
        {mode ? (
          <CameraDirector
            mode={mode}
            focus={focus}
            camps={camps}
            path={path}
            progress={progress ?? 0}
            home={s.camera}
            homeTarget={s.target}
            reduceMotion={reduceMotion}
            onFrame={onFrame}
            onUserControl={onUserControl}
          />
        ) : (
          <CameraRig position={s.camera} reduceMotion={reduceMotion} />
        )}
        <hemisphereLight args={[s.sky, s.ground, 0.6]} />
        <directionalLight position={[6, 10, 4]} intensity={2} color={s.sun} />
        <directionalLight position={[-7, 3, -6]} intensity={1.1} color={s.rim} />
        <Stars radius={60} depth={30} count={theme === "rocket" ? 4000 : 1800} factor={3} saturation={0} fade speed={reduceMotion ? 0 : 0.6} />
        <World theme={theme} noise={noise} path={path} camps={camps} activeCamp={activeCamp} reduceMotion={reduceMotion} labels={labels} progress={progress} />
        <HoloRings color={s.accent} reduceMotion={reduceMotion} />
        <OrbitControls
          makeDefault
          target={s.target}
          autoRotate={!reduceMotion && (!mode || ((mode === "orbital" || mode === "satellite") && !focus))}
          autoRotateSpeed={mode === "satellite" ? 0.25 : 0.45}
          enablePan={false}
          enableDamping
          minDistance={mode ? 1.4 : 8}
          maxDistance={mode ? 30 : 24}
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
              className="absolute left-0 top-0 opacity-0 will-change-transform"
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

/** Canvas en portrait (mobile) : on élargit le champ pour garder toute l'île. */
function ResponsiveFov() {
  const get = useThree((st) => st.get);
  const aspect = useThree((st) => st.size.width / st.size.height);
  useEffect(() => {
    const camera = get().camera as THREE.PerspectiveCamera;
    camera.fov = aspect < 1 ? Math.min(70, 38 / Math.pow(aspect, 0.75)) : 38;
    camera.updateProjectionMatrix();
    get().invalidate();
  }, [get, aspect]);
  return null;
}

/** Changement de thème : la caméra glisse vers le cadrage du nouveau décor. */
function CameraRig({ position, reduceMotion }: { position: Vec3; reduceMotion: boolean }) {
  const get = useThree((st) => st.get);
  const flying = useRef(false);
  const goal = useMemo(() => new THREE.Vector3(...position), [position]);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false; // cadrage initial : déjà donné par <Canvas camera>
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
  const frameNear = (t: number, back: number, up: number, look = 0) => {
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
      goalPos.set(0.4, 21, 1.2);
      goalTarget.set(0, 0.6, 0);
    } else if (mode === "orbital") {
      goalPos.set(...home);
      goalTarget.set(...homeTarget);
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
  }, [mode, focus?.key, p, reduceMotion, controls, path]);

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
  progress,
}: {
  theme: AscensionTheme;
  noise: Noise;
  path: Vec3[];
  camps: PreviewCamp[];
  activeCamp: number | null;
  reduceMotion: boolean;
  labels: LabelRefs;
  progress?: number;
}) {
  const s = SCENE[theme];
  const terrain = useMemo(() => buildTerrain(theme, noise), [theme, noise]);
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
  useFrame(({ camera, size }, dt) => {
    const g = group.current;
    if (!g) return;
    born.current = Math.min(1, born.current + dt * 1.4);
    const e = 1 - Math.pow(1 - born.current, 3);
    g.scale.setScalar(0.82 + 0.18 * e);
    g.position.y = -0.8 * (1 - e);
    g.updateMatrixWorld();

    // Projection des étiquettes : point 3D au-dessus du camp → pixels du canvas.
    const orbit = theme === "rocket";
    camps.forEach((camp, i) => {
      const el = labels.current[i];
      if (!el) return;
      const [x, y, z] = pointAt(path, camp.threshold / 100);
      const lift = orbit ? 0.1 : (camp.threshold === 100 ? 0.75 : 0.5) + 0.22;
      tmp.set(x + (orbit ? 0.62 : 0), y + lift, z).applyMatrix4(g.matrixWorld);
      const dist = camera.position.distanceTo(tmp);
      tmp.project(camera);
      if (tmp.z > 1) {
        el.style.opacity = "0";
        return;
      }
      const px = ((tmp.x + 1) / 2) * size.width;
      const py = ((1 - tmp.y) / 2) * size.height;
      const k = Math.min(1.2, Math.max(0.85, 14 / dist));
      el.style.transform = `translate(${px}px, ${py}px) scale(${k}) translate(${orbit ? "0, -50%" : "-50%, -100%"})`;
      el.style.transformOrigin = "0 0";
      el.style.opacity = "1";
    });
  });

  return (
    <group ref={group}>
      <mesh geometry={terrain}>
        <meshStandardMaterial vertexColors flatShading roughness={0.92} metalness={0.02} />
      </mesh>
      <mesh geometry={underside}>
        <meshStandardMaterial vertexColors flatShading roughness={1} />
      </mesh>

      <AscensionPath points={path} from={s.accent} to={s.accent2} />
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
        />
      ))}

      {theme === "mountain" && <Clouds reduceMotion={reduceMotion} />}
      {theme === "volcano" && <Lava noise={noise} reduceMotion={reduceMotion} />}
      {theme === "rocket" && <LaunchSite noise={noise} reduceMotion={reduceMotion} />}
    </group>
  );
}

/* ─────────────────────────── Géométries ─────────────────────────── */

function buildTerrain(theme: AscensionTheme, noise: Noise) {
  const size = ISLAND_RADIUS * 2.2;
  const g = new THREE.PlaneGeometry(size, size, 160, 160);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    let y: number;
    if (r > ISLAND_RADIUS) {
      // Bord de l'île : on ramène le carré sur un disque, avec une petite lèvre.
      x *= ISLAND_RADIUS / r;
      z *= ISLAND_RADIUS / r;
      y = -0.14;
    } else {
      y = heightAt(theme, noise, x, z);
    }
    pos.setXYZ(i, x, y, z);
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
  const g = new THREE.ConeGeometry(ISLAND_RADIUS, height, 48, 7, true);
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
      const k = 1 + 0.28 * noise.noise(x * 1.3 + 9, z * 1.3 + y * 0.8) * (1 - depth * 0.6);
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

function AscensionPath({ points, from, to }: { points: Vec3[]; from: string; to: string }) {
  const { core, glow } = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const make = (radius: number) => {
      const tubular = 360;
      const radial = 6;
      const g = new THREE.TubeGeometry(curve, tubular, radius, radial, false);
      const colors = new Float32Array(g.attributes.position.count * 3);
      const a = new THREE.Color(from);
      const b = new THREE.Color(to);
      const c = new THREE.Color();
      for (let i = 0; i < g.attributes.position.count; i++) {
        c.copy(a).lerp(b, Math.floor(i / (radial + 1)) / tubular);
        colors.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      return g;
    };
    return { core: make(0.03), glow: make(0.09) };
  }, [points, from, to]);
  useEffect(
    () => () => {
      core.dispose();
      glow.dispose();
    },
    [core, glow],
  );

  return (
    <group>
      <mesh geometry={core}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      <mesh geometry={glow}>
        <meshBasicMaterial vertexColors toneMapped={false} transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Climber({ points, color, reduceMotion, at }: { points: Vec3[]; color: string; reduceMotion: boolean; at?: number }) {
  const ref = useRef<THREE.Group>(null);
  const rest = at ?? 0.12;
  useFrame(({ clock }) => {
    if (!ref.current) return;
    if (at !== undefined) {
      // Progression réelle : il reste à sa place et respire légèrement.
      const [x, y, z] = pointAt(points, at);
      ref.current.position.set(x, y + (reduceMotion ? 0 : Math.sin(clock.elapsedTime * 2) * 0.04), z);
      return;
    }
    const t = reduceMotion ? rest : (clock.elapsedTime * 0.045) % 1;
    ref.current.position.set(...pointAt(points, t));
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
      <pointLight color={color} intensity={3} distance={2.5} decay={2} />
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
}: {
  theme: AscensionTheme;
  position: Vec3;
  threshold: number;
  active: boolean;
  reached?: boolean;
  accent: string;
  reduceMotion: boolean;
}) {
  const ring = useRef<THREE.Mesh>(null);
  const summit = threshold === 100;

  useFrame(({ clock }) => {
    if (!ring.current) return;
    const pulse = reduceMotion ? 0 : (Math.sin(clock.elapsedTime * 3) + 1) / 2;
    const base = active ? 1.6 : 1;
    ring.current.scale.setScalar(base + pulse * (active ? 0.5 : 0.15));
    (ring.current.material as THREE.MeshBasicMaterial).opacity = active ? 0.9 : 0.45 + pulse * 0.2;
  });

  const isOrbit = theme === "rocket";
  const flagH = summit ? 0.75 : 0.5;

  return (
    <group position={position}>
      {isOrbit ? (
        // Fusée : chaque camp est une orbite franchie
        <mesh ref={ring} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.55, 0.018, 8, 64]} />
          <meshBasicMaterial color={accent} transparent toneMapped={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ) : (
        <>
          <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
            <ringGeometry args={[0.13, 0.18, 32]} />
            <meshBasicMaterial color={accent} transparent toneMapped={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          {/* Mât */}
          <mesh position={[0, flagH / 2, 0]}>
            <cylinderGeometry args={[0.012, 0.012, flagH, 6]} />
            <meshStandardMaterial color="#dfe9ea" metalness={0.6} roughness={0.3} />
          </mesh>
          {/* Fanion */}
          <Flag height={flagH} color={summit || reached ? SUMMIT_COLOR : accent} big={summit} reduceMotion={reduceMotion} />
        </>
      )}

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

function Lava({ noise, reduceMotion }: { noise: Noise; reduceMotion: boolean }) {
  const floor = heightAt("volcano", noise, 0, 0) + 0.06;
  const light = useRef<THREE.PointLight>(null);
  const points = useRef<THREE.Points>(null);
  const COUNT = 180;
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
  }, [noise, floor]);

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

function LaunchSite({ noise, reduceMotion }: { noise: Noise; reduceMotion: boolean }) {
  const ground = heightAt("rocket", noise, 0, 0);
  const flame = useRef<THREE.Mesh>(null);
  const rocket = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (reduceMotion) return;
    const t = clock.elapsedTime;
    if (flame.current) flame.current.scale.set(1, 0.85 + Math.sin(t * 30) * 0.12 + Math.sin(t * 13) * 0.08, 1);
    if (rocket.current) rocket.current.position.x = Math.sin(t * 40) * 0.004; // vibration moteur
  });

  const padTop = ground + 0.12;
  return (
    <group>
      {/* Plateforme */}
      <mesh position={[0, ground + 0.06, 0]}>
        <cylinderGeometry args={[1.15, 1.3, 0.12, 40]} />
        <meshStandardMaterial color="#26353a" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, padTop + 0.005, 0]}>
        <ringGeometry args={[0.85, 0.92, 64]} />
        <meshBasicMaterial color="#7aa2ff" toneMapped={false} />
      </mesh>

      {/* Fusée */}
      <group ref={rocket} position={[0, padTop, 0]}>
        <mesh position={[0, 1.25, 0]}>
          <cylinderGeometry args={[0.26, 0.3, 1.9, 28]} />
          <meshStandardMaterial color="#eef4f6" metalness={0.35} roughness={0.35} />
        </mesh>
        <mesh position={[0, 2.55, 0]}>
          <coneGeometry args={[0.26, 0.75, 28]} />
          <meshStandardMaterial color="#1ae4e4" emissive="#1ae4e4" emissiveIntensity={0.25} metalness={0.3} roughness={0.3} />
        </mesh>
        <mesh position={[0, 1.75, 0.255]}>
          <circleGeometry args={[0.09, 20]} />
          <meshBasicMaterial color="#9fe9ff" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.85, 0]}>
          <torusGeometry args={[0.295, 0.025, 8, 32]} />
          <meshBasicMaterial color="#7aa2ff" toneMapped={false} />
        </mesh>
        {[0, 1, 2].map((i) => (
          <group key={i} rotation={[0, (i / 3) * Math.PI * 2, 0]}>
            <mesh position={[0.36, 0.42, 0]}>
              <boxGeometry args={[0.22, 0.5, 0.035]} />
              <meshStandardMaterial color="#38ea9c" metalness={0.3} roughness={0.4} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.2, 0]}>
          <cylinderGeometry args={[0.16, 0.24, 0.22, 20]} />
          <meshStandardMaterial color="#2a3236" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh ref={flame} position={[0, -0.05, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.16, 0.5, 20]} />
          <meshBasicMaterial color="#ffb347" transparent opacity={0.85} toneMapped={false} blending={THREE.AdditiveBlending} />
        </mesh>
        <pointLight position={[0, -0.2, 0]} color="#ff9a3c" intensity={6} distance={3} decay={2} />
      </group>

      {/* Tour de lancement */}
      <group position={[0.95, padTop, 0]}>
        {[-0.14, 0.14].map((z) => (
          <mesh key={z} position={[0, 1.5, z]}>
            <boxGeometry args={[0.05, 3, 0.05]} />
            <meshStandardMaterial color="#5c6b72" metalness={0.7} roughness={0.4} />
          </mesh>
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[0, 0.3 + i * 0.36, 0]}>
            <boxGeometry args={[0.04, 0.04, 0.3]} />
            <meshStandardMaterial color="#5c6b72" metalness={0.7} roughness={0.4} />
          </mesh>
        ))}
        <mesh position={[-0.33, 2.2, 0]}>
          <boxGeometry args={[0.6, 0.05, 0.08]} />
          <meshStandardMaterial color="#7aa2ff" emissive="#7aa2ff" emissiveIntensity={0.4} />
        </mesh>
      </group>

      {/* Planète lointaine */}
      <group position={[-10, 7.5, -15]}>
        <mesh>
          <sphereGeometry args={[1.6, 32, 32]} />
          <meshStandardMaterial color="#4b5fae" roughness={0.9} emissive="#1a2250" emissiveIntensity={0.5} />
        </mesh>
        <mesh rotation={[1.2, 0.2, 0]}>
          <ringGeometry args={[2.1, 2.9, 64]} />
          <meshBasicMaterial color="#9fb6ff" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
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
