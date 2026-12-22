import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/tasks/taskUi";
import { InviteJoin } from "@/components/team/InviteJoin";

export const metadata: Metadata = { title: "Invitation" };

/**
 * CDCF Phase A — Étape 4 · Phase B — Étape 8 : atterrissage depuis le lien
 * reçu par e-mail, puis saisie du code de 30 minutes (5 essais).
 * [token] est l'identifiant d'invitation contenu dans le lien.
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Ouverture de l'invitation…" />}>
      <InviteJoin />
    </Suspense>
  );
}
