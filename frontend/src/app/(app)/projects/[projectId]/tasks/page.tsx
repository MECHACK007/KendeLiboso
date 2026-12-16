import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Tâches" };

export default async function Page(props: PageProps<"/projects/[projectId]/tasks">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Tâches"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase C — Étapes 10-13 · §4.6"}
      todo={["Liste/kanban TODO → IN_PROGRESS → IN_REVIEW → DONE","Admin : créer, modifier, supprimer, assigner, rattacher à un camp","Collaborateur assigné : changer uniquement le statut","Afficher la référence de commit (#task-042)"]}
    />
  );
}
