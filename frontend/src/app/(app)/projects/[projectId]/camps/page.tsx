import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Camps de base" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Camps de base"}
      
      cdcf={"Phase B — Étape 6"}
      todo={["Définir les jalons et leurs seuils (25 %, 50 %, 75 %, 100 %)","Statut PENDING / COMPLETED (mis à jour par le trigger onTaskWrite)","Réservé à l'Admin"]}
    />
  );
}
