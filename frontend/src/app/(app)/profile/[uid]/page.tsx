import type { Metadata } from "next";
import { Suspense } from "react";
import { MemberProfileFromRoute } from "@/components/profile/ProfileScreen";
import { Loading } from "@/components/tasks/taskUi";

export const metadata: Metadata = { title: "Profil" };

/**
 * Profil d'un coéquipier, lu côté client. Visible seulement si l'on partage
 * au moins une montagne avec lui (règles Firestore sur users/{uid}).
 */
export default function Page() {
  return (
    <Suspense fallback={<Loading label="Chargement du profil…" />}>
      <MemberProfileFromRoute />
    </Suspense>
  );
}
