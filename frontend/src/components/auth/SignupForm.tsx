"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { useAuth } from "@/components/auth/AuthProvider";
import { Divider, OAuthButtons } from "@/components/auth/OAuthButtons";
import { authErrorMessage } from "@/lib/authErrors";
import { destinationAfterLogin } from "@/lib/authRedirect";
import { signInWithGithub, signInWithGoogle, signUpWithEmail } from "@/services/auth";

type Pending = null | "email" | "google" | "github";

const MIN_PASSWORD = 8;

/** Phase A — Étape 2 (CDCF) : création de compte. */
export function SignupForm() {
  const router = useRouter();
  const redirect = useSearchParams().get("redirect");
  const { user, loading } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<string | null>(null);

  // Déjà connecté : rien à faire ici.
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

  function submit() {
    const trimmedName = name.trim();
    if (trimmedName.length < 2) return setError("Indique ton nom (2 caractères minimum).");
    if (password.length < MIN_PASSWORD) {
      return setError(`Mot de passe trop court (${MIN_PASSWORD} caractères minimum).`);
    }
    if (password !== confirm) return setError("Les deux mots de passe ne correspondent pas.");
    run("email", () => signUpWithEmail(trimmedName, email.trim(), password));
  }

  // Désactivé avant hydratation : évite un envoi natif (mot de passe dans l'URL).
  const busy = loading || pending !== null;
  const loginHref = redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : "/login";
  const inputClass =
    "mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 outline-none focus:border-cyan";

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-bold">Commencer l&apos;ascension</h1>
      <p className="mt-1 text-sm text-muted">Crée ton compte pour bâtir ta première montagne.</p>

      <div className="mt-8">
        <OAuthButtons
          pending={pending}
          disabled={busy}
          onSelect={(p) => run(p, p === "github" ? signInWithGithub : signInWithGoogle)}
        />
        <p className="mt-2 text-center text-xs text-muted">
          GitHub recommandé : tes commits feront grandir ta montagne.
        </p>
      </div>

      <Divider label="ou avec ton email" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        method="post"
        className="space-y-4"
      >
        <label className="block text-sm">
          <span className="text-muted">Nom</span>
          <input
            type="text"
            autoComplete="name"
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Mot de passe</span>
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby="password-hint"
            className={inputClass}
          />
          <span id="password-hint" className="mt-1 block text-xs text-muted">
            {MIN_PASSWORD} caractères minimum.
          </span>
        </label>
        <label className="block text-sm">
          <span className="text-muted">Confirme le mot de passe</span>
          <input
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={inputClass}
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
          className="w-full rounded-lg bg-linear-to-r from-cyan to-emerald px-4 py-2.5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50"
        >
          {pending === "email" ? "Création du compte…" : "Créer mon compte"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Déjà un compte ?{" "}
        <Link href={loginHref} className="font-medium text-cyan hover:underline">
          Se connecter
        </Link>
      </p>
    </div>
  );
}
