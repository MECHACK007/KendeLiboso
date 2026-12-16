import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Fiche publique" };

export default async function Page(props: PageProps<"/u/[username]">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Fiche publique"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase E — Étape 20"}
      todo={["Avatar et nom","Badges publics (Sommet Atteint, Premier Commit…)","Sommets conquis"]}
    />
  );
}
