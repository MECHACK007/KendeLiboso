import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata: Metadata = { title: "Connexion" };

// Phase A — Étape 2 : Email/Password, Google ou GitHub (CDCF §1).
export default function LoginPage() {
  return (
    <section className="flex flex-1 items-center justify-center px-6 py-12">
      {/* LoginForm lit ?redirect= (useSearchParams) : rendu côté client uniquement */}
      <Suspense fallback={<p className="text-sm text-muted">Chargement…</p>}>
        <LoginForm />
      </Suspense>
    </section>
  );
}
