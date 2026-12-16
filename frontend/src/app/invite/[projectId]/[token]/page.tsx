import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Invitation" };

export default async function Page(props: PageProps<"/invite/[projectId]/[token]">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Invitation"}
      subtitle={"Atterrissage depuis le lien d'invitation reçu par email. " + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase A — Étape 4 · Phase B — Étape 8"}
      todo={["Si non connecté → /login?redirect=… (l'email doit correspondre à l'invitation)","Afficher le message de bienvenue personnalisé de l'Admin","Appeler acceptInvite({ projectId, token }) puis rediriger vers /projects/{projectId}","Gérer les erreurs : expirée, déjà utilisée, autre adresse email"]}
    />
  );
}
