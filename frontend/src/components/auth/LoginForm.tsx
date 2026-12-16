"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Divider, OAuthButtons } from "@/components/auth/OAuthButtons";
import { authErrorMessage } from "@/lib/authErrors";
import { destinationAfterLogin } from "@/lib/authRedirect";
import { signInWithEmail, signInWithGithub, signInWithGoogle } from "@/services/auth";

type Pending = null | "email" | "google" | "github";

export function LoginForm() {
  const router = useRouter();
  const redirect = useSearchParams().get("redirect");
  const { user, loading } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string | null>(null);

  // Déjà connecté (ou session restaurée) : on ne reste pas sur /login.
  useEffect(() => {
    if (!loading && user && pending === null) {
      destinationAfterLogin(user, redirect).then((to) => router.replace(to));
    }
  }, [loading, user, pending, redirect, router]);

  async function run(kind: Exclude<Pending, null>, action: () => Promise<User | { user: User }>) {
    setError(null);
    setPending(kind);
    try {
      const result = await action();
      const signedIn = "user" in result ? result.user : result;
      router.replace(await destinationAfterLogin(signedIn, redirect));
    } catch (err) {
      setError(authErrorMessage(err));
      setPending(null);
    }
  }

  // `loading` reste vrai tant que React n'a pas hydraté la page (et pendant la
  // restauration de session) : boutons désactivés, sinon un envoi trop rapide
  // ferait un GET natif avec le mot de passe dans l'URL.
  const busy = loading || pending !== null;
  const signupHref = redirect ? `/signup?redirect=${encodeURIComponent(redirect)}` : "/signup";

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-bold">Reprendre l&apos;ascension</h1>
      <p className="mt-1 text-sm text-muted">Connecte-toi pour retrouver ta montagne.</p>

      <div className="mt-8">
        <OAuthButtons
          pending={pending}
          disabled={busy}
          onSelect={(p) => run(p, p === "github" ? signInWithGithub : signInWithGoogle)}
        />
      </div>

      <Divider label="ou avec ton email" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run("email", () => signInWithEmail(email.trim(), password));
        }}
        method="post"
        className="space-y-4"
      >
        <label className="block text-sm">
          <span className="text-muted">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 outline-none focus:border-cyan"
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Mot de passe</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 outline-none focus:border-cyan"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-cyan px-4 py-2.5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50"
        >
          {pending === "email" ? "Connexion…" : "Se connecter"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Pas encore de compte ?{" "}
        <Link href={signupHref} className="font-medium text-cyan hover:underline">
          Créer un compte
        </Link>
      </p>
    </div>
  );
}
