import type { Metadata } from "next";
import { Suspense } from "react";
import { GithubScreen } from "@/components/github/GithubScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Liaison GitHub" };

/** CDCF §1.4 — Dépôt lié, branche suivie et règle de fusion (décisions du 22 déc. 2026). */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement…" />}>
      <GithubScreen />
    </Suspense>
  );
}
