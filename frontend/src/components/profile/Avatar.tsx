"use client";

import { useState } from "react";

/** Initiales affichées quand il n'y a pas de photo : « Amina Mbemba » → « AM ». */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? [...words[0]].slice(0, 2) : [[...words[0]][0], [...words[words.length - 1]][0]];
  return letters.join("").toLocaleUpperCase("fr-FR");
}

/**
 * Avatar rond : la photo si elle existe et se charge, sinon les initiales
 * sur le dégradé cyan → émeraude de la marque.
 */
export function Avatar({
  name,
  src,
  size = 48,
  className = "",
}: {
  name: string | null | undefined;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  // Photo cassée (lien expiré, hors ligne) : on retombe sur les initiales.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = !!src && src !== failedSrc;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-cyan to-emerald font-bold text-background select-none ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden
    >
      {showPhoto ? (
        // Photos Google / GitHub / Storage : domaines variés, pas de next/image ici.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
