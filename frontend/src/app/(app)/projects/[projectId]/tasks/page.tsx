import type { Metadata } from "next";
import { Suspense } from "react";
import { TasksBoard } from "@/components/tasks/TasksBoard";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Tâches" };

/** CDCF §4.6 — Tâches du projet, lues côté client (Firestore, temps réel). */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement des tâches…" />}>
      <TasksBoard />
    </Suspense>
  );
}
