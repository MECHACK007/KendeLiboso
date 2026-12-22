import type { Metadata } from "next";
import { ProfileScreen } from "@/components/profile/ProfileScreen";

export const metadata: Metadata = { title: "Mon profil" };

/**
 * CDCF Phase E — Profil (version stable, 22 déc. 2026) : identité, compte
 * GitHub, badges « Sommet Atteint », montagnes gravies et en cours.
 * La fiche publique /u/{username} et les autres badges viendront plus tard.
 */
export default function Page() {
  return <ProfileScreen />;
}
