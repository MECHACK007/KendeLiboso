"use client";

/** Hooks navigateur partagés (lecture seule, sûrs pendant le rendu serveur). */
import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Date du jour (AAAA-MM-JJ) : stable pendant le rendu, null côté serveur. */
export function useToday(): string | null {
  return useSyncExternalStore(
    () => () => {},
    () => toInputDate(new Date()),
    () => null,
  );
}

let webglCache: boolean | undefined;
/** null pendant le rendu serveur, puis true/false une fois dans le navigateur. */
export function useWebglSupport(): boolean | null {
  return useSyncExternalStore(
    () => () => {},
    () => {
      if (webglCache === undefined) {
        try {
          const c = document.createElement("canvas");
          webglCache = !!(c.getContext("webgl2") || c.getContext("webgl"));
        } catch {
          webglCache = false;
        }
      }
      return webglCache;
    },
    () => null,
  );
}

export function toInputDate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatShort(d: Date) {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(d);
}

/* Horloge partagée : une seule minuterie pour tous les composants abonnés. */
let nowValue = 0;
const nowListeners = new Set<() => void>();
let nowTimer: ReturnType<typeof setInterval> | null = null;

function subscribeNow(onChange: () => void) {
  nowListeners.add(onChange);
  if (!nowTimer) {
    nowTimer = setInterval(() => {
      nowValue = Date.now();
      nowListeners.forEach((l) => l());
    }, 15_000);
  }
  return () => {
    nowListeners.delete(onChange);
    if (nowListeners.size === 0 && nowTimer) {
      clearInterval(nowTimer);
      nowTimer = null;
    }
  };
}

/** Heure actuelle (ms), rafraîchie toutes les 15 s ; 0 pendant le rendu serveur. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribeNow,
    () => {
      if (nowValue === 0) nowValue = Date.now();
      return nowValue;
    },
    () => 0,
  );
}
