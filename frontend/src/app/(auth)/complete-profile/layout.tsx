import { RequireAuth } from "@/components/auth/RequireAuth";

// Le profil suit la connexion : il faut être connecté.
export default function CompleteProfileLayout({ children }: LayoutProps<"/complete-profile">) {
  return <RequireAuth>{children}</RequireAuth>;
}
