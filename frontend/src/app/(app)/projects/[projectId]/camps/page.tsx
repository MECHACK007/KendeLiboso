import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Camps de base" };

export default async function Page(props: PageProps<"/projects/[projectId]/camps">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Camps de base"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase B — Étape 6"}
      todo={["Définir les jalons et leurs seuils (25 %, 50 %, 75 %, 100 %)","Statut PENDING / COMPLETED (mis à jour par le trigger onTaskWrite)","Réservé à l'Admin"]}
    />
  );
}
