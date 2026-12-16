import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Rapports d'Ascension" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Rapports d'Ascension"}
      
      cdcf={"Phase D — Étape 16 · §4.5"}
      todo={["Rapport hebdomadaire IA (vélocité, risques, recommandations)","Historique des rapports","Envoyé aussi par email chaque vendredi"]}
    />
  );
}
