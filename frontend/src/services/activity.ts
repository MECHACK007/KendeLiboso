/**
 * Fil d'activité de la Vue d'Élan — 6e écran de la version stable (22 déc. 2026).
 *
 * On ne montre que les entrées écrites par les Cloud Functions (fusions du
 * chef, tâches prises, arrivées dans la cordée, camps franchis) : les règles
 * laissent les membres créer des entrées « comment » et « task_update » au
 * texte libre, qu'on n'affiche donc pas ici.
 */
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Activity } from "@/lib/types";

export const ELAN_FEED_TYPES = ["merge", "task_taken", "member_joined", "milestone"] as const;
export type ElanFeedType = (typeof ELAN_FEED_TYPES)[number];

/** Entrées lues à chaque fois ; le fil en garde ELAN_FEED_SIZE après filtrage. */
const READ_LIMIT = 40;
export const ELAN_FEED_SIZE = 12;

export function isElanFeedEntry(a: Pick<Activity, "type">): a is Activity & { type: ElanFeedType } {
  return (ELAN_FEED_TYPES as readonly string[]).includes(a.type);
}

/** Activité récente, la plus récente d'abord. null : lecture refusée. */
export function watchElanActivity(projectId: string, onChange: (entries: Activity[] | null) => void): () => void {
  return onSnapshot(
    query(collection(db, "projects", projectId, "activity"), orderBy("createdAt", "desc"), limit(READ_LIMIT)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ ...(d.data() as Omit<Activity, "id">), id: d.id }))
          .filter((a) => isElanFeedEntry(a) && !!a.createdAt)
          .slice(0, ELAN_FEED_SIZE),
      ),
    (err) => {
      console.error(err);
      onChange(null);
    },
  );
}

/** « Amina », « Amina et Joël », « Amina, Joël et 1 autre ». */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "Quelqu'un";
  if (names.length === 2) return `${names[0]} et ${names[1]}`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} et ${rest} autre${rest > 1 ? "s" : ""}`;
}
