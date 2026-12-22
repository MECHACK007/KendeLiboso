/**
 * Rapports d'Ascension — version simple (22 déc. 2026).
 *
 * Tout est calculé côté navigateur à partir de données déjà lisibles par la
 * cordée (firestore.rules, hasAccess) : tâches, camps et événements de fusion
 * écrits par le webhook GitHub. Aucune fonction serveur ni règle nouvelle.
 * Le rapport hebdomadaire et le rapport d'ascension par IA viendront dans la
 * version suivante.
 *
 * Fonctions pures, sans Firebase ni alias « @/ » : testées seules avec
 * `npm test` (test/reports.test.mjs, Node lit le TypeScript directement).
 */
import type { MergeEvent, Milestone, Project, Task } from "./types";

export const DAY_MS = 86_400_000;
/** Dernières fusions listées sur la page. */
export const RECENT_MERGES_SHOWN = 5;
/** Écart (en jours) sous lequel on parle de « dans les temps ». */
export const ON_TRACK_MARGIN_DAYS = 3;

/** Un horodatage Firestore, ou tout objet qui sait donner ses millisecondes. */
type Stamp = { toMillis(): number } | null | undefined;

function ms(t: Stamp): number | null {
  if (!t || typeof t.toMillis !== "function") return null;
  const v = t.toMillis();
  return Number.isFinite(v) ? v : null;
}

function clampPercent(v: number) {
  return Math.round(Math.min(100, Math.max(0, v)));
}

/* ─────────────────────────── Entrée et sortie ─────────────────────────── */

export interface ReportInput {
  project: Project;
  tasks: Task[];
  merges: MergeEvent[];
  milestones: Milestone[];
  /** Le chef puis les collaborateurs. */
  memberUids: string[];
  /** Seuils des camps (25, 50, 75, 100) et noms par défaut du thème, dans le même ordre. */
  thresholds: readonly number[];
  defaultCampNames: readonly string[];
  /** Heure actuelle en millisecondes. */
  now: number;
}

export interface ProgressPoint {
  t: number;
  progress: number;
}

export interface CampRow {
  key: string;
  name: string;
  /** null pour les tâches sans camp. */
  threshold: number | null;
  done: number;
  open: number;
  crossed: boolean;
  crossedAt: number | null;
}

export interface MemberRow {
  uid: string;
  /** Tâches terminées qui lui sont assignées. */
  done: number;
  /** Tâches encore ouvertes qui lui sont assignées. */
  open: number;
  /** Fusions qui ont terminé au moins une de ses tâches. */
  merges: number;
  lastDoneAt: number | null;
}

export interface MergeRow {
  id: string;
  kind: "merge" | "push";
  prNumber: number | null;
  /** Lien GitHub, seulement s'il pointe vers github.com. */
  url: string | null;
  at: number | null;
  taskCount: number;
  progressBefore: number;
  progressAfter: number;
  camps: string[];
}

export type ScheduleVerdict =
  | "summit" // sommet atteint
  | "no-target" // pas de date cible
  | "overdue" // date cible passée, sommet pas atteint
  | "unknown" // pas encore assez de données pour estimer
  | "ahead"
  | "on-track"
  | "late";

export interface Schedule {
  targetAt: number | null;
  /** Jours restants jusqu'à la date cible (négatif si dépassée). */
  daysLeft: number | null;
  /** Jours écoulés depuis le début de l'ascension. */
  elapsedDays: number;
  /** Rythme moyen, en points de pourcentage par semaine. */
  ratePerWeek: number | null;
  /** Date estimée du sommet au rythme moyen. */
  projectedAt: number | null;
  verdict: ScheduleVerdict;
  /** Écart estimé avec la date cible, en jours (positif = en retard). */
  gapDays: number | null;
}

export interface Report {
  progress: number;
  totals: { total: number; done: number; open: number; inReview: number; inProgress: number; todo: number };
  /** Progression dans le temps : début, avant et après chaque fusion, aujourd'hui. */
  series: ProgressPoint[];
  camps: CampRow[];
  members: MemberRow[];
  /** Tâches terminées sans personne assignée, ou assignées à des personnes parties. */
  unassignedDone: number;
  formerMembersDone: number;
  mergeCount: number;
  recentMerges: MergeRow[];
  schedule: Schedule;
}

/* ─────────────────────────── Calculs ─────────────────────────── */

/** Même calcul que la Vue d'Élan : compteurs du projet, sinon compte des tâches. */
export function currentProgress(project: Project, tasks: Task[]) {
  const total = project.tasksTotal ?? tasks.length;
  const done = project.tasksDone ?? tasks.filter((t) => t.status === "DONE").length;
  return clampPercent(project.progress ?? (total > 0 ? (done / total) * 100 : 0));
}

