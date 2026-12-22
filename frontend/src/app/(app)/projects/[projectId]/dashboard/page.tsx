import type { Metadata } from "next";
import { Suspense } from "react";
import { ElanScreen } from "@/components/elan/ElanScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Vue d'Élan" };

/** CDCF Phase C — Étape 9 · Mes tâches, progression et activité récente (22 déc. 2026). */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <ElanScreen />
    </Suspense>
  );
}
