import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Équipe" };

export default function Page() {
  return (
    <PagePlaceholder
      title={"Équipe"}
      
      cdcf={"Phase B — Étape 8"}
      todo={["Membres, observateurs et leurs rôles","Inviter par email : rôle Collaborateur / Observateur + message (sendInvite)","Invitations en attente (projects/{id}/invitations, lecture Admin)"]}
    />
  );
}
