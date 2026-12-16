import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Connexion" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Connexion"}
      subtitle={"Email/Password, Google ou GitHub."}
      cdcf={"Phase A — Étape 2 · CDCF §1"}
      todo={["Formulaire email / mot de passe (services/auth.signInWithEmail)","Bouton Google (signInWithGoogle)","Bouton GitHub — popup OAuth + liaison du token via linkGithubAccount","Redirection : première connexion → /onboarding, sinon → /projects","Conserver ?redirect= pour revenir sur une invitation"]}
    />
  );
}
