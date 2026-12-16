import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Nouvelle montagne" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Nouvelle montagne"}
      cdcf={"Phase B — Étape 5"}
      todo={["Nom, description, date cible","Thème visuel : Montagne / Volcan / Fusée (ascensionTheme)","Création du document projects/{id} (ownerId = uid courant)","Enchaîner vers les camps de base, GitHub, puis les invitations"]}
    />
  );
}
