/**
 * Réglages du projet — 8e écran de la version stable (22 déc. 2026).
 *
 * Le chef seul modifie : nom, objectif, date cible, thème. Il archive la
 * montagne (lecture seule pour tout le monde) et peut la restaurer.
 * Le dépôt et la branche suivie restent sur l'écran GitHub (Cloud Functions).
 * Voir backend/firestore.rules, match /projects/{projectId}.
 */
import { FirebaseError } from "firebase/app";
import { Timestamp, collection, doc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { THEMES } from "@/components/ascension/themes";
import { db } from "@/lib/firebase";
import type { AscensionTheme, Milestone, Project } from "@/lib/types";

/** Limites, les mêmes que la création et les règles Firestore. */
export const PROJECT_NAME_MIN = 3;
export const PROJECT_NAME_MAX = 80;
export const PROJECT_DESCRIPTION_MAX = 500;

export function isArchived(project: Pick<Project, "status">) {
  return project.status === "ARCHIVED";
}

export interface ProjectSettingsInput {
  name: string;
  description: string;
  /** AAAA-MM-JJ, ou "" pour aucune date. */
  targetDate: string;
  ascensionTheme: AscensionTheme;
}

/** Date cible saisie (fin de journée locale), comme à la création. */
export function targetFromInput(value: string): Date | null {
  return value ? new Date(`${value}T23:59:59`) : null;
}

/**
 * Camps qui portent encore le nom proposé par l'ancien thème, avec le nom du
 * nouveau thème au même seuil. Un camp renommé par le chef garde son nom.
 */
export function campsToRename(milestones: Milestone[], from: AscensionTheme, to: AscensionTheme) {
  if (from === to) return [];
  const oldNames = THEMES[from]?.camps ?? [];
  const newNames = THEMES[to]?.camps ?? [];
  const thresholds = [25, 50, 75, 100];
  return milestones.flatMap((m) => {
    const i = thresholds.indexOf(m.threshold);
    if (i < 0 || m.name !== oldNames[i] || !newNames[i]) return [];
    return [{ id: m.id, name: newNames[i] }];
  });
}

/**
 * Enregistre les réglages, et renomme dans la même écriture les camps qui
 * suivaient encore les noms de l'ancien thème (si demandé).
 */
export async function saveProjectSettings(
  project: Project,
  input: ProjectSettingsInput,
  { renameCamps = [] as { id: string; name: string }[] } = {},
) {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim();
  if (name.length < PROJECT_NAME_MIN) throw new Error(`« Le nom fait au moins ${PROJECT_NAME_MIN} caractères. »`);
  if (name.length > PROJECT_NAME_MAX) throw new Error(`« Le nom fait ${PROJECT_NAME_MAX} caractères au plus. »`);
  if (description.length > PROJECT_DESCRIPTION_MAX)
    throw new Error(`« L'objectif fait ${PROJECT_DESCRIPTION_MAX} caractères au plus. »`);
  if (!THEMES[input.ascensionTheme]) throw new Error("« Thème inconnu. »");

  const target = targetFromInput(input.targetDate);
  if (target && Number.isNaN(target.getTime())) throw new Error("« Date cible invalide. »");

  const batch = writeBatch(db);
  batch.update(doc(db, "projects", project.id), {
    name,
    description: description || null,
    targetDate: target ? Timestamp.fromDate(target) : null,
    ascensionTheme: input.ascensionTheme,
    updatedAt: serverTimestamp(),
  });
  const camps = collection(db, "projects", project.id, "milestones");
  for (const c of renameCamps) batch.update(doc(camps, c.id), { name: c.name, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Archive la montagne : tâches, camps et invitations passent en lecture seule. */
export function archiveProject(projectId: string) {
  return updateDoc(doc(db, "projects", projectId), { status: "ARCHIVED", updatedAt: serverTimestamp() });
}

/**
 * Restaure une montagne archivée : elle revient « au sommet » si le sommet
 * avait été atteint (completedAt posé par le serveur), sinon « en cours ».
 */
export function restoreProject(project: Project) {
  return updateDoc(doc(db, "projects", project.id), {
    status: project.completedAt ? "COMPLETED" : "ACTIVE",
    updatedAt: serverTimestamp(),
  });
}

/** Message lisible pour une écriture refusée. */
export function settingsErrorMessage(err: unknown): string {
  if (err instanceof FirebaseError) {
    if (err.code === "permission-denied")
      return "Modification refusée : seul le chef change les réglages, et une montagne archivée doit d'abord être restaurée.";
    if (err.code === "unavailable") return "Connexion perdue. Réessaie dans un instant.";
  }
  if (err instanceof Error && err.message.startsWith("«")) return err.message.replace(/^« | »$/g, "");
  return "Impossible d'enregistrer les réglages. Réessaie.";
}
