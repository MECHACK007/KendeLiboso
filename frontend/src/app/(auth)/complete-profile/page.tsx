import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileSetup } from "@/components/profile/ProfileSetup";

export const metadata: Metadata = { title: "Ton profil" };

// Phase A — écran de profil obligatoire, entre la connexion et l'onboarding
// (parcours du 18 déc.). Accès protégé par complete-profile/layout.tsx.
export default function CompleteProfilePage() {
  return (
    <section className="flex flex-1 items-start justify-center px-4 py-8 sm:px-6 sm:py-12 md:items-center">
      {/* ProfileSetup lit ?redirect= (useSearchParams) : rendu côté client uniquement */}
      <Suspense fallback={<p className="text-sm text-muted">Chargement…</p>}>
        <ProfileSetup />
      </Suspense>
    </section>
  );
}
