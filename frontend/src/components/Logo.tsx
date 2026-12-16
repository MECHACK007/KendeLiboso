import Image from "next/image";
import Link from "next/link";

/**
 * Logo KendeLiboso : symbole « K » (montagne + flèche) suivi du nom.
 * Le fond de l'image est celui du site (#131b1e), elle s'y fond sans cadre.
 */
export function Logo({ href = "/", size = 32 }: { href?: string; size?: number }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2" aria-label="KendeLiboso — accueil">
      <Image
        src="/brand/kendeliboso-mark-160.png"
        alt=""
        width={size}
        height={size}
        priority
      />
      <span className="bg-linear-to-r from-cyan to-emerald bg-clip-text text-lg font-bold tracking-tight text-transparent">
        KendeLiboso
      </span>
    </Link>
  );
}
