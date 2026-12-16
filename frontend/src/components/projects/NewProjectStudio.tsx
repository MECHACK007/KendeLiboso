"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { CAMP_THRESHOLDS, THEMES, THEME_ORDER } from "@/components/ascension/themes";
import { ThemeIcon } from "@/components/ascension/ThemeIcon";
import { formatShort, toInputDate, useMediaQuery, useToday, useWebglSupport } from "@/lib/clientHooks";
import type { AscensionTheme } from "@/lib/types";
import { createProject } from "@/services/projects";

// WebGL n'existe que dans le navigateur : la scène est exclue du rendu serveur.
const AscensionPreview = dynamic(() => import("@/components/ascension/AscensionPreview"), {
  ssr: false,
  loading: () => <SceneMessage>Préparation du relief…</SceneMessage>,
});

const NAME_MAX = 80;
const DESCRIPTION_MAX = 500;
const CAMP_MAX = 40;

/** CDCF Phase B — Étapes 5 et 6 : créer la montagne et ses camps de base. */
export function NewProjectStudio() {
  const { user } = useAuth(); // garanti par RequireAuth
  const router = useRouter();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState(""); // AAAA-MM-JJ
  const [theme, setTheme] = useState<AscensionTheme>("mountain");
  const [customCamps, setCustomCamps] = useState<string[] | null>(null);
  const [activeCamp, setActiveCamp] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Le relief est « semé » par le nom : on attend une pause de frappe pour le régénérer.
  const [seedText, setSeedText] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setSeedText(name.trim()), 450);
    return () => clearTimeout(id);
  }, [name]);

  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const webgl = useWebglSupport();

  // Tant que l'utilisateur n'a rien saisi, les noms de camps suivent le thème.
  const camps = customCamps ?? [...THEMES[theme].camps];
  const info = THEMES[theme];
  const today = useToday();
  const target = targetDate ? new Date(`${targetDate}T23:59:59`) : null;
  const start = today ? new Date(`${today}T00:00:00`) : null;
  const days = target && start ? Math.round((target.getTime() - start.getTime()) / 86_400_000) : null;

  function campDate(threshold: number) {
    if (!target || !start || !days || days <= 0) return null;
    return formatShort(new Date(start.getTime() + ((target.getTime() - start.getTime()) * threshold) / 100));
  }

  function setCamp(i: number, value: string) {
    setCustomCamps((prev) => {
      const next = [...(prev ?? THEMES[theme].camps)];
      next[i] = value;
      return next;
    });
  }

  function setInMonths(months: number) {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    setTargetDate(toInputDate(d));
  }

  async function submit() {
    if (!user) return;
    const trimmed = name.trim();
    const cleanCamps = camps.map((c) => c.trim());
    if (trimmed.length < 3) return setError("Donne un nom à ta montagne (3 caractères minimum).");
    if (target && (days ?? 0) <= 0) return setError("La date cible doit être dans le futur.");
    if (cleanCamps.some((c) => !c)) return setError("Chaque camp de base a besoin d'un nom.");

    setError(null);
    setSubmitting(true);
    try {
      const id = await createProject(user.uid, {
        name: trimmed,
        description: description.trim(),
        targetDate: target,
        ascensionTheme: theme,
        camps: cleanCamps.map((c, i) => ({ name: c, threshold: CAMP_THRESHOLDS[i] })),
      });
      router.push(`/projects/${id}`);
    } catch (err) {
      console.error(err);
      setError("La création a échoué. Vérifie ta connexion et réessaie.");
      setSubmitting(false);
    }
  }

  const input =
    "mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2.5 outline-none transition focus:border-cyan";

  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,32rem)_1fr]">
      {/* ── Formulaire ── */}
      <form
        className="order-2 px-6 py-10 sm:px-10 lg:order-1"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan">Nouvelle montagne</p>
        <h1 className="mt-2 text-3xl font-bold leading-tight">
          Dessine ton
          <span className="bg-linear-to-r from-cyan to-emerald bg-clip-text text-transparent"> ascension</span>
        </h1>
        <p className="mt-3 text-muted">
          Chaque projet devient un relief unique, né de son nom. Regarde-le prendre forme à mesure
          que tu écris.
        </p>

        <Section n="01" title="Ta montagne">
          <label className="block text-sm">
            <span className="text-muted">Nom du projet</span>
            <input
              type="text"
              required
              maxLength={NAME_MAX}
              placeholder="ex : Refonte du site MET-Tech"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={input}
            />
          </label>
          <label className="mt-4 block text-sm">
            <span className="flex justify-between text-muted">
              Objectif <span className="text-xs">{description.length}/{DESCRIPTION_MAX}</span>
            </span>
            <textarea
              rows={3}
              maxLength={DESCRIPTION_MAX}
              placeholder="Ce que l'équipe aura accompli au sommet."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${input} resize-none`}
            />
          </label>
        </Section>

        <Section n="02" title="Le sommet">
          <label className="block text-sm">
            <span className="text-muted">Date cible</span>
            <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className={`${input} scheme-dark`} />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {[1, 3, 6].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setInMonths(m)}
                className="rounded-full border border-border px-3 py-1 text-muted transition hover:border-cyan hover:text-foreground"
              >
                dans {m} mois
              </button>
            ))}
            {days !== null && (
              <span className={`ml-auto text-xs ${days > 0 ? "text-emerald" : "text-red-300"}`}>
                {days > 0 ? `${days} jours d'ascension` : "Date passée"}
              </span>
            )}
          </div>
        </Section>

        <Section n="03" title="Le décor">
          <div role="radiogroup" aria-label="Thème visuel" className="grid grid-cols-3 gap-3">
            {THEME_ORDER.map((t) => {
              const selected = t === theme;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setTheme(t)}
                  className={`group flex flex-col items-center gap-2 rounded-xl border px-2 py-4 text-sm transition ${
                    selected ? "bg-surface text-foreground" : "border-border text-muted hover:border-muted"
                  }`}
                  style={selected ? { borderColor: THEMES[t].accent, boxShadow: `0 0 24px -8px ${THEMES[t].accent}` } : undefined}
                >
                  <ThemeIcon theme={t} color={selected ? THEMES[t].accent : "currentColor"} />
                  {THEMES[t].label}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-sm text-muted">{info.tagline}</p>
        </Section>

        <Section
          n="04"
          title="Les camps de base"
          action={
            customCamps && (
              <button type="button" onClick={() => setCustomCamps(null)} className="text-xs text-muted hover:text-foreground">
                Noms par défaut
              </button>
            )
          }
        >
          <p className="-mt-1 mb-4 text-sm text-muted">
            Les jalons franchis à 25, 50, 75 et 100 % des tâches. Clique sur un champ pour le
            repérer sur la montagne.
          </p>
          <ol className="space-y-2.5">
            {camps.map((camp, i) => {
              const threshold = CAMP_THRESHOLDS[i];
              const date = campDate(threshold);
              return (
                <li key={threshold} className="flex items-center gap-3">
                  <span
                    className="w-12 shrink-0 rounded-md py-1 text-center text-xs font-semibold"
                    style={{ color: threshold === 100 ? "#38ea9c" : info.accent, background: "rgba(255,255,255,0.04)" }}
                  >
                    {threshold}%
                  </span>
                  <input
                    type="text"
                    aria-label={`Camp à ${threshold} %`}
                    maxLength={CAMP_MAX}
                    value={camp}
                    onChange={(e) => setCamp(i, e.target.value)}
                    onFocus={() => setActiveCamp(i)}
                    onBlur={() => setActiveCamp(null)}
                    className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none transition focus:border-cyan"
                  />
                  {date && <span className="w-14 shrink-0 text-right text-xs text-muted">{date}</span>}
                </li>
              );
            })}
          </ol>
        </Section>

        {error && (
          <p role="alert" className="mt-8 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !user}
          className="mt-8 w-full rounded-xl bg-linear-to-r from-cyan to-emerald px-6 py-3.5 text-lg font-bold text-background shadow-[0_0_40px_-12px] shadow-cyan transition hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "Création de la montagne…" : "Lancer l'ascension"}
        </button>
        <p className="mt-3 text-center text-xs text-muted">
          Juste après : inviter ton équipe et relier ton dépôt GitHub.
        </p>
      </form>

      {/* ── Aperçu 3D ── */}
      <div
        className="relative order-1 h-[52vh] min-h-80 overflow-hidden transition-[background] duration-700 lg:sticky lg:top-0 lg:order-2 lg:h-[calc(100dvh-3.6rem)]"
        style={{ background: info.background }}
      >
        {webgl === false ? (
          <SceneMessage>
            Ton navigateur ne gère pas la 3D (WebGL). La montagne sera affichée en 2D dans le projet.
          </SceneMessage>
        ) : webgl ? (
          <AscensionPreview
            theme={theme}
            seedText={seedText}
            projectName={name.trim()}
            camps={camps.map((c, i) => ({ name: c || "…", threshold: CAMP_THRESHOLDS[i] }))}
            activeCamp={activeCamp}
            reduceMotion={reduceMotion}
          />
        ) : null}

        {/* Habillage HUD */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-5 text-xs">
          <span className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-white/80 backdrop-blur">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none" style={{ background: info.accent }} />
              <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: info.accent }} />
            </span>
            Aperçu en direct · {info.label}
          </span>
          <span className="hidden text-white/45 sm:block">Glisse pour tourner · molette pour zoomer</span>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 via-black/25 to-transparent p-6 pt-20">
          <p className="truncate text-2xl font-bold text-white sm:text-3xl">{name.trim() || "Ta future montagne"}</p>
          {description.trim() && <p className="mt-1 line-clamp-1 max-w-xl text-sm text-white/65">{description.trim()}</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
            <span>4 camps de base</span>
            {days !== null && days > 0 && <span>Sommet dans {days} jours</span>}
            <span>Relief unique généré à partir du nom</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Petits composants ─────────────────────────── */

function Section({ n, title, action, children }: { n: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-baseline gap-3">
        <span className="font-mono text-xs text-cyan">{n}</span>
        <h2 className="flex-1 font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SceneMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center text-sm text-white/60" role="status">
      {children}
    </div>
  );
}
