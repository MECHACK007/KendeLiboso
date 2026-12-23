"use client";

/**
 * La Montagne — vue principale d'un projet (CDCF §3, navigation 3D immersive).
 * Scène plein écran, HUD en verre dépoli : progression, itinéraire des camps
 * (vol vers un camp au clic), 4 modes de caméra (touches 1 à 4), mini-carte
 * holographique, réduction de mouvement mémorisée dans le profil, repli 2D.
 * Après une fusion du chef, la fenêtre après fusion s'ouvre une fois par membre.
 * Au sommet (projet COMPLETED), la fenêtre « Sommet atteint » s'ouvre une fois
 * par membre, après celle de la fusion.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { MiniMap, type MiniMapHandle } from "@/components/ascension/MiniMap";
import { MergeWindow } from "@/components/projects/MergeWindow";
import { SummitWindow } from "@/components/summit/SummitWindow";
import { MountainArt } from "@/components/ascension/MountainArt";
import { ThemeIcon } from "@/components/ascension/ThemeIcon";
import { CAMP_THRESHOLDS, THEMES } from "@/components/ascension/themes";
import { formatShort, useMediaQuery, useToday, useWebglSupport } from "@/lib/clientHooks";
import type { CameraMode, MergeEvent, Milestone, Project, ProjectRole } from "@/lib/types";
import { markMergesSeen, watchUnseenMerges } from "@/services/merges";
import { getProfile, saveCameraPrefs } from "@/services/profile";
import { roleIn, watchMilestones, watchProject } from "@/services/projects";
import { hasSeenSummit, isSummitReached, markSummitSeen } from "@/services/summit";

const AscensionPreview = dynamic(() => import("@/components/ascension/AscensionPreview"), {
  ssr: false,
  loading: () => <SceneLoading />,
});

const MODES: { key: CameraMode; label: string; hint: string }[] = [
  { key: "satellite", label: "Satellite", hint: "Vue du dessus" },
  { key: "orbital", label: "Orbitale", hint: "Tour de la montagne" },
  { key: "ascension", label: "Ascension", hint: "Remonter le sentier" },
  { key: "macro", label: "Macro", hint: "Gros plan sur la cordée" },
];

const ROLE_LABEL: Record<ProjectRole, string> = { admin: "Admin", collaborator: "Collaborateur", observer: "Observateur" };
const SUMMIT = "#38ea9c";

export function ProjectMountain() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const today = useToday();
  const webgl = useWebglSupport();
  const osReduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const wide = useMediaQuery("(min-width: 640px)");

  const [project, setProject] = useState<{ id: string; data: Project | null } | null>(null);
  const [milestones, setMilestones] = useState<{ id: string; list: Milestone[] } | null>(null);
  const [mode, setMode] = useState<CameraMode>("orbital");
  const [userReduce, setUserReduce] = useState<boolean | null>(null);
  const [focus, setFocus] = useState<{ camp: number; key: number } | null>(null);
  // Appareil trop lent même en qualité légère : repli sur le dessin 2D (projet concerné).
  const [slow3d, setSlow3d] = useState<string | null>(null);
  // Itinéraire : ouvert par défaut sur grand écran, replié sur mobile.
  const [campsOpen, setCampsOpen] = useState<boolean | null>(null);
  const showCamps = campsOpen ?? wide;
  const map = useRef<MiniMapHandle>(null);
  // Mise en page téléphone : hauteur de la scène (jusqu'au bas de l'écran) et
  // bandes couvertes par la carte en haut et les commandes en bas.
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [sceneTop, setSceneTop] = useState<number | null>(null);
  const [insets, setInsets] = useState({ top: 0, bottom: 0 });
  // Fenêtre après fusion : fusions pas encore vues, et celles déjà marquées ou fermées.
  const [merges, setMerges] = useState<{ projectId: string; events: MergeEvent[] } | null>(null);
  const marked = useRef(new Set<string>());
  const dismissed = useRef(new Set<string>());

  useEffect(() => watchProject(projectId, (data) => setProject({ id: projectId, data })), [projectId]);

  // Fenêtre du sommet : true = à montrer, false = déjà vue ou fermée.
  const [summit, setSummit] = useState<{ projectId: string; show: boolean } | null>(null);
  const reached = project?.id === projectId && !!project.data && isSummitReached(project.data);
  useEffect(() => {
    if (!user || !reached) return;
    let alive = true;
    hasSeenSummit(projectId, user.uid).then((seen) => {
      // Marque illisible (null) : on n'ouvre pas la fenêtre au hasard.
      if (alive) setSummit((cur) => (cur?.projectId === projectId ? cur : { projectId, show: seen === false }));
    });
    return () => {
      alive = false;
    };
  }, [projectId, user, reached]);
  const summitMarked = useRef<string | null>(null);
  const markSummit = useCallback(() => {
    if (!user || summitMarked.current === projectId) return;
    summitMarked.current = projectId;
    markSummitSeen(projectId, user.uid);
  }, [projectId, user]);
  const closeSummit = useCallback(() => {
    markSummit();
    setSummit({ projectId, show: false });
  }, [markSummit, projectId]);
  useEffect(() => watchMilestones(projectId, (list) => setMilestones({ id: projectId, list })), [projectId]);

  // Fusions du chef pas encore vues : une fusion faite pendant la visite s'ajoute à la fenêtre ouverte.
  useEffect(() => {
    if (!user) return;
    return watchUnseenMerges(projectId, user.uid, (events) => {
      const fresh = events.filter((e) => !dismissed.current.has(e.id));
      setMerges((cur) => {
        const base = cur?.projectId === projectId ? cur.events : [];
        const known = new Set(base.map((e) => e.id));
        const added = fresh.filter((e) => !known.has(e.id));
        if (cur?.projectId === projectId && added.length === 0) return cur;
        return { projectId, events: [...base, ...added] };
      });
    });
  }, [projectId, user]);

  const markSeen = useCallback(
    (ids: string[]) => {
      if (!user) return;
      const todo = ids.filter((id) => !marked.current.has(id));
      todo.forEach((id) => marked.current.add(id));
      if (todo.length) markMergesSeen(projectId, user.uid, todo).catch(() => {});
    },
    [projectId, user],
  );

  // Préférences de caméra mémorisées (profil).
  useEffect(() => {
    if (!user) return;
    let alive = true;
    getProfile(user.uid)
      .then((profile) => {
        const prefs = profile?.cameraPrefs;
        if (!alive || !prefs) return;
        if (prefs.defaultMode) setMode(prefs.defaultMode);
        if (typeof prefs.reduceMotion === "boolean") setUserReduce(prefs.reduceMotion);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user]);

  const reduceMotion = userReduce ?? osReduce;

  const persist = useCallback(
    (next: { mode?: CameraMode; reduce?: boolean }) => {
      if (!user) return;
      saveCameraPrefs(user.uid, { defaultMode: next.mode ?? mode, reduceMotion: next.reduce ?? reduceMotion }).catch(() => {});
    },
    [user, mode, reduceMotion],
  );

  const chooseMode = useCallback(
    (m: CameraMode) => {
      setFocus(null);
      setMode(m);
      persist({ mode: m });
    },
    [persist],
  );

  const flyTo = useCallback((camp: number) => setFocus({ camp, key: Date.now() }), []);

  // Touches 1 à 4 : modes de caméra ; Échap : quitter le vol vers un camp.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest("input, textarea, select, [contenteditable=true]")) return;
      const i = ["1", "2", "3", "4"].indexOf(e.key);
      if (i >= 0) chooseMode(MODES[i].key);
      if (e.key === "Escape") setFocus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chooseMode]);

  const mergeEvents = useMemo(() => (merges?.projectId === projectId ? merges.events : []), [merges, projectId]);
  const closeMerges = useCallback(() => {
    const ids = mergeEvents.map((e) => e.id);
    ids.forEach((id) => dismissed.current.add(id));
    markSeen(ids);
    setMerges({ projectId, events: [] });
  }, [mergeEvents, markSeen, projectId]);

  const onFrame = useCallback((v: { x: number; z: number; tx: number; tz: number }) => map.current?.setView(v), []);
  const onUserControl = useCallback(() => setFocus(null), []);
  const onLowPerformance = useCallback(() => setSlow3d(projectId), [projectId]);

  // Hauteur de la scène : de son bord haut (sous les en-têtes, plus hauts sur
  // téléphone où la navigation passe à la ligne) jusqu'au bas de l'écran.
  const loaded = project?.id === projectId && !!project.data;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setSceneTop(Math.round(el.getBoundingClientRect().top + window.scrollY));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [loaded]);

  // Zone libre de la scène sur téléphone : la caméra cadre l'île entre la carte et les commandes.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || wide) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const top = card.current ? Math.max(0, card.current.getBoundingClientRect().bottom - box.top) : 0;
      const bottom = dock.current ? Math.max(0, box.bottom - dock.current.getBoundingClientRect().top) : 0;
      setInsets((cur) => (Math.abs(cur.top - top) < 2 && Math.abs(cur.bottom - bottom) < 2 ? cur : { top: Math.round(top), bottom: Math.round(bottom) }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    [el, card.current, dock.current].forEach((n) => n && ro.observe(n));
    return () => ro.disconnect();
  }, [loaded, wide]);

  // ── États de chargement ──
  const current = project?.id === projectId ? project : null;
  if (!current) return <SceneLoading full />;
  if (!current.data) return <NotFound />;

  const p = current.data;
  const theme = p.ascensionTheme;
  const info = THEMES[theme];
  const progress = Math.round(Math.min(100, Math.max(0, p.progress ?? 0)));
  const role = user ? roleIn(p, user.uid) : "observer";
  const list = milestones?.id === projectId ? milestones.list : [];
  const camps = CAMP_THRESHOLDS.map((threshold, i) => {
    const m = list.find((x) => x.threshold === threshold);
    return { threshold, name: m?.name ?? info.camps[i], completedAt: m?.completedAt };
  });
  const next = camps.find((c) => progress < c.threshold);
  const days = daysUntil(p, today);
  const lastMerge = mergeEvents[mergeEvents.length - 1];
  // Le trigger recalcule les compteurs juste après le webhook : en attendant, on prend ceux de la fusion.
  const tasksTotal = p.tasksTotal ?? lastMerge?.tasksTotal ?? 0;
  const tasksDone =
    lastMerge && tasksTotal === lastMerge.tasksTotal ? Math.max(p.tasksDone ?? 0, lastMerge.tasksDone) : (p.tasksDone ?? 0);
  const remaining = Math.max(0, tasksTotal - tasksDone);
  const flat = webgl === false || slow3d === projectId;

  const toggleReduce = () => {
    setUserReduce(!reduceMotion);
    persist({ reduce: !reduceMotion });
  };
  const cameraModes = (
    <div role="radiogroup" aria-label="Mode de caméra" className="hud flex p-1 max-sm:flex-1">
      {MODES.map((m, i) => {
        const on = mode === m.key && !focus;
        return (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={mode === m.key}
            title={`${m.hint} (touche ${i + 1})`}
            onClick={() => chooseMode(m.key)}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition max-sm:flex-1 sm:px-3 sm:text-sm ${
              on ? "bg-white text-black" : mode === m.key ? "bg-white/25 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"
            }`}
          >
            <kbd className={`hidden rounded px-1 font-mono text-[10px] sm:inline ${on ? "bg-black/10" : "bg-white/10"}`}>{i + 1}</kbd>
            {m.label}
          </button>
        );
      })}
    </div>
  );
  const retry3d = slow3d === projectId && webgl && (
    <button
      type="button"
      onClick={() => setSlow3d(null)}
      title="Cet appareil affichait la 3D trop lentement : la vue 2D l'a remplacée."
      className="hud pointer-events-auto px-3 py-1.5 text-xs text-white/75 transition hover:text-white max-sm:self-start"
    >
      Vue 2D (appareil lent) · Réessayer la 3D
    </button>
  );

  return (
    <div
      ref={root}
      className="relative isolate flex min-h-[calc(100dvh-7.5rem)] flex-1 overflow-hidden"
      style={{ background: info.background, ...(sceneTop !== null ? { minHeight: `max(22rem, calc(100dvh - ${sceneTop}px))` } : {}) }}
    >
      {/* ── Scène ── */}
      <div className="absolute inset-0">
        {flat ? (
          <div className="flex h-full items-end justify-center">
            <MountainArt theme={theme} seedText={p.name} progress={progress} animate={!reduceMotion} className="h-[70%] w-full max-w-5xl" />
          </div>
        ) : webgl ? (
          <AscensionPreview
            theme={theme}
            seedText={p.name}
            projectName={p.name}
            camps={camps}
            activeCamp={focus?.camp ?? null}
            reduceMotion={reduceMotion}
            progress={progress}
            mode={mode}
            focus={focus}
            onCampClick={flyTo}
            onFrame={onFrame}
            onUserControl={onUserControl}
            onLowPerformance={onLowPerformance}
            insets={wide ? undefined : insets}
          />
        ) : null}
      </div>

      {/* Voile pour la lisibilité du HUD */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.45)_100%)]" />

      {/* ── HUD ── */}
      <div className="pointer-events-none relative z-10 flex w-full flex-col justify-between gap-4 p-3 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Carte d'identité de la montagne */}
          <section ref={card} className="hud pointer-events-auto w-full max-w-sm p-3 sm:p-5" aria-labelledby="mountain-title">
            <div className="flex items-center gap-2 text-[11px] text-white/70">
              <ThemeIcon theme={theme} color={info.accent} size={15} />
              {info.label}
              <span className="text-white/30">·</span>
              {ROLE_LABEL[role]}
              {p.status === "ARCHIVED" && <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5">Archivée</span>}
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <h1 id="mountain-title" className="mt-1 min-w-0 truncate text-lg font-bold leading-tight text-white sm:mt-1.5 sm:whitespace-normal sm:text-2xl">
                {p.name}
              </h1>
              {/* Téléphone : le pourcentage tient sur la ligne du titre */}
              <p className="shrink-0 text-2xl font-bold tabular-nums text-white sm:hidden">
                {progress}
                <span className="text-sm text-white/50"> %</span>
              </p>
            </div>
            {p.description && <p className="mt-1 line-clamp-2 text-sm text-white/60 max-sm:hidden">{p.description}</p>}

            <div className="mt-4 flex items-end justify-between max-sm:hidden">
              <p className="text-3xl font-bold tabular-nums text-white sm:text-4xl">
                {progress}
                <span className="text-lg text-white/50"> %</span>
              </p>
              <p className="text-right text-xs text-white/60">
                {p.tasksTotal ? `${p.tasksDone ?? 0}/${p.tasksTotal} tâches` : "Aucune tâche"}
                <br />
                {progress >= 100 ? "Sommet atteint 🏁" : days === null ? "Sans date cible" : countdown(days)}
              </p>
            </div>
            <div className="relative mt-2 h-1.5 rounded-full bg-white/10">
              <div
                className="h-full rounded-full transition-[width] duration-1000"
                style={{ width: `${progress}%`, background: progress >= 100 ? SUMMIT : `linear-gradient(90deg, ${info.accent}, ${SUMMIT})` }}
              />
              {[25, 50, 75].map((th) => (
                <span key={th} className="absolute top-1/2 h-2.5 w-0.5 -translate-y-1/2 rounded bg-black/60" style={{ left: `${th}%` }} />
              ))}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3 sm:mt-3">
              {next ? (
                <p className="min-w-0 truncate text-xs text-white/75 sm:text-sm">
                  Prochain camp : <button type="button" onClick={() => flyTo(camps.indexOf(next))} className="font-medium text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">{next.name}</button>
                  <span className="text-white/45"> · {next.threshold} %</span>
                </p>
              ) : (
                <span />
              )}
              {/* Téléphone : tâches et compte à rebours en abrégé */}
              <p className="shrink-0 text-[11px] text-white/60 tabular-nums sm:hidden">
                {p.tasksTotal ? `${p.tasksDone ?? 0}/${p.tasksTotal} tâches` : "Aucune tâche"}
                {shortCountdown(progress, days) && <span className="text-white/40"> · {shortCountdown(progress, days)}</span>}
              </p>
            </div>
            <div className="mt-4 flex gap-2 max-sm:hidden">
              <Link href={`/projects/${p.id}/tasks`} className="rounded-lg bg-white/10 px-3 py-2 text-sm text-white transition hover:bg-white/20">
                Tâches
              </Link>
              <Link href={`/projects/${p.id}/dashboard`} className="rounded-lg px-3 py-2 text-sm text-white/70 transition hover:text-white">
                Vue d&apos;Élan
              </Link>
            </div>
          </section>

          {/* Modes de caméra */}
          {/* Grand écran : en haut à droite. Téléphone : en bas (sous la scène), voir plus loin. */}
          {wide && (
            <div className="pointer-events-auto flex flex-col items-end gap-2">
              {cameraModes}
              <button type="button" aria-pressed={reduceMotion} onClick={toggleReduce} className="hud px-3 py-1.5 text-xs text-white/75 transition hover:text-white">
                {reduceMotion ? "Mouvement réduit : activé" : "Réduire le mouvement"}
              </button>
              {retry3d}
            </div>
          )}
        </div>

        <div ref={dock} className="flex flex-col gap-2 sm:gap-3">
          {/* Téléphone : caméras et mouvement au pouce, au-dessus de l'itinéraire */}
          {!wide && (
            <div className="pointer-events-auto flex items-center gap-2">
              {cameraModes}
              <button
                type="button"
                aria-pressed={reduceMotion}
                aria-label={reduceMotion ? "Mouvement réduit : activé" : "Réduire le mouvement"}
                title={reduceMotion ? "Mouvement réduit : activé" : "Réduire le mouvement"}
                onClick={toggleReduce}
                className={`hud flex h-10 w-10 shrink-0 items-center justify-center transition ${reduceMotion ? "text-white" : "text-white/70 hover:text-white"}`}
              >
                <MotionIcon reduced={reduceMotion} />
              </button>
            </div>
          )}
          {!wide && retry3d}
        <div className="flex flex-wrap items-end justify-between gap-3">
          {/* Itinéraire : les camps de base */}
          <section className="hud pointer-events-auto w-full max-w-sm p-3 sm:p-4" aria-labelledby="route-title">
            <button
              type="button"
              onClick={() => setCampsOpen(!showCamps)}
              aria-expanded={showCamps}
              className="flex w-full items-center justify-between text-left"
            >
              <h2 id="route-title" className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">
                Itinéraire
              </h2>
              <span className="text-xs text-white/50">{showCamps ? "Masquer" : "Afficher"}</span>
            </button>
            {showCamps && (
              <ol className="mt-3 space-y-1">
                {camps
                  .map((c, i) => ({ c, i }))
                  .reverse()
                  .map(({ c, i }) => {
                    const reached = progress >= c.threshold;
                    const isNext = c === next;
                    const date = reached && c.completedAt ? `Atteint le ${formatShort(c.completedAt.toDate())}` : estimate(p, c.threshold);
                    return (
                      <li key={c.threshold}>
                        <button
                          type="button"
                          onClick={() => flyTo(i)}
                          aria-current={focus?.camp === i ? "location" : undefined}
                          className={`group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/10 ${
                            focus?.camp === i ? "bg-white/15" : ""
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
                              reached ? "border-transparent text-black" : isNext ? "border-white/70 text-white" : "border-white/25 text-white/50"
                            }`}
                            style={reached ? { background: c.threshold === 100 ? SUMMIT : info.accent } : undefined}
                          >
                            {reached ? "✓" : c.threshold}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm ${reached || isNext ? "text-white" : "text-white/60"}`}>{c.name}</span>
                            {date && <span className="block text-[11px] text-white/45">{date}</span>}
                          </span>
                          <span className="text-xs text-white/30 transition group-hover:text-white/80" aria-hidden>
                            ↗
                          </span>
                        </button>
                      </li>
                    );
                  })}
              </ol>
            )}
          </section>

          {/* Mini-carte */}
          {webgl && !flat && (
            <div className="hud pointer-events-auto hidden flex-col items-center gap-2 p-3 sm:flex">
              <MiniMap ref={map} theme={theme} seedText={p.name} progress={progress} onCampClick={flyTo} />
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/45">Carte holo</p>
            </div>
          )}
        </div>

        </div>

        {/* Aide : sur un fond pour rester lisible au-dessus des anneaux de la scène */}
        <p className="pointer-events-none hidden text-center md:block">
          <span className="inline-block rounded-full bg-black/45 px-3 py-1 text-[11px] text-white/55 backdrop-blur-sm">
            Glisse pour tourner · molette pour zoomer · touches 1 à 4 pour changer de caméra · clique un camp pour t&apos;y envoler
          </span>
        </p>
      </div>

      {/* ── Fenêtre après fusion ── */}
      {user && mergeEvents.length > 0 && (
        <MergeWindow
          key={mergeEvents[0].id}
          projectId={p.id}
          uid={user.uid}
          role={role}
          events={mergeEvents}
          remaining={remaining}
          campName={(threshold) => camps.find((c) => c.threshold === threshold)?.name ?? `${threshold} %`}
          accent={info.accent}
          reduceMotion={reduceMotion}
          onSeen={markSeen}
          onClose={closeMerges}
          onShowCamp={(threshold) => {
            closeMerges();
            const i = CAMP_THRESHOLDS.indexOf(threshold as (typeof CAMP_THRESHOLDS)[number]);
            if (i >= 0) flyTo(i);
          }}
        />
      )}

      {/* ── Fenêtre du sommet (après celle de la fusion) ── */}
      {user && mergeEvents.length === 0 && summit?.projectId === p.id && summit.show && (
        <SummitWindow
          projectId={p.id}
          projectName={p.name}
          accent={info.accent}
          reduceMotion={reduceMotion}
          onSeen={markSummit}
          onClose={closeSummit}
        />
      )}
    </div>
  );
}

/* ─────────────────────────── États ─────────────────────────── */

function SceneLoading({ full = false }: { full?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center text-sm text-white/50 ${full ? "min-h-[calc(100dvh-7.5rem)] flex-1" : "h-full"}`}
      role="status"
    >
      <span className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-cyan motion-reduce:animate-none" />
        Formation du relief…
      </span>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <p className="text-5xl" aria-hidden>
        🌫️
      </p>
      <h1 className="text-2xl font-bold">Cette montagne est dans le brouillard</h1>
      <p className="max-w-md text-muted">
        Le projet n&apos;existe pas, ou tu ne fais pas (encore) partie de sa cordée. Demande une invitation à son Admin.
      </p>
      <Link href="/projects" className="rounded-lg bg-linear-to-r from-cyan to-emerald px-5 py-2.5 text-sm font-semibold text-background">
        Retour à mes montagnes
      </Link>
    </div>
  );
}

/* ─────────────────────────── Dates ─────────────────────────── */

function daysUntil(p: Project, today: string | null): number | null {
  if (!p.targetDate || !today) return null;
  const start = new Date(`${today}T00:00:00`).getTime();
  return Math.ceil((p.targetDate.toMillis() - start) / 86_400_000) - 1;
}

/** Compte à rebours abrégé (téléphone) : « J-98 », « Aujourd'hui », « 3 j de retard ». */
function shortCountdown(progress: number, days: number | null): string | null {
  if (progress >= 100) return "Sommet 🏁";
  if (days === null) return null;
  if (days < 0) return `${-days} j de retard`;
  if (days === 0) return "Aujourd'hui";
  return `J-${days}`;
}

/** Icône du bouton de mouvement : vagues (animé) ou pause (mouvement réduit). */
function MotionIcon({ reduced }: { reduced: boolean }) {
  return reduced ? (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <rect x="4" y="3" width="2.6" height="10" rx="1" />
      <rect x="9.4" y="3" width="2.6" height="10" rx="1" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <path d="M2 7c2-2.5 4-2.5 6 0s4 2.5 6 0" />
      <path d="M2 11.5c2-2.5 4-2.5 6 0s4 2.5 6 0" opacity="0.6" />
    </svg>
  );
}

function countdown(days: number) {
  if (days < 0) return `Date dépassée de ${-days} j`;
  if (days === 0) return "Sommet visé aujourd'hui";
  return `Sommet dans ${days} j`;
}

/** Date prévue d'un camp : répartie entre la création et la date cible. */
function estimate(p: Project, threshold: number): string | null {
  if (!p.createdAt || !p.targetDate) return null;
  const start = p.createdAt.toMillis();
  const end = p.targetDate.toMillis();
  if (end <= start) return null;
  return `Prévu le ${formatShort(new Date(start + ((end - start) * threshold) / 100))}`;
}
