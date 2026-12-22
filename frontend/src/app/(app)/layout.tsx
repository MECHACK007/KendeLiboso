import Link from "next/link";
import { Logo } from "@/components/Logo";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { RequireProfile } from "@/components/auth/RequireProfile";
import { UserMenu } from "@/components/auth/UserMenu";

// Espace connecté : sans session, RequireAuth renvoie vers /login?redirect=… ;
// sans profil validé, RequireProfile renvoie vers /complete-profile?redirect=…
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-6">
        <Logo href="/projects" />
        {/* Mobile : la navigation passe sur sa propre ligne, sous le logo */}
        <nav className="order-3 flex w-full justify-center gap-5 text-sm text-muted md:order-none md:w-auto">
          <Link href="/projects" className="hover:text-foreground">Mes montagnes</Link>
          <Link href="/profile" className="hover:text-foreground">Profil</Link>
          <Link href="/settings" className="hover:text-foreground">Paramètres</Link>
        </nav>
        <UserMenu />
      </header>
      <main className="flex flex-1 flex-col">
        <RequireAuth>
          <RequireProfile>{children}</RequireProfile>
        </RequireAuth>
      </main>
    </div>
  );
}
