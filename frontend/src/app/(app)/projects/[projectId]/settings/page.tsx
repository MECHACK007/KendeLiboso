import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Réglages du projet" };

export default async function Page(props: PageProps<"/projects/[projectId]/settings">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Réglages du projet"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase B — Étape 5"}
      todo={["Modifier nom, description, date cible, thème","Archiver / supprimer le projet (Admin)"]}
    />
  );
}
