"use client";

/**
 * Écran Équipe d'un projet — CDCF Phase B, étape 8, décisions du 22 déc. 2026.
 *
 * Tout le monde voit la cordée : le chef et les collaborateurs, avec leur rôle.
 * Le chef, en plus :
 *   - invite par e-mail (rôle Collaborateur ; l'observateur est reporté) ;
 *   - voit les invitations en attente et l'état de leur code
 *     (valable 30 minutes, bloqué après 5 essais faux) ;
 *   - renvoie un nouveau code ou annule une invitation.
 *
 * Téléphone d'abord (360 px), zones tactiles de 44 px au moins.
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { Avatar } from "@/components/profile/Avatar";
import { ErrorNote, Loading, PlusIcon, ProjectNotFound } from "@/components/tasks/taskUi";
import { useTaskContext } from "@/components/tasks/useTaskContext";
import { useNow } from "@/lib/clientHooks";
import type { Invitation } from "@/lib/types";
import { cancelInvite, resendInvite, sendInvite } from "@/services/functions";
import {
  INVITE_MAX_ATTEMPTS,
  INVITE_MESSAGE_MAX,
  formatClock,
  formatSince,
  inviteError,
  invitationState,
  watchPendingInvitations,
} from "@/services/team";
import type { TeamMember } from "@/services/tasks";

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-cyan to-emerald px-5 font-semibold text-background transition hover:opacity-90 disabled:opacity-50";
const secondary =
  "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm transition hover:border-muted disabled:opacity-50";
const field =
  "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base outline-none transition focus:border-cyan";

/** Délai entre deux codes pour une même invitation (RESEND_DELAY_MS côté serveur). */
const RESEND_DELAY_MS = 60_000;

export function TeamScreen() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const { project, team } = useTaskContext(projectId, { withTasks: false });

  if (project === undefined) return <Loading label="Chargement…" />;
  if (!project || !user) return <ProjectNotFound />;

  const isChef = project.ownerId === user.uid;
  // Montagne archivée : lecture seule, on n'invite plus (réglages du projet).
  const archived = project.status === "ARCHIVED";

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 sm:px-6 md:py-8">
      <header className="min-w-0">
        <p className="truncate text-xs uppercase tracking-widest text-cyan">{project.name}</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Équipe</h1>
        <p className="mt-1 text-sm text-muted">
          {archived
            ? "Montagne archivée : la cordée ne change plus jusqu'à sa restauration."
            : isChef
            ? "Invite ta cordée : chaque personne reçoit un lien et un code valable 30 minutes."
            : "La cordée de cette montagne. Seul le chef invite de nouveaux membres."}
        </p>
      </header>

      <MembersList members={team} expected={1 + (project.members?.length ?? 0)} myUid={user.uid} />

      {isChef && (
        <>
          {!archived && <InviteForm projectId={project.id} />}
          <PendingInvitations projectId={project.id} />
        </>
      )}
    </section>
  );
}

/* ─────────────────────────── La cordée ─────────────────────────── */

