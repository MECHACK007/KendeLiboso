import type { Metadata } from "next";
import { NewProjectStudio } from "@/components/projects/NewProjectStudio";

export const metadata: Metadata = { title: "Nouvelle montagne" };

// CDCF Phase B — Étapes 5 et 6 : la montagne et ses camps de base.
export default function NewProjectPage() {
  return <NewProjectStudio />;
}
