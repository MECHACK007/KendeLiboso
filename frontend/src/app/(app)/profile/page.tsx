import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Mon profil" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Mon profil"}
      cdcf={"Phase E — Étapes 19-20"}
      todo={["Identité et compte GitHub lié","Badges (users/{uid}/badges)","« Sommets Conquis » : projets archivés en trophées","Lien vers ma fiche publique /u/{username}"]}
    />
  );
}
