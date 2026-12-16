import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Bienvenue" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Bienvenue"}
      subtitle={"Onboarding en 3 écrans."}
      cdcf={"Phase A — Étape 3 · CDCF §1.4"}
      todo={["Écran 1 — Bienvenue + nom d'équipe","Écran 2 — Liaison d'un dépôt GitHub (optionnelle) : picker des repos (API GitHub /user/repos)","Écran 3 — Créer un projet (→ /projects/new) ou rejoindre un projet existant"]}
    />
  );
}
