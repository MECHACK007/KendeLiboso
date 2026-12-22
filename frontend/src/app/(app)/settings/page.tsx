import type { Metadata } from "next";
import { AccountSettings } from "@/components/settings/AccountSettings";

export const metadata: Metadata = { title: "Paramètres" };

/** CDCF §3.4 · §5.1 — Paramètres du compte : profil, connexion, caméra, déconnexion. */
export default function Page() {
  return <AccountSettings />;
}
