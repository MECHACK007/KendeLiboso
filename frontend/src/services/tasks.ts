/**
 * Tâches d'un projet — CDCF §4.6, décisions du 22 décembre 2026 :
 * - le chef et les collaborateurs créent des tâches ;
 * - chaque tâche reçoit un numéro court par projet (#task-12), que les
 *   commits et les PR citent pour faire avancer la tâche ;
 * - « Terminée » ne vient que de GitHub (PR fusionnée), jamais à la main.
 *
 * Chaque règle ici a son double dans backend/firestore.rules : l'interface
 * ne propose que ce que les règles acceptent, et les règles tranchent.
 */
import { FirebaseError } from "firebase/app";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Commit, Project, Task, TaskStatus, UserProfile } from "@/lib/types";

/* ─────────────────────────── Constantes partagées ─────────────────────────── */

/** Limites partagées avec firestore.rules (validTaskTitle, validTaskDescription). */
export const TASK_TITLE_MAX = 140;
export const TASK_DESCRIPTION_MAX = 4000;
export const TASK_ASSIGNEES_MAX = 5;

export const STATUS_ORDER: TaskStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];

/** Statuts que l'on peut choisir à la main. DONE est réservé au webhook GitHub. */
export const MANUAL_STATUSES: TaskStatus[] = ["TODO", "IN_PROGRESS", "IN_REVIEW"];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: "À faire",
  IN_PROGRESS: "En cours",
  IN_REVIEW: "En revue",
  DONE: "Terminée",
};

/** Identifiant Firestore d'une tâche à partir de son numéro court. */
export function taskIdFor(number: number) {
  return `task_${number}`;
}

/** Référence à écrire dans un commit ou une PR : « #task-12 ». */
export function taskRef(task: Pick<Task, "number">) {
  return `#task-${task.number}`;
}

/* ─────────────────────────── Droits (miroir des règles) ─────────────────────────── */

export interface TaskRights {
  /** Modifier le titre, la description et le camp. */
  editContent: boolean;
  /** Choisir les personnes assignées (chef uniquement). */
  assign: boolean;
  /** Se l'attribuer : tâche sans personne assignée, collaborateur. */
  claim: boolean;
  /** Passer entre À faire, En cours et En revue. */
  changeStatus: boolean;
  delete: boolean;
}

const NO_RIGHTS: TaskRights = { editContent: false, assign: false, claim: false, changeStatus: false, delete: false };

/** Chef (Admin) et collaborateurs peuvent créer des tâches ; l'observateur regarde. */
export function canCreateTask(project: Project, uid: string) {
  // Montagne archivée : lecture seule (réglages du projet, 22 déc. 2026).
  if (project.status === "ARCHIVED") return false;
  return project.ownerId === uid || (project.members ?? []).includes(uid);
}

export function taskRights(project: Project, task: Task, uid: string): TaskRights {
  const isOwner = project.ownerId === uid;
  const isMember = isOwner || (project.members ?? []).includes(uid);
  // Une tâche terminée est figée : elle a été validée par une fusion sur GitHub.
  // Montagne archivée : lecture seule pour tous.
  if (!isMember || task.status === "DONE" || project.status === "ARCHIVED") return NO_RIGHTS;
  const assigned = task.assignedTo?.includes(uid) ?? false;
  return {
    editContent: isOwner || task.createdBy === uid,
    assign: isOwner,
    claim: !isOwner && (task.assignedTo?.length ?? 0) === 0,
    changeStatus: isOwner || assigned,
    delete: isOwner,
  };
}

/* ─────────────────────────── Lecture ─────────────────────────── */

function toTask(id: string, data: Omit<Task, "id">): Task {
  return { ...data, id, assignedTo: data.assignedTo ?? [] };
}

/** Toutes les tâches d'un projet, du numéro le plus ancien au plus récent. null : accès refusé. */
export function watchTasks(projectId: string, onChange: (tasks: Task[] | null) => void): () => void {
  return onSnapshot(
    query(collection(db, "projects", projectId, "tasks"), orderBy("number")),
    (snap) => onChange(snap.docs.map((d) => toTask(d.id, d.data() as Omit<Task, "id">))),
    (err) => {
      console.error(err);
      onChange(null);
    },
  );
}

/** Une tâche en temps réel. null : introuvable ou accès refusé. */
export function watchTask(projectId: string, taskId: string, onChange: (task: Task | null) => void): () => void {
  return onSnapshot(
    doc(db, "projects", projectId, "tasks", taskId),
    (snap) => onChange(snap.exists() ? toTask(snap.id, snap.data() as Omit<Task, "id">) : null),
    () => onChange(null),
  );
}

/** Derniers commits qui citent la tâche (écrits par le webhook GitHub). */
export function watchTaskCommits(
  projectId: string,
  taskId: string,
  onChange: (commits: (Commit & { id: string })[]) => void,
): () => void {
  return onSnapshot(
    query(
      collection(db, "projects", projectId, "commits"),
      where("linkedTaskRefs", "array-contains", taskId),
      orderBy("createdAt", "desc"),
      limit(10),
    ),
    (snap) => onChange(snap.docs.map((d) => ({ ...(d.data() as Commit), id: d.id }))),
    () => onChange([]),
  );
}

