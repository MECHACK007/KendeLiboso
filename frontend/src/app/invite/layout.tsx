import { RequireAuth } from "@/components/auth/RequireAuth";

// Accepter une invitation exige un compte (acceptInvite vérifie l'email) :
// sans session, on passe par /login puis on revient sur le lien.
export default function InviteLayout({ children }: LayoutProps<"/invite">) {
  return <RequireAuth>{children}</RequireAuth>;
}
