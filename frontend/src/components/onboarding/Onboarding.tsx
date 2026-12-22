"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { authErrorMessage } from "@/lib/authErrors";
import { linkGithubToCurrentUser, signOut } from "@/services/auth";
import { getProfile, markOnboarded, saveTeamName } from "@/services/profile";

/**
 * Phase A — Étape 3 (CDCF) : onboarding en 3 écrans.
 * (1) Bienvenue + nom d'équipe, (2) liaison GitHub optionnelle,
 * (3) créer ou rejoindre un premier projet.
 * Le choix du dépôt se fait plus tard, à la liaison du projet (étape 7).
 */
type Step = 1 | 2 | 3;

const STEPS = ["Bienvenue", "GitHub", "Premier projet"] as const;

export function Onboarding() {
  const { user } = useAuth(); // garanti par RequireAuth
  const router = useRouter();

  const [step, setStep] = useState<Step>(1);
  const [teamName, setTeamName] = useState("");
  // null = GitHub non lié ; "" = lié mais login inconnu
  const [githubLogin, setGithubLogin] = useState<string | null>(null);
  const [githubWarning, setGithubWarning] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pré-remplissage : nom d'équipe déjà saisi, GitHub déjà lié (connexion via GitHub).
  useEffect(() => {
    if (!user) return;
    const github = user.providerData.find((p) => p.providerId === "github.com");
    getProfile(user.uid)
      .then((profile) => {
        if (profile?.teamName) setTeamName(profile.teamName);
        if (github) setGithubLogin(profile?.githubUsername ?? github.displayName ?? "");
      })
      .catch(() => {
        if (github) setGithubLogin(github.displayName ?? "");
      });
  }, [user]);

  if (!user) return null;
  const firstName = (user.displayName || user.email || "").split(/[\s@]/)[0];

  async function attempt(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(authErrorMessage(err) ?? null);
    } finally {
      setBusy(false);
    }
  }

  const saveTeam = () =>
    attempt(async () => {
      const name = teamName.trim();
      if (name) await saveTeamName(user.uid, name);
      setStep(2);
    });

  const linkGithub = () =>
    attempt(async () => {
      const { tokenStored } = await linkGithubToCurrentUser();
      const github = user.providerData.find((p) => p.providerId === "github.com");
      setGithubLogin(github?.displayName ?? "");
      setGithubWarning(!tokenStored);
    });

  const finish = (to: string) =>
    attempt(async () => {
      await markOnboarded(user.uid);
      router.push(to);
    });

  const joinWithLink = () => {
    // Accepte l'URL complète de l'email ou juste le chemin /invite/{projet}/{jeton}
    const match = inviteLink.trim().match(/\/invite\/([^/?#\s]+)\/([^/?#\s]+)/);
    if (!match) {
      setError("Ce lien ne ressemble pas à une invitation KendeLiboso (…/invite/…/…).");
      return;
    }
    finish(`/invite/${match[1]}/${match[2]}`);
  };

  const primary =
    "rounded-lg bg-linear-to-r from-cyan to-emerald px-5 py-2.5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
  const secondary =
    "rounded-lg border border-border px-5 py-2.5 text-muted transition hover:border-muted hover:text-foreground disabled:opacity-50";

  return (
    <div className="w-full max-w-lg">
      <ol className="mb-10 flex items-center gap-2 text-xs" aria-label="Étapes de l'onboarding">
        {STEPS.map((label, i) => {
          const n = (i + 1) as Step;
          const state = n < step ? "done" : n === step ? "current" : "todo";
          return (
            <li key={label} className="flex flex-1 flex-col gap-2" aria-current={state === "current" ? "step" : undefined}>
              <span
                className={`h-1 rounded-full ${state === "todo" ? "bg-border" : "bg-linear-to-r from-cyan to-emerald"}`}
              />
              <span className={state === "current" ? "text-foreground" : "text-muted"}>
                {n}. {label}
              </span>
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <section>
          <h1 className="text-2xl font-bold">Bienvenue{firstName ? `, ${firstName}` : ""} !</h1>
          <p className="mt-3 text-muted">
            Sur KendeLiboso, chaque projet est une <strong className="text-foreground">montagne</strong>.
            Les jalons sont des <strong className="text-foreground">camps de base</strong>, et chaque
            tâche terminée ou commit poussé fait grimper l&apos;équipe vers le sommet.
          </p>
          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault();
              saveTeam();
            }}
          >
            <label className="block text-sm">
              <span className="text-muted">Nom de ton équipe</span>
              <input
                type="text"
                maxLength={60}
                autoComplete="organization"
                placeholder="ex : MET-Tech"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 outline-none focus:border-cyan"
              />
              <span className="mt-1 block text-xs text-muted">Facultatif, modifiable plus tard.</span>
            </label>
            <ErrorMessage error={error} />
            <div className="mt-8 flex justify-end">
              <button type="submit" disabled={busy} className={primary}>
                Continuer
              </button>
            </div>
          </form>
        </section>
      )}

      {step === 2 && (
        <section>
          <h1 className="text-2xl font-bold">Relie ton GitHub</h1>
          <p className="mt-3 text-muted">
            Avec GitHub, tes commits font avancer la montagne en temps réel. Tu choisiras le dépôt
            à suivre en créant ton projet.
          </p>

          <div className="mt-8 rounded-xl border border-border bg-surface p-5">
            {githubLogin !== null ? (
              <p className="flex items-center gap-2 font-medium text-emerald" role="status">
                <span aria-hidden>✓</span> GitHub connecté{githubLogin && ` (${githubLogin})`}
              </p>
            ) : (
              <button type="button" onClick={linkGithub} disabled={busy} className={`${primary} w-full`}>
                {busy ? "Ouverture de GitHub…" : "Lier mon compte GitHub"}
              </button>
            )}
            {githubWarning && (
              <p className="mt-3 text-sm text-muted">
                Le compte est lié, mais l&apos;accès aux dépôts n&apos;a pas pu être activé pour
                l&apos;instant. Tu pourras réessayer depuis les Paramètres.
              </p>
            )}
            <p className="mt-3 text-xs text-muted">
              Accès demandé : lecture de ton profil, de ton email et de tes dépôts. Ton jeton est
              chiffré côté serveur, jamais stocké dans le navigateur.
            </p>
          </div>

          <ErrorMessage error={error} />
          <div className="mt-8 flex justify-between gap-3">
            <button type="button" onClick={() => setStep(1)} disabled={busy} className={secondary}>
              Retour
            </button>
            <button type="button" onClick={() => setStep(3)} disabled={busy} className={githubLogin !== null ? primary : secondary}>
              {githubLogin !== null ? "Continuer" : "Plus tard"}
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section>
          <h1 className="text-2xl font-bold">Ta première ascension</h1>
          <p className="mt-3 text-muted">Crée ta montagne, ou rejoins celle de ton équipe.</p>

          <div className="mt-8 space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5">
              <h2 className="font-semibold">Créer une montagne</h2>
              <p className="mt-1 text-sm text-muted">
                Tu en seras l&apos;Admin : objectif, date cible, thème, camps de base.
              </p>
              <button type="button" onClick={() => finish("/projects/new")} disabled={busy} className={`${primary} mt-4`}>
                Créer ma montagne
              </button>
            </div>

            <form
              className="rounded-xl border border-border bg-surface p-5"
              onSubmit={(e) => {
                e.preventDefault();
                joinWithLink();
              }}
            >
              <h2 className="font-semibold">Rejoindre une équipe</h2>
              <p className="mt-1 text-sm text-muted">
                Ouvre le lien reçu par email, ou colle-le ici. Garde le code de l&apos;e-mail sous la main.
              </p>
              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  aria-label="Lien d'invitation"
                  placeholder="https://…/invite/…"
                  value={inviteLink}
                  onChange={(e) => setInviteLink(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 outline-none focus:border-cyan"
                />
                <button type="submit" disabled={busy || !inviteLink.trim()} className={secondary}>
                  Rejoindre
                </button>
              </div>
            </form>
          </div>

          <ErrorMessage error={error} />
          <div className="mt-8 flex items-center justify-between gap-3">
            <button type="button" onClick={() => setStep(2)} disabled={busy} className={secondary}>
              Retour
            </button>
            <button
              type="button"
              onClick={() => finish("/projects")}
              disabled={busy}
              className="text-sm text-muted underline-offset-4 hover:text-foreground hover:underline"
            >
              Explorer d&apos;abord
            </button>
          </div>
        </section>
      )}

      <p className="mt-10 text-center text-xs text-muted">
        Pas le bon compte ?{" "}
        <button type="button" onClick={() => signOut()} className="text-cyan hover:underline">
          Changer de compte
        </button>
      </p>
    </div>
  );
}

function ErrorMessage({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
      {error}
    </p>
  );
}
