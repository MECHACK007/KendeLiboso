import { Logo } from "@/components/Logo";

// Pages d'entrée (connexion, inscription, onboarding) : sans navigation.
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="px-6 py-4">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
