"use client";

/** Petits éléments visuels partagés par la liste et le détail des tâches. */
import Link from "next/link";
import { Avatar } from "@/components/profile/Avatar";
import type { Milestone, TaskStatus } from "@/lib/types";
import { STATUS_LABEL, type TeamMember } from "@/services/tasks";

/** Couleur de chaque statut : gris, cyan, ambre, puis l'émeraude du sommet. */
export const STATUS_STYLE: Record<TaskStatus, { dot: string; chip: string; column: string }> = {
  TODO: { dot: "bg-muted", chip: "border-border text-muted", column: "border-t-muted/60" },
  IN_PROGRESS: { dot: "bg-cyan", chip: "border-cyan/40 bg-cyan/10 text-cyan", column: "border-t-cyan" },
  IN_REVIEW: { dot: "bg-amber-300", chip: "border-amber-300/40 bg-amber-300/10 text-amber-200", column: "border-t-amber-300" },
  DONE: { dot: "bg-emerald", chip: "border-emerald/40 bg-emerald/10 text-emerald", column: "border-t-emerald" },
};

export function StatusBadge({ status, className = "" }: { status: TaskStatus; className?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${s.chip} ${className}`}>
      {status === "DONE" ? <CheckIcon className="h-3 w-3" /> : <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden />}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Avatars empilés des personnes assignées, ou « Personne » si la tâche est libre. */
export function AssigneeStack({ uids, team, size = 24 }: { uids: string[]; team: TeamMember[]; size?: number }) {
  if (uids.length === 0) return <span className="text-xs text-muted">Personne</span>;
  const people = uids.map((uid) => team.find((m) => m.uid === uid) ?? { uid, name: "?", photoURL: null });
  const label = people.map((p) => p.name).join(", ");
  return (
    <span className="flex items-center" title={label}>
      <span className="sr-only">Assignée à {label}</span>
      {people.slice(0, 3).map((p, i) => (
        <Avatar key={p.uid} name={p.name} src={p.photoURL} size={size} className={`ring-2 ring-surface ${i > 0 ? "-ml-2" : ""}`} />
      ))}
      {people.length > 3 && <span className="ml-1 text-xs text-muted">+{people.length - 3}</span>}
    </span>
  );
}

/** Nom du camp de rattachement, ou rien. */
export function campName(milestones: Milestone[], milestoneId: string | null | undefined) {
  if (!milestoneId) return null;
  return milestones.find((m) => m.id === milestoneId)?.name ?? null;
}

export function CampChip({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate text-xs text-muted">
      <FlagIcon className="h-3 w-3 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center px-6 py-20 text-sm text-muted" role="status">
      <span className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-cyan motion-reduce:animate-none" />
        {label}
      </span>
    </div>
  );
}

export function ProjectNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <p className="text-5xl" aria-hidden>
        🌫️
      </p>
      <h1 className="text-2xl font-bold">Cette montagne est dans le brouillard</h1>
      <p className="max-w-md text-muted">
        Le projet n&apos;existe pas, ou tu ne fais pas (encore) partie de sa cordée. Demande une invitation à son Admin.
      </p>
      <Link
        href="/projects"
        className="flex min-h-11 items-center rounded-lg bg-linear-to-r from-cyan to-emerald px-5 text-sm font-semibold text-background"
      >
        Retour à mes montagnes
      </Link>
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
      {message}
    </p>
  );
}

/* ─────────────────────────── Icônes ─────────────────────────── */

export function CheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={3}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 12 5 5L20 7" />
    </svg>
  );
}

export function FlagIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 21V4m0 0h11l-2 4 2 4H5" />
    </svg>
  );
}

export function PlusIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function GitIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="9" r="2.5" />
      <path strokeLinecap="round" d="M6 8.5v7M18 11.5c0 3-3 3.5-9.5 5" />
    </svg>
  );
}
