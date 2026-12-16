import { RequireAuth } from "@/components/auth/RequireAuth";

// L'onboarding suit l'inscription : il faut être connecté.
export default function OnboardingLayout({ children }: LayoutProps<"/onboarding">) {
  return <RequireAuth>{children}</RequireAuth>;
}