function MembersList({ members, expected, myUid }: { members: TeamMember[]; expected: number; myUid: string }) {
  return (
    <section aria-labelledby="team-members" className="rounded-xl border border-border bg-surface">
      <h2 id="team-members" className="flex items-baseline justify-between px-4 pt-4 font-semibold">
        La cordée
        <span className="text-sm font-normal text-muted">
          {expected} membre{expected > 1 ? "s" : ""}
        </span>
      </h2>
      {members.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted" role="status">
          Chargement de la cordée…
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {members.map((m) => (
            <li key={m.uid}>
              {/* Chaque membre ouvre son profil (badges, montagnes partagées). */}
              <Link
                href={m.uid === myUid ? "/profile" : `/profile/${m.uid}`}
                className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition hover:bg-white/5"
              >
                <Avatar name={m.name} src={m.photoURL} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {m.name}
                    {m.uid === myUid && <span className="ml-1.5 text-sm font-normal text-muted">(toi)</span>}
                  </span>
                </span>
                <RoleBadge isOwner={m.isOwner} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {expected === 1 && members.length > 0 && (
        <p className="border-t border-border px-4 py-3 text-sm text-muted">
          Pour l&apos;instant, tu grimpes en solo : en solo, un push direct sur la branche suivie fait aussi avancer les tâches.
        </p>
      )}
    </section>
  );
}

function RoleBadge({ isOwner }: { isOwner: boolean }) {
  return isOwner ? (
    <span className="shrink-0 rounded-full border border-emerald/40 bg-emerald/10 px-2.5 py-0.5 text-xs text-emerald">Chef</span>
  ) : (
    <span className="shrink-0 rounded-full border border-cyan/40 bg-cyan/10 px-2.5 py-0.5 text-xs text-cyan">Collaborateur</span>
  );
}

/* ─────────────────────────── Inviter (chef) ─────────────────────────── */

function InviteForm({ projectId }: { projectId: string }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [withMessage, setWithMessage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<{ email: string; reused: boolean } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const address = email.trim();
    if (!address) return;
    setBusy(true);
    setError(null);
    setSentTo(null);
    try {
      const { data } = await sendInvite({
        projectId,
        email: address,
        role: "collaborator",
        message: withMessage ? message.trim() : undefined,
      });
      setSentTo({ email: address, reused: data.reused });
      setEmail("");
      setMessage("");
      setWithMessage(false);
    } catch (err) {
      setError(inviteError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4" aria-labelledby="invite-title">
      <h2 id="invite-title" className="font-semibold">
        Inviter par e-mail
      </h2>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-muted">Adresse e-mail</span>
        <input
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={254}
          placeholder="joel@exemple.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={field}
        />
      </label>

      {withMessage ? (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="flex justify-between text-muted">
            Un mot pour la personne
            <span aria-hidden>
              {message.length}/{INVITE_MESSAGE_MAX}
            </span>
          </span>
          <textarea
            rows={3}
            maxLength={INVITE_MESSAGE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="On attaque l'écran des tâches cette semaine !"
            className={`${field} py-2.5`}
          />
        </label>
      ) : (
        <button type="button" onClick={() => setWithMessage(true)} className="flex min-h-11 items-center gap-2 self-start text-sm text-cyan">
          <PlusIcon className="h-4 w-4" />
          Ajouter un mot
        </button>
      )}

      <p className="text-xs text-muted">
        Rôle : Collaborateur. La personne reçoit un lien et un code valable 30 minutes ({INVITE_MAX_ATTEMPTS} essais). Elle doit
        se connecter avec cette adresse.
      </p>

      <ErrorNote message={error} />
      {sentTo && (
        <p role="status" className="rounded-lg border border-emerald/40 bg-emerald/10 px-3 py-2 text-sm text-emerald">
          {sentTo.reused
            ? `Déjà invitée : un nouveau code est parti à ${sentTo.email}.`
            : `Invitation envoyée à ${sentTo.email}.`}
        </p>
      )}

      <button type="submit" disabled={busy || !email.trim()} className={primary}>
        {busy ? "Envoi…" : "Envoyer l'invitation"}
      </button>
    </form>
  );
}

/* ─────────────────────────── Invitations en attente (chef) ─────────────────────────── */

function PendingInvitations({ projectId }: { projectId: string }) {
  // undefined = chargement, null = lecture refusée.
  const [state, setState] = useState<{ id: string; list: Invitation[] | null } | null>(null);
  const now = useNow();

  useEffect(() => watchPendingInvitations(projectId, (list) => setState({ id: projectId, list })), [projectId]);

  const list = state?.id === projectId ? state.list : undefined;

  return (
    <section aria-labelledby="pending-title" className="rounded-xl border border-border bg-surface">
      <h2 id="pending-title" className="flex items-baseline justify-between px-4 pt-4 font-semibold">
        Invitations en attente
        {list && list.length > 0 && <span className="text-sm font-normal text-muted">{list.length}</span>}
      </h2>
      {list === undefined ? (
        <p className="px-4 py-6 text-sm text-muted" role="status">
          Chargement…
        </p>
      ) : list === null ? (
        <p className="px-4 py-6 text-sm text-muted">Impossible de lire les invitations pour l&apos;instant.</p>
      ) : list.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted">Aucune invitation en attente.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {list.map((inv) => (
            <InvitationRow key={inv.id} projectId={projectId} invitation={inv} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InvitationRow({ projectId, invitation, now }: { projectId: string; invitation: Invitation; now: number }) {
  const [busy, setBusy] = useState<"resend" | "cancel" | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const status = now ? invitationState(invitation, now) : "valid";
  const waitMs = invitation.lastSentAt ? invitation.lastSentAt + RESEND_DELAY_MS - now : 0;
  const tooSoon = now > 0 && waitMs > 0;

  const statusLine = {
    valid: invitation.codeExpiresAt ? `Code valable jusqu'à ${formatClock(invitation.codeExpiresAt)}` : "Code envoyé",
    "code-expired": "Code expiré : renvoie-en un si la personne n'a pas pu rejoindre",
    locked: `Code bloqué après ${INVITE_MAX_ATTEMPTS} essais faux`,
    "link-expired": "Lien expiré (plus de 7 jours)",
    "not-sent": "L'e-mail n'est pas parti",
  }[status];
  const statusTone = status === "valid" ? "text-emerald" : status === "code-expired" ? "text-muted" : "text-amber-200";

  async function run(kind: "resend" | "cancel") {
    setBusy(kind);
    setError(null);
    setResent(false);
    try {
      if (kind === "resend") {
        await resendInvite({ projectId, inviteId: invitation.id });
        setResent(true);
      } else {
        await cancelInvite({ projectId, inviteId: invitation.id });
      }
    } catch (err) {
      setError(inviteError(err).message);
    } finally {
      setBusy(null);
      setConfirmCancel(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{invitation.email}</p>
        <p className={`text-sm ${statusTone}`}>{statusLine}</p>
        {invitation.lastSentAt && now > 0 && (
          <p className="text-xs text-muted">
            Dernier envoi {formatSince(invitation.lastSentAt, now)}
            {invitation.codesSent && invitation.codesSent > 1 ? ` · ${invitation.codesSent} codes envoyés` : ""}
          </p>
        )}
      </div>

      <ErrorNote message={error} />
      {resent && (
        <p role="status" className="text-sm text-emerald">
          Nouveau code envoyé.
        </p>
      )}

      {confirmCancel ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Annuler l&apos;invitation ?</span>
          <button
            type="button"
            onClick={() => run("cancel")}
            disabled={busy !== null}
            className="flex min-h-11 items-center rounded-lg border border-red-500/50 px-4 text-sm text-red-300 disabled:opacity-50"
          >
            {busy === "cancel" ? "Annulation…" : "Oui, annuler"}
          </button>
          <button type="button" onClick={() => setConfirmCancel(false)} disabled={busy !== null} className={secondary}>
            Non
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => run("resend")}
            disabled={busy !== null || tooSoon}
            className={secondary}
            title={tooSoon ? "Un code vient de partir : attends une minute." : undefined}
          >
            {busy === "resend" ? "Envoi…" : tooSoon ? "Renvoyer (dans 1 min)" : "Renvoyer un code"}
          </button>
          <button
            type="button"
            onClick={() => setConfirmCancel(true)}
            disabled={busy !== null}
            className="flex min-h-11 items-center rounded-lg px-4 text-sm text-muted transition hover:text-red-300 disabled:opacity-50"
          >
            Annuler
          </button>
        </div>
      )}
    </li>
  );
}
