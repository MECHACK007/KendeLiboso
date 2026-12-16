import type { Metadata } from "next";
import { Onboarding } from "@/components/onboarding/Onboarding";

export const metadata: Metadata = { title: "Bienvenue" };

// Phase A — Étape 3 · CDCF §1.4 (accès protégé par onboarding/layout.tsx)
export default function OnboardingPage() {
  return (
    <section className="flex flex-1 items-start justify-center px-6 py-12 sm:items-center">
      <Onboarding />
    </section>
  );
}
