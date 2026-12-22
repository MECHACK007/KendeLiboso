import { RequireAuth } from "@/components/auth/RequireAuth";
import { RequireProfile } from "@/components/auth/RequireProfile";

// Accepter une invitation exige un compte (acceptInvite vérifie l'email) :
// sans session, on passe par /login, puis par le profil, et on revient sur le lien.
export default function InviteLayout({ children }: LayoutProps<"/invite">) {
  return (
    <RequireAuth>
      <RequireProfile>{children}</RequireProfile>
    </RequireAuth>
  );
}
