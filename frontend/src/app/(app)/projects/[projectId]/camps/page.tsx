import type { Metadata } from "next";
import { Suspense } from "react";
import { CampsScreen } from "@/components/camps/CampsScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Camps de base" };

/**
 * CDCF Phase B — Étape 6 · Camps de base d'une montagne existante.
 * Décision du 22 déc. 2026 : un camp est franchi aux seuils de 25, 50, 75 et 100 %.
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <CampsScreen />
    </Suspense>
  );
}
