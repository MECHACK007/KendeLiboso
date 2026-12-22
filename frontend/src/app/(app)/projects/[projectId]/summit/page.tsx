import type { Metadata } from "next";
import { Suspense } from "react";
import { SummitScreen } from "@/components/summit/SummitScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Le Sommet" };

/**
 * CDCF Phase E — Sommet simple (version stable, 22 déc. 2026) :
 * écran de félicitations et badge « Sommet Atteint ». La cérémonie filmée,
 * le Time-Lapse et les effets 3D avancés viendront dans une version suivante.
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <SummitScreen />
    </Suspense>
  );
}
