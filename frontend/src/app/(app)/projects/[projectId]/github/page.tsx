import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Liaison GitHub" };

export default async function Page(props: PageProps<"/projects/[projectId]/github">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Liaison GitHub"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase B — Étape 7 · CDCF §1.4"}
      todo={["Picker des dépôts accessibles","Branche principale surveillée","Convention de commit (taskRefPattern, ex : #task-)","Création du webhook via createGithubWebhook","Délier le dépôt (révocation du webhook)"]}
    />
  );
}
