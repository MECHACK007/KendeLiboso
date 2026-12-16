import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/PagePlaceholder";

export const metadata: Metadata = { title: "La Montagne" };

export default async function Page(props: PageProps<"/projects/[projectId]">) {
  const params = await props.params;
  return (
    <PagePlaceholder
      title={"La Montagne"}
      subtitle={"Vue principale du projet en 3D (React Three Fiber). " + "Paramètres : " + JSON.stringify(params)}
      cdcf={"CDCF §3 — Navigation 3D immersive"}
      todo={["Montagne procédurale (bruit Perlin/Simplex) selon le thème","4 modes caméra : Satellite, Orbitale, Ascension, Macro (touches 1/2/3/4)","Fly-to au clic sur un camp de base","Particules de commit en temps réel (§4.1)","Avatars « jumeau numérique » des membres (§4.4)","Mini-carte holographique, mode Réduction de mouvement","Fallback 2D SVG si WebGL indisponible"]}
    />
  );
}
