"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const TABS = [
  { href: "", label: "Montagne 3D" },
  { href: "/dashboard", label: "Vue d'Élan" },
  { href: "/tasks", label: "Tâches" },
  { href: "/camps", label: "Camps de base" },
  { href: "/summit", label: "Sommet" },
  { href: "/team", label: "Équipe" },
  { href: "/reports", label: "Rapports" },
  { href: "/github", label: "GitHub" },
  { href: "/settings", label: "Réglages" },
];

/**
 * Onglets d'un projet. Lit l'URL (useParams) : rendu sous un <Suspense>
 * dans le layout, pour que le reste de la page reste dans l'App Shell.
 * Les onglets d'administration seront masqués selon le rôle.
 */
export function ProjectNav() {
  const { projectId } = useParams<{ projectId: string }>();
  const pathname = usePathname();
  const base = `/projects/${projectId}`;

  return (
    <nav aria-label="Sections du projet" className="flex h-11 gap-1 overflow-x-auto border-b border-border px-4 text-sm">
      {TABS.map((tab) => {
        const href = `${base}${tab.href}`;
        const active = tab.href ? pathname.startsWith(href) : pathname === base;
        return (
          <Link
            key={tab.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`relative flex items-center whitespace-nowrap px-3 transition ${
              active ? "text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {tab.label}
            {active && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-linear-to-r from-cyan to-emerald" />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Même hauteur que la barre d'onglets, pendant la lecture de l'URL. */
export function ProjectNavFallback() {
  return <div className="h-11 border-b border-border" aria-hidden />;
}
