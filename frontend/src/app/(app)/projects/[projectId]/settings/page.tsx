import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectSettingsScreen } from "@/components/projects/ProjectSettings";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Réglages du projet" };

/**
 * CDCF Phase B — Étape 5 · Réglages d'une montagne existante (chef).
 * Collaborateurs : lecture seule. Montagne archivée : lecture seule pour tous.
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <ProjectSettingsScreen />
    </Suspense>
  );
}