/** Personne de la cordée, pour les avatars et le choix des assignés. */
export interface TeamMember {
  uid: string;
  name: string;
  photoURL: string | null;
  isOwner: boolean;
}

/**
 * Le chef puis les collaborateurs, avec leur nom et leur avatar.
 * Les profils users/{uid} sont lisibles par les personnes qui partagent une
 * montagne (firestore.rules, canReadProfile) : toute la cordée en fait partie.
 */
export async function loadTeam(project: Project): Promise<TeamMember[]> {
  const uids = [project.ownerId, ...(project.members ?? []).filter((u) => u !== project.ownerId)];
  const profiles = await Promise.all(
    uids.map((uid) =>
      getDoc(doc(db, "users", uid))
        .then((s) => (s.exists() ? (s.data() as UserProfile) : null))
        .catch(() => null),
    ),
  );
  return uids.map((uid, i) => ({
    uid,
    name: profiles[i]?.displayName?.trim() || "Grimpeur sans nom",
    photoURL: profiles[i]?.photoURL ?? null,
    isOwner: uid === project.ownerId,
  }));
}

/* ─────────────────────────── Écriture ─────────────────────────── */

export interface NewTaskInput {
  title: string;
  description: string;
  assignedTo: string[];
  milestoneId: string | null;
}

/**
 * Crée une tâche et lui donne le numéro suivant, dans une seule transaction :
 * le compteur passe de N-1 à N et la tâche task_N naît en même temps.
 * Deux personnes qui créent en même temps obtiennent deux numéros différents
 * (Firestore rejoue la transaction de la seconde). Les règles vérifient que
 * le numéro écrit est bien celui du compteur.
 */
export async function createTask(projectId: string, uid: string, input: NewTaskInput): Promise<Task> {
  const counterRef = doc(db, "projects", projectId, "counters", "tasks");

  const number = await runTransaction(db, async (tx) => {
    const counter = await tx.get(counterRef);
    const current = counter.exists() ? Number(counter.data().value) || 0 : 0;
    const next = current + 1;

    tx.set(counterRef, { value: next });
    tx.set(doc(db, "projects", projectId, "tasks", taskIdFor(next)), {
      number: next,
      title: input.title.trim(),
      description: input.description.trim() || null,
      status: "TODO",
      assignedTo: input.assignedTo,
      milestoneId: input.milestoneId,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return next;
  });

  return {
    id: taskIdFor(number),
    number,
    title: input.title.trim(),
    description: input.description.trim() || null,
    status: "TODO",
    assignedTo: input.assignedTo,
    milestoneId: input.milestoneId,
    createdBy: uid,
  };
}

export interface TaskContentInput {
  title: string;
  description: string;
  milestoneId: string | null;
}

export function updateTaskContent(projectId: string, taskId: string, input: TaskContentInput) {
  return updateDoc(doc(db, "projects", projectId, "tasks", taskId), {
    title: input.title.trim(),
    description: input.description.trim() || null,
    milestoneId: input.milestoneId,
    updatedAt: serverTimestamp(),
  });
}

export function updateTaskAssignees(projectId: string, taskId: string, assignedTo: string[]) {
  return updateDoc(doc(db, "projects", projectId, "tasks", taskId), {
    assignedTo,
    updatedAt: serverTimestamp(),
  });
}

/** Statut choisi à la main : jamais DONE (les règles le refusent de toute façon). */
export function updateTaskStatus(projectId: string, taskId: string, status: TaskStatus) {
  if (!MANUAL_STATUSES.includes(status)) {
    return Promise.reject(new Error("« Terminée » ne peut venir que d'une fusion sur GitHub."));
  }
  return updateDoc(doc(db, "projects", projectId, "tasks", taskId), {
    status,
    updatedAt: serverTimestamp(),
  });
}

/** Le collaborateur prend une tâche libre. */
export function claimTask(projectId: string, taskId: string, uid: string) {
  return updateTaskAssignees(projectId, taskId, [uid]);
}

export function deleteTask(projectId: string, taskId: string) {
  return deleteDoc(doc(db, "projects", projectId, "tasks", taskId));
}

/** Message d'erreur lisible pour une écriture refusée. */
export function taskErrorMessage(err: unknown): string {
  if (err instanceof FirebaseError) {
    if (err.code === "permission-denied") return "Tu n'as pas le droit de faire ça sur cette tâche.";
    if (err.code === "unavailable") return "Connexion perdue. Réessaie dans un instant.";
    if (err.code === "aborted") return "Quelqu'un a créé une tâche en même temps. Réessaie.";
  }
  if (err instanceof Error && err.message.startsWith("«")) return err.message;
  return "Impossible d'enregistrer la tâche. Réessaie.";
}