/** Fusions de la plus ancienne à la plus récente ; celles sans date en dernier. */
function byDate(merges: MergeEvent[]) {
  return [...merges].sort((a, b) => (ms(a.createdAt) ?? Infinity) - (ms(b.createdAt) ?? Infinity));
}

/** Début de l'ascension : création du projet, sinon première fusion, sinon maintenant. */
export function ascentStart(project: Project, merges: MergeEvent[], now: number) {
  const created = ms(project.createdAt);
  const firstMerge = merges.map((m) => ms(m.createdAt)).filter((t): t is number => t !== null);
  const candidates = [created, ...firstMerge].filter((t): t is number => t !== null);
  return candidates.length ? Math.min(...candidates) : now;
}

/**
 * Courbe de progression. La progression ne bouge qu'aux fusions (une tâche
 * n'est Terminée que par GitHub), mais elle peut baisser entre deux fusions
 * quand des tâches sont ajoutées : on garde donc la valeur avant ET après
 * chaque fusion, et on termine sur la progression d'aujourd'hui.
 */
export function progressSeries(project: Project, merges: MergeEvent[], progress: number, now: number): ProgressPoint[] {
  const dated = byDate(merges).filter((m) => ms(m.createdAt) !== null);
  const start = ascentStart(project, dated, now);
  const points: ProgressPoint[] = [{ t: start, progress: clampPercent(dated[0]?.progressBefore ?? 0) }];
  for (const m of dated) {
    const t = ms(m.createdAt) as number;
    points.push({ t, progress: clampPercent(m.progressBefore ?? 0) });
    points.push({ t, progress: clampPercent(m.progressAfter ?? 0) });
  }
  const last = points[points.length - 1];
  if (now > last.t || last.progress !== progress) points.push({ t: Math.max(now, last.t), progress });
  // Deux points identiques à la suite n'apportent rien au tracé.
  return points.filter((p, i) => i === 0 || p.t !== points[i - 1].t || p.progress !== points[i - 1].progress);
}

/** Tâches terminées et ouvertes par camp, du premier camp au sommet, puis « Sans camp ». */
export function campRows(
  tasks: Task[],
  milestones: Milestone[],
  progress: number,
  thresholds: readonly number[],
  defaultNames: readonly string[],
): CampRow[] {
  const rows: CampRow[] = thresholds.map((threshold, i) => {
    const m = milestones.find((x) => x.threshold === threshold);
    return {
      key: m?.id ?? `camp-${threshold}`,
      name: m?.name?.trim() || defaultNames[i] || `Camp ${threshold} %`,
      threshold,
      done: 0,
      open: 0,
      crossed: m?.status === "COMPLETED" || progress >= threshold,
      crossedAt: m?.status === "COMPLETED" ? ms(m.completedAt) : null,
    };
  });
  const byMilestone = new Map<string, CampRow>();
  thresholds.forEach((threshold, i) => {
    const m = milestones.find((x) => x.threshold === threshold);
    if (m) byMilestone.set(m.id, rows[i]);
  });

  const loose: CampRow = { key: "none", name: "Sans camp", threshold: null, done: 0, open: 0, crossed: false, crossedAt: null };
  for (const t of tasks) {
    const row = (t.milestoneId && byMilestone.get(t.milestoneId)) || loose;
    if (t.status === "DONE") row.done += 1;
    else row.open += 1;
  }
  return loose.done + loose.open > 0 ? [...rows, loose] : rows;
}

/**
 * Contributions : tâches terminées et ouvertes par personne assignée (une
 * tâche à deux compte pour chacune), et fusions qui ont terminé au moins une
 * de ses tâches. Celui qui fusionne est toujours le chef (règle du 22 déc.),
 * on ne compte donc pas les fusions par auteur.
 */
