import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Mes montagnes" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Mes montagnes"}
      cdcf={"Accueil connecté"}
      todo={["Liste des projets (users/{uid}.projectIds) avec progression","Bouton « Nouvelle montagne » → /projects/new","Séparer projets actifs et archivés"]}
    />
  );
}
