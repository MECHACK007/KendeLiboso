import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Créer un compte" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Créer un compte"}
      cdcf={"Phase A — Étape 2"}
      todo={["Inscription email / mot de passe (signUpWithEmail)","Raccourcis Google / GitHub","Le trigger onUserCreate crée le profil users/{uid}"]}
    />
  );
}
