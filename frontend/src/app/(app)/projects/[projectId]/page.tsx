import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectMountain } from "@/components/projects/ProjectMountain";

export const metadata: Metadata = { title: "La Montagne" };

/** CDCF §3 — Navigation 3D immersive. Le projet est lu côté client (Firestore, temps réel). */
export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[calc(100dvh-7.5rem)] flex-1" />}>
      <ProjectMountain />
    </Suspense>
  );
}
