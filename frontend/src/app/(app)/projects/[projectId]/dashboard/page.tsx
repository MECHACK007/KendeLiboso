import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Vue d'Élan" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Vue d'Élan"}
      
      cdcf={"Phase C — Étape 9 · Phase D — Étape 14"}
      todo={["Mes tâches du jour","Progression globale (progress, tasksDone/tasksTotal)","Fil d'activité de l'équipe en temps réel (activity)","Vue Admin : qui avance, qui est en retard, vélocité"]}
    />
  );
}
