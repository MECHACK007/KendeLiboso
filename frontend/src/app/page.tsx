import Image from "next/image";
import Link from "next/link";
import logo from "../../public/brand/kendeliboso-logo.webp";

// Phase A — Étape 1 : Splash (à venir : animation 3D — le K se dessine, la flèche s'élance)
export default function SplashPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-12 text-center">
      <h1 className="sr-only">KendeLiboso — L&apos;Ascension Immersive 3D</h1>
      <Image
        src={logo}
        alt="KendeLiboso"
        priority
        sizes="(max-width: 768px) 100vw, 720px"
        // Fondu des bords : l'image a un fond opaque, on efface son contour rectangulaire
        className="h-auto w-full max-w-180 mask-[radial-gradient(ellipse_at_center,black_55%,transparent_78%)]"
      />
      <p className="-mt-4 text-lg text-emerald">L&apos;Ascension Immersive 3D</p>
      <p className="max-w-md text-muted">« Chaque commit est un pas vers le sommet »</p>
      <Link
        href="/login"
        className="mt-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-6 py-3 font-semibold text-background transition hover:opacity-90"
      >
        Commencer l&apos;ascension
      </Link>
    </main>
  );
}
