import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Détail de la tâche" };

export default async function Page(props: PageProps<"/projects/[projectId]/tasks/[taskId]">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Détail de la tâche"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase C — Étape 10 · §4.6"}
      todo={["Titre, description, statut, assignés, camp","Commits liés (commits.linkedTaskId)","Commentaires (tasks/{id}/comments)"]}
    />
  );
}
