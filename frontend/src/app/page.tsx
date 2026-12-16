import Link from "next/link";

// Phase A — Étape 1 : Splash 3D (le logo K se dessine, la flèche s'élance, le nom se compose)
export default function SplashPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="text-xs uppercase tracking-widest text-muted">MET-Tech</p>
      <h1 className="text-5xl font-bold tracking-tight text-cyan sm:text-7xl">KENDELIBOSO</h1>
      <p className="text-lg text-emerald">L&apos;Ascension Immersive 3D</p>
      <p className="max-w-md text-muted">« Chaque commit est un pas vers le sommet »</p>
      <div className="mt-4 flex gap-3">
        <Link href="/login" className="rounded-lg bg-cyan px-5 py-2.5 font-semibold text-background">
          Commencer l&apos;ascension
        </Link>
      </div>
      <p className="mt-8 text-xs text-muted">À venir : animation Splash 3D (logo K, flèche, nom).</p>
    </main>
  );
}
