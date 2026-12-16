import Link from "next/link";

// Espace connecté. À venir : garde d'authentification (redirection vers /login).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <Link href="/projects" className="font-bold tracking-tight text-cyan">
          KENDELIBOSO
        </Link>
        <nav className="flex gap-5 text-sm text-muted">
          <Link href="/projects" className="hover:text-foreground">Mes montagnes</Link>
          <Link href="/profile" className="hover:text-foreground">Profil</Link>
          <Link href="/settings" className="hover:text-foreground">Paramètres</Link>
        </nav>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
