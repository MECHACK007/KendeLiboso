/**
 * Fenêtre après fusion — 5e écran de la version stable (22 déc. 2026).
 *
 * Le webhook GitHub écrit projects/{id}/merges/{id} quand une fusion du chef
 * dans la branche suivie termine des tâches. Chaque membre voit la fenêtre
 * une seule fois par fusion : il pose ensuite sa marque
 * merges/{id}/seen/{uid} (règle : création seule, par lui-même).
 */
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { MergeEvent, Task } from "@/lib/types";

/** Fusions plus anciennes : la fenêtre ne s'ouvre plus (retour après une longue absence). */
export const MERGE_WINDOW_MAX_AGE_MS = 14 * 86_400_000;
/** Dernières fusions regardées à chaque fois. */
const RECENT_MERGES = 5;

/**
 * Fusions récentes que l'utilisateur n'a pas encore vues, de la plus ancienne
 * à la plus récente. Écoute en temps réel : une fusion faite pendant que la
 * page Montagne est ouverte arrive tout de suite.
 */
export function watchUnseenMerges(
  projectId: string,
  uid: string,
  onChange: (events: MergeEvent[]) => void,
): () => void {
  const seen = new Set<string>();
  let run = 0;
  let alive = true;

  const stop = onSnapshot(
    query(collection(db, "projects", projectId, "merges"), orderBy("createdAt", "desc"), limit(RECENT_MERGES)),
    async (snap) => {
      const mine = ++run;
      const now = Date.now();
      const recent = snap.docs
        .map((d) => ({ ...(d.data() as Omit<MergeEvent, "id">), id: d.id }))
        .filter((e) => e.createdAt && now - e.createdAt.toMillis() <= MERGE_WINDOW_MAX_AGE_MS && !seen.has(e.id));

      const checked = await Promise.all(
        recent.map(async (e) => {
          try {
            const mark = await getDoc(doc(db, "projects", projectId, "merges", e.id, "seen", uid));
            if (mark.exists()) seen.add(e.id);
            return mark.exists() ? null : e;
          } catch {
            return null; // marque illisible : on ne rouvre pas la fenêtre au hasard
          }
        }),
      );
      if (!alive || mine !== run) return;
      onChange(checked.filter((e): e is MergeEvent => !!e).reverse());
    },
    () => onChange([]),
  );

  return () => {
    alive = false;
    stop();
  };
}

/** Pose la marque « vu » sur chaque fusion montrée. Une marque déjà posée est ignorée. */
export async function markMergesSeen(projectId: string, uid: string, mergeIds: string[]): Promise<void> {
  await Promise.all(
    mergeIds.map((id) =>
      setDoc(doc(db, "projects", projectId, "merges", id, "seen", uid), { seenAt: serverTimestamp() }).catch(() => {}),
    ),
  );
}

/** Nombre de tâches encore ouvertes assignées à l'utilisateur. null : pas encore chargé. */
export function watchMyOpenTaskCount(projectId: string, uid: string, onChange: (count: number | null) => void): () => void {
  return onSnapshot(
    query(collection(db, "projects", projectId, "tasks"), where("assignedTo", "array-contains", uid)),
    (snap) => onChange(snap.docs.filter((d) => (d.data() as Task).status !== "DONE").length),
    () => onChange(null),
  );
}

/** Fusionne plusieurs événements pour une seule fenêtre (retour après plusieurs fusions). */
export function summarizeMerges(events: MergeEvent[]) {
  const tasks = new Map<string, MergeEvent["tasks"][number]>();
  const camps = new Map<number, MergeEvent["campsCrossed"][number]>();
  for (const e of events) {
    for (const t of e.tasks ?? []) tasks.set(t.id, t);
    for (const c of e.campsCrossed ?? []) camps.set(c.threshold, c);
  }
  const first = events[0];
  const last = events[events.length - 1];
  return {
    tasks: [...tasks.values()].sort((a, b) => a.number - b.number),
    camps: [...camps.values()].sort((a, b) => a.threshold - b.threshold),
    progressBefore: first?.progressBefore ?? 0,
    progressAfter: last?.progressAfter ?? 0,
  };
}

/** Fusions lues au plus pour la page Rapports (une montagne en compte bien moins). */
export const MERGE_HISTORY_MAX = 500;

/**
 * Toutes les fusions d'un projet, de la plus ancienne à la plus récente, pour
 * la page Rapports (courbe de progression, contributions, dernières fusions).
 * null : lecture refusée.
 */
export function watchMergeHistory(projectId: string, onChange: (events: MergeEvent[] | null) => void): () => void {
  return onSnapshot(
    query(collection(db, "projects", projectId, "merges"), orderBy("createdAt", "asc"), limit(MERGE_HISTORY_MAX)),
    (snap) => onChange(snap.docs.map((d) => ({ ...(d.data() as Omit<MergeEvent, "id">), id: d.id }))),
    (err) => {
      console.error(err);
      onChange(null);
    },
  );
}
