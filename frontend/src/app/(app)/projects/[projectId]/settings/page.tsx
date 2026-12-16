import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Réglages du projet" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Réglages du projet"}
      
      cdcf={"Phase B — Étape 5"}
      todo={["Modifier nom, description, date cible, thème","Archiver / supprimer le projet (Admin)"]}
    />
  );
}
