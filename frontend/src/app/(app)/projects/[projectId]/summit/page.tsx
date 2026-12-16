import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "Le Sommet" };

export default async function Page(props: PageProps<"/projects/[projectId]/summit">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"Le Sommet"}
      subtitle={"" + "Paramètres : " + JSON.stringify(params)}
      cdcf={"Phase E — Étapes 17-19 · §4.2-4.3"}
      todo={["Cérémonie du Sommet : caméra en envol, drapeau cyan/émeraude, confettis","Écran de félicitations nominatif par contributeur","Time-Lapse de l'Ascension (timelapseUrl), export MP4","Projet ARCHIVED en lecture seule"]}
    />
  );
}
