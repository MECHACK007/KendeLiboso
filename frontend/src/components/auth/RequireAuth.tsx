"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/components/auth/AuthProvider";

/**
 * Garde d'authentification côté client : sans session, renvoie vers
 * /login?redirect=<page demandée> pour y revenir après connexion.
 *
 * C'est du confort de navigation, pas la sécurité : les données restent
 * protégées par firestore.rules et les Cloud Functions, quoi qu'affiche
 * le navigateur.
 *
 * Le contenu est TOUJOURS rendu : Next 16 valide la navigation instantanée
 * de chaque segment, et un segment masqué ou omis échappe à cette
 * validation (voir docs/messages/instant-unrendered-segment). Tant que la
 * session n'est pas confirmée, un écran opaque le recouvre et `inert` le
 * rend inaccessible. Les pages doivent donc tolérer `user === null`.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const ready = !loading && !!user;

  useEffect(() => {
    if (!loading && !user) {
      // window.location plutôt que useSearchParams : pas de Suspense à prévoir.
      const target = pathname + window.location.search;
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [loading, user, pathname, router]);

  return (
    <div className="relative flex flex-1 flex-col">
      <div inert={!ready} aria-hidden={!ready} className="flex flex-1 flex-col">
        {children}
      </div>
      {!ready && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-background" role="status">
          <p className="text-sm text-muted">Vérification de ta session…</p>
        </div>
      )}
    </div>
  );
}
