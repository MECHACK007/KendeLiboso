import type { Metadata } from "next";
import { Suspense } from "react";
import { TaskDetail } from "@/components/tasks/TaskDetail";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Détail de la tâche" };

/** CDCF §4.6, étape 10 — Détail d'une tâche, lu côté client (Firestore, temps réel). */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement de la tâche…" />}>
      <TaskDetail />
    </Suspense>
  );
}
