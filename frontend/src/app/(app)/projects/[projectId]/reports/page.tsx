import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportsScreen } from "@/components/reports/ReportsScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Rapports d'Ascension" };

/**
 * CDCF Phase D — Étape 16 · §4.5, version simple (22 déc. 2026) :
 * progression dans le temps, temps restant, tâches par camp, contributions et
 * dernières fusions. Le rapport hebdomadaire par IA vient dans la version suivante.
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <ReportsScreen />
    </Suspense>
  );
}
