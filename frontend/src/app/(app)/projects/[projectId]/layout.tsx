import Link from "next/link";

const TABS = [
  { href: "", label: "Montagne 3D" },
  { href: "/dashboard", label: "Vue d'Élan" },
  { href: "/tasks", label: "Tâches" },
  { href: "/camps", label: "Camps de base" },
  { href: "/team", label: "Équipe" },
  { href: "/reports", label: "Rapports" },
  { href: "/github", label: "GitHub" },
  { href: "/settings", label: "Réglages" },
];

// Navigation d'un projet. Les onglets d'administration (Camps, Équipe, GitHub,
// Réglages) seront masqués pour les Collaborateurs/Observateurs selon le rôle.
export default async function ProjectLayout({
  children,
  params,
}: LayoutProps<"/projects/[projectId]">) {
  const { projectId } = await params;
  const base = `/projects/${projectId}`;

  return (
    <div className="flex flex-1 flex-col">
      <nav className="flex gap-1 overflow-x-auto border-b border-border px-4 text-sm">
        {TABS.map((tab) => (
          <Link
            key={tab.label}
            href={`${base}${tab.href}`}
            className="whitespace-nowrap px-3 py-2.5 text-muted hover:text-foreground"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
