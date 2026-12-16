import type { AscensionTheme } from "@/lib/types";

/** Pictogramme d'un thème d'ascension. */
export function ThemeIcon({ theme, color, size = 34 }: { theme: AscensionTheme; color: string; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 32 32", fill: "none", stroke: color, strokeWidth: 1.6, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (theme === "mountain")
    return (
      <svg {...common}>
        <path d="M3 26 12 9l5 9 3-5 9 13Z" />
        <path d="m9.5 14 2.5-5 2.6 4.8" fill={color} fillOpacity={0.35} />
      </svg>
    );
  if (theme === "volcano")
    return (
      <svg {...common}>
        <path d="M3 26 11 12h10l8 14Z" />
        <path d="M13 12c0-3 1.5-4 3-6m3 6c0-2-.5-3.5 1.5-5.5M16 12V8" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M16 3c4 3 6 8 6 14l-3 4h-6l-3-4c0-6 2-11 6-14Z" />
      <circle cx="16" cy="12" r="2" />
      <path d="m10 17-4 5 5-1m11-4 4 5-5-1m-6 3v5" strokeLinecap="round" />
    </svg>
  );
}
