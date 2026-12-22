import { RequireAuth } from "@/components/auth/RequireAuth";
import { RequireProfile } from "@/components/auth/RequireProfile";

// L'onboarding suit l'inscription et l'écran de profil : connecté, profil validé.
export default function OnboardingLayout({ children }: LayoutProps<"/onboarding">) {
  return (
    <RequireAuth>
      <RequireProfile>{children}</RequireProfile>
    </RequireAuth>
  );
}
