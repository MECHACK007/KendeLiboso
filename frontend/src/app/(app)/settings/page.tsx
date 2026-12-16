import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Paramètres" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Paramètres"}
      cdcf={"CDCF §3.4 · §5.1"}
      todo={["Préférences caméra : mode par défaut, réduction de mouvement","Lier / délier GitHub","Déconnexion"]}
    />
  );
}
