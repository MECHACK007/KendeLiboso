import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/tasks/taskUi";
import { TeamScreen } from "@/components/team/TeamScreen";

export const metadata: Metadata = { title: "Équipe" };

/** CDCF Phase B — Étape 8 · Cordée, invitations par lien + code de 30 minutes (décisions du 22 déc. 2026). */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <TeamScreen />
    </Suspense>
  );
}
