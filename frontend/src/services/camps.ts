/**
 * Camps de base d'une montagne existante — décision du 22 déc. 2026.
 *
 * Un camp est franchi quand la progression du projet atteint son seuil
 * (25, 50, 75, 100 %), comme sur l'écran Montagne 3D. Les tâches rattachées
 * à un camp ne servent qu'à les regrouper. Le statut et la date de
 * franchissement sont écrits par le trigger onTaskWrite (Cloud Functions).
 *
 * Le chef seul modifie un camp : nom, description, et l'ordre des camps pas
 * encore franchis (on échange leurs seuils, leurs tâches les suivent).
 * Voir backend/firestore.rules, section milestones.
 */
import { FirebaseError } from "firebase/app";
import { collection, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { CAMP_THRESHOLDS, THEMES } from "@/components/ascension/themes";
import { db } from "@/lib/firebase";
import type { AscensionTheme, Milestone, Project, Task } from "@/lib/types";

/** Limites, les mêmes que les règles Firestore. */
export const CAMP_NAME_MAX = 40;
export const CAMP_DESCRIPTION_MAX = 280;

/** Un camp est franchi dès que la progression atteint son seuil. */
export function isCampCrossed(progress: number | undefined, threshold: number) {
  return (progress ?? 0) >= threshold;
}

/** Une ligne de l'écran : un seuil, son camp (s'il existe en base) et ses tâches. */
export interface CampRow {
  threshold: number;
  /** null : aucun camp enregistré à ce seuil (ancien projet), on montre le nom du thème. */
  milestone: Milestone | null;
  name: string;
  description: string;
  crossed: boolean;
  tasks: Task[];
}

/**
 * Les quatre camps, dans l'ordre des seuils, avec leurs tâches.
 * S'il y a deux camps au même seuil (cas anormal), le premier est gardé et
 * les tâches du second vont dans « sans camp ».
 */
export function campRows(
  project: Project,
  milestones: Milestone[],
  tasks: Task[],
): { rows: CampRow[]; unassigned: Task[]; progress: number } {
  const progress = projectProgress(project);
  const theme: AscensionTheme = project.ascensionTheme ?? "mountain";
  const defaults = THEMES[theme]?.camps ?? THEMES.mountain.camps;
  const used = new Set<string>();

  const rows = CAMP_THRESHOLDS.map((threshold, i) => {
    const milestone = milestones.find((m) => m.threshold === threshold && !used.has(m.id)) ?? null;
    if (milestone) used.add(milestone.id);
    return {
      threshold,
      milestone,
      name: milestone?.name || defaults[i] || `Camp ${i + 1}`,
      description: milestone?.description ?? "",
      crossed: isCampCrossed(progress, threshold),
      tasks: milestone ? sortTasks(tasks.filter((t) => t.milestoneId === milestone.id)) : [],
    };
  });

  const unassigned = sortTasks(tasks.filter((t) => !t.milestoneId || !used.has(t.milestoneId)));
  return { rows, unassigned, progress };
}

/** Progression du projet (écrite par le trigger), bornée à 0..100. */
export function projectProgress(project: Project) {
  const done = project.tasksDone ?? 0;
  const total = project.tasksTotal ?? 0;
  const raw = project.progress ?? (total > 0 ? (done / total) * 100 : 0);
  return Math.round(Math.min(100, Math.max(0, raw)));
}

function sortTasks(list: Task[]) {
  return [...list].sort((a, b) => a.number - b.number);
}

/** On ne déplace que des camps pas encore franchis, et seulement entre eux. */
export function canSwapCamps(a: CampRow | undefined, b: CampRow | undefined) {
  return !!a && !!b && !!a.milestone && !!b.milestone && !a.crossed && !b.crossed;
}

export interface CampContentInput {
  name: string;
  description: string;
}

function clean(input: CampContentInput) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name) throw new Error("« Le camp a besoin d'un nom. »");
  if (name.length > CAMP_NAME_MAX) throw new Error(`« Le nom fait ${CAMP_NAME_MAX} caractères au plus. »`);
  if (description.length > CAMP_DESCRIPTION_MAX)
    throw new Error(`« La description fait ${CAMP_DESCRIPTION_MAX} caractères au plus. »`);
  return { name, description: description || null };
}

/** Renomme un camp et change sa description (chef). */
export function updateCamp(projectId: string, milestoneId: string, input: CampContentInput) {
  const { name, description } = clean(input);
  return updateDoc(doc(db, "projects", projectId, "milestones", milestoneId), {
    name,
    description,
    updatedAt: serverTimestamp(),
  });
}

/** Recrée un camp manquant à son seuil (projets créés avant les camps). */
export function createCamp(projectId: string, threshold: number, input: CampContentInput) {
  const { name, description } = clean(input);
  const ref = doc(collection(db, "projects", projectId, "milestones"));
  return setDoc(ref, {
    name,
    description,
    threshold,
    order: CAMP_THRESHOLDS.indexOf(threshold as (typeof CAMP_THRESHOLDS)[number]),
    status: "PENDING",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Échange la place de deux camps pas encore franchis : chacun prend le seuil
 * de l'autre, avec son nom, sa description et ses tâches. Une seule écriture
 * groupée, pour qu'il n'y ait jamais deux camps au même seuil.
 */
export function swapCamps(projectId: string, a: CampRow, b: CampRow) {
  if (!canSwapCamps(a, b)) throw new Error("« Seuls les camps pas encore franchis se déplacent. »");
  const batch = writeBatch(db);
  const col = collection(db, "projects", projectId, "milestones");
  const order = (t: number) => CAMP_THRESHOLDS.indexOf(t as (typeof CAMP_THRESHOLDS)[number]);
  batch.update(doc(col, a.milestone!.id), { threshold: b.threshold, order: order(b.threshold), updatedAt: serverTimestamp() });
  batch.update(doc(col, b.milestone!.id), { threshold: a.threshold, order: order(a.threshold), updatedAt: serverTimestamp() });
  return batch.commit();
}

/** Message d'erreur lisible pour une écriture refusée. */
export function campErrorMessage(err: unknown): string {
  if (err instanceof FirebaseError) {
    if (err.code === "permission-denied")
      return "Modification refusée : seul le chef modifie les camps, et un camp franchi ne change plus de place.";
    if (err.code === "unavailable") return "Connexion perdue. Réessaie dans un instant.";
  }
  if (err instanceof Error && err.message.startsWith("«")) return err.message.replace(/^« | »$/g, "");
  return "Impossible d'enregistrer le camp. Réessaie.";
}
