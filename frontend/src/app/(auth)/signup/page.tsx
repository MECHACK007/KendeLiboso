import type { Metadata } from "next";
import { Suspense } from "react";
import { SignupForm } from "@/components/auth/SignupForm";

export const metadata: Metadata = { title: "Créer un compte" };

// Phase A — Étape 2 : inscription Email/Password, Google ou GitHub (CDCF §1).
export default function SignupPage() {
  return (
    <section className="flex flex-1 items-center justify-center px-6 py-12">
      {/* SignupForm lit ?redirect= (useSearchParams) : rendu côté client uniquement */}
      <Suspense fallback={<p className="text-sm text-muted">Chargement…</p>}>
        <SignupForm />
      </Suspense>
    </section>
  );
}
