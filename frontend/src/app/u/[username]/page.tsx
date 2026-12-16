import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Fiche publique" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Fiche publique"}
      
      cdcf={"Phase E — Étape 20"}
      todo={["Avatar et nom","Badges publics (Sommet Atteint, Premier Commit…)","Sommets conquis"]}
    />
  );
}