export function memberRows(tasks: Task[], merges: MergeEvent[], memberUids: string[]) {
  const rows = new Map<string, MemberRow>(
    memberUids.map((uid) => [uid, { uid, done: 0, open: 0, merges: 0, lastDoneAt: null }]),
  );
  let unassignedDone = 0;
  let formerMembersDone = 0;

  for (const t of tasks) {
    const people = t.assignedTo ?? [];
    if (t.status === "DONE") {
      if (people.length === 0) unassignedDone += 1;
      else if (!people.some((uid) => rows.has(uid))) formerMembersDone += 1;
    }
    for (const uid of people) {
      const row = rows.get(uid);
      if (!row) continue;
      if (t.status === "DONE") {
        row.done += 1;
        const at = ms(t.doneAt);
        if (at !== null && (row.lastDoneAt === null || at > row.lastDoneAt)) row.lastDoneAt = at;
      } else {
        row.open += 1;
      }
    }
  }

  // Assignés au moment de la fusion (écrits dans l'événement), sinon ceux d'aujourd'hui.
  const currentAssignees = new Map(tasks.map((t) => [t.id, t.assignedTo ?? []]));
  for (const m of merges) {
    const people = new Set<string>();
    for (const t of m.tasks ?? []) {
      const list = t.assignedTo?.length ? t.assignedTo : (currentAssignees.get(t.id) ?? []);
      list.forEach((uid) => people.add(uid));
    }
    people.forEach((uid) => {
      const row = rows.get(uid);
      if (row) row.merges += 1;
    });
  }

  const members = [...rows.values()].sort((a, b) => b.done - a.done || b.open - a.open);
  return { members, unassignedDone, formerMembersDone };
}

export function mergeRows(merges: MergeEvent[], limit = RECENT_MERGES_SHOWN): MergeRow[] {
  return byDate(merges)
    .reverse()
    .slice(0, limit)
    .map((m) => ({
      id: m.id,
      kind: m.kind === "push" ? "push" : "merge",
      prNumber: Number.isInteger(m.prNumber) ? (m.prNumber as number) : null,
      url: typeof m.url === "string" && m.url.startsWith("https://github.com/") ? m.url : null,
      at: ms(m.createdAt),
      taskCount: m.tasks?.length ?? m.taskIds?.length ?? 0,
      progressBefore: clampPercent(m.progressBefore ?? 0),
      progressAfter: clampPercent(m.progressAfter ?? 0),
      camps: (m.campsCrossed ?? []).map((c) => c.name?.trim() || `Camp ${c.threshold} %`),
    }));
}

/**
 * Temps restant et estimation au rythme moyen depuis le début de
 * l'ascension. Simple et honnête : si des tâches sont ajoutées, le rythme
 * baisse d'autant. Pas d'estimation sans au moins une fusion.
 */
export function schedule(project: Project, merges: MergeEvent[], progress: number, now: number): Schedule {
  const targetAt = ms(project.targetDate);
  const start = ascentStart(project, merges, now);
  const elapsedDays = Math.max(0, (now - start) / DAY_MS);
  const daysLeft = targetAt === null ? null : Math.ceil((targetAt - now) / DAY_MS);

  const hasMerge = merges.some((m) => ms(m.createdAt) !== null);
  const canEstimate = hasMerge && progress > 0 && progress < 100 && elapsedDays >= 1;
  const ratePerDay = canEstimate ? progress / elapsedDays : null;
  const projectedAt = ratePerDay ? now + ((100 - progress) / ratePerDay) * DAY_MS : null;
  const ratePerWeek = ratePerDay === null ? null : Math.round(ratePerDay * 7 * 10) / 10;

  let verdict: ScheduleVerdict;
  let gapDays: number | null = null;
  if (progress >= 100) verdict = "summit";
  else if (targetAt === null) verdict = projectedAt === null ? "unknown" : "no-target";
  else if (targetAt < now) verdict = "overdue";
  else if (projectedAt === null) verdict = "unknown";
  else {
    gapDays = Math.round((projectedAt - targetAt) / DAY_MS);
    verdict = gapDays < -ON_TRACK_MARGIN_DAYS ? "ahead" : gapDays <= ON_TRACK_MARGIN_DAYS ? "on-track" : "late";
  }
  return { targetAt, daysLeft, elapsedDays, ratePerWeek, projectedAt, verdict, gapDays };
}

export function buildReport(input: ReportInput): Report {
  const { project, tasks, merges, milestones, memberUids, thresholds, defaultCampNames, now } = input;
  const progress = currentProgress(project, tasks);
  const done = tasks.filter((t) => t.status === "DONE").length;
  const { members, unassignedDone, formerMembersDone } = memberRows(tasks, merges, memberUids);

  return {
    progress,
    totals: {
      total: tasks.length,
      done,
      open: tasks.length - done,
      inReview: tasks.filter((t) => t.status === "IN_REVIEW").length,
      inProgress: tasks.filter((t) => t.status === "IN_PROGRESS").length,
      todo: tasks.filter((t) => t.status === "TODO").length,
    },
    series: progressSeries(project, merges, progress, now),
    camps: campRows(tasks, milestones, progress, thresholds, defaultCampNames),
    members,
    unassignedDone,
    formerMembersDone,
    mergeCount: merges.length,
    recentMerges: mergeRows(merges),
    schedule: schedule(project, merges, progress, now),
  };
}
