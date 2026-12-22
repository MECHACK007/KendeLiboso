"use client";

import { doc, onSnapshot } from "firebase/firestore";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { completeProfileHref } from "@/lib/authRedirect";
import { db } from "@/lib/firebase";
import type { UserProfile } from "@/lib/types";
import { isProfileComplete } from "@/services/profile";

/**
 * Garde de profil, à placer SOUS RequireAuth : tant que l'écran de profil
 * obligatoire n'est pas validé (users/{uid}.profileCompletedAt), renvoie vers
 * /complete-profile?redirect=<page demandée>, comme RequireAuth le fait pour
 * /login. Confort de navigation : la sécurité reste dans firestore.rules.
 *
 * Même principe que RequireAuth : le contenu est toujours rendu (validation
 * de navigation de Next 16), recouvert et `inert` tant que ce n'est pas prêt.
 */
export function RequireProfile({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // Lié à l'uid : changer de compte repart de « inconnu ».
  const [status, setStatus] = useState<{ uid: string; complete: boolean } | null>(null);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return onSnapshot(
      doc(db, "users", uid),
      (snap) => setStatus({ uid, complete: isProfileComplete(snap.data() as Partial<UserProfile> | undefined) }),
      // Lecture impossible (hors ligne…) : on ne bloque pas l'accès pour autant.
      () => setStatus({ uid, complete: true }),
    );
  }, [user]);

  const known = !!user && status?.uid === user.uid;
  const ready = known && status.complete;

  useEffect(() => {
    if (known && !status?.complete) {
      router.replace(completeProfileHref(pathname + window.location.search));
    }
  }, [known, status, pathname, router]);

  return (
    <div className="relative flex flex-1 flex-col">
      <div inert={!ready} aria-hidden={!ready} className="flex flex-1 flex-col">
        {children}
      </div>
      {!ready && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background" role="status">
          <p className="text-sm text-muted">Préparation de ton profil…</p>
        </div>
      )}
    </div>
  );
}
