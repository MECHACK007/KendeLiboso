import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Rapports d'Ascension" };

export default async function Page(props: PageProps<"/projects/[projectId]/reports">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Rapports d'Ascension"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase D — Étape 16 · §4.5"}
      todo={["Rapport hebdomadaire IA (vélocité, risques, recommandations)","Historique des rapports","Envoyé aussi par email chaque vendredi"]}
    />
  );
}
