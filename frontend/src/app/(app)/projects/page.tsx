import type { Metadata } from "next";
import { MyMountains } from "@/components/projects/MyMountains";

export const metadata: Metadata = { title: "Mes montagnes" };

/** Accueil connecté : la liste des projets de l'utilisateur. */
export default function Page() {
  return <MyMountains />;
}
