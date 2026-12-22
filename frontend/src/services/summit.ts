/**
 * Sommet simple — 9e écran de la version stable (22 déc. 2026).
 *
 * Quand la progression atteint 100 %, le trigger onTaskWrite pose une seule
 * fois status COMPLETED, completedAt et ceremonyPending sur le projet, et
 * donne à chaque membre le badge « Sommet Atteint »
 * (users/{uid}/badges/summit_{projectId}).
 *
 * Chaque membre voit l'écran de félicitations une fois : il pose ensuite sa
 * marque projects/{id}/summitSeen/{uid} (règle : création seule, par lui-même,
 * seulement si le sommet est atteint). Pas de cérémonie filmée ni d'effets 3D
 * avancés dans cette version.
 */
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Badge, Project, Task } from "@/lib/types";

/**
 * Le sommet a été atteint une fois, même si le projet a été archivé depuis
 * ou si de nouvelles tâches ont fait redescendre la progression.
 */
export function isSummitReached(project: Pick<Project, "status" | "completedAt" | "ceremonyPending" | "ceremonyCompleted">) {
  return project.status === "COMPLETED" || !!project.completedAt || !!project.ceremonyPending || !!project.ceremonyCompleted;
}

/** Identifiant du badge « Sommet Atteint » d'un projet (écrit par le trigger). */
export function summitBadgeId(projectId: string) {
  return `summit_${projectId}`;
}

/**
 * La marque « félicitations vues » de l'utilisateur sur ce projet.
 * true : déjà vue, false : pas encore, null : illisible (on n'ouvre rien).
 */
export async function hasSeenSummit(projectId: string, uid: string): Promise<boolean | null> {
  try {
    const snap = await getDoc(doc(db, "projects", projectId, "summitSeen", uid));
    return snap.exists();
  } catch {
    return null;
  }
}

/** Pose la marque « vue ». Une seconde marque est refusée par les règles : on l'ignore. */
export async function markSummitSeen(projectId: string, uid: string): Promise<void> {
  await setDoc(doc(db, "projects", projectId, "summitSeen", uid), { seenAt: serverTimestamp() }).catch(() => {});
}

/**
 * Le badge « Sommet Atteint » de l'utilisateur pour ce projet, en temps réel.
 * undefined : chargement ; null : pas (encore) de badge, ou lecture refusée.
 */
export function watchSummitBadge(projectId: string, uid: string, onChange: (badge: Badge | null) => void): () => void {
  return onSnapshot(
    doc(db, "users", uid, "badges", summitBadgeId(projectId)),
    (snap) => onChange(snap.exists() ? ({ ...(snap.data() as Omit<Badge, "id">), id: snap.id } as Badge) : null),
    () => onChange(null),
  );
}

/** Tâches terminées par personne (une tâche à plusieurs compte pour chacun). */
export function doneTasksByMember(tasks: Task[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    if (t.status !== "DONE") continue;
    for (const uid of t.assignedTo ?? []) counts.set(uid, (counts.get(uid) ?? 0) + 1);
  }
  return counts;
}
