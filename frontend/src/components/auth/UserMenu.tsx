"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import { signOut } from "@/services/auth";

/** Avatar et nom de l'utilisateur + déconnexion (RequireAuth renvoie ensuite vers /login). */
export function UserMenu() {
  const { user } = useAuth();
  const [leaving, setLeaving] = useState(false);
  if (!user) return null;

  const name = user.displayName || user.email || "Mon compte";

  return (
    <div className="flex items-center gap-3 text-sm">
      <Avatar name={user.displayName || user.email} src={user.photoURL} size={32} />
      <span className="hidden max-w-40 truncate text-foreground sm:inline" title={name}>
        {name}
      </span>
      <button
        type="button"
        disabled={leaving}
        onClick={async () => {
          setLeaving(true);
          await signOut();
        }}
        className="rounded-lg border border-border px-3 py-1.5 text-muted transition hover:border-muted hover:text-foreground disabled:opacity-50"
      >
        {leaving ? "Déconnexion…" : "Se déconnecter"}
      </button>
    </div>
  );
}
