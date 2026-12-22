/**
 * Équipe d'un projet et invitations — décisions du 22 décembre 2026 :
 * - rôles : chef et collaborateur (l'observateur est reporté) ;
 * - rejoindre = le lien reçu par e-mail + un code de 30 minutes, 5 essais ;
 * - l'adresse invitée est comparée sans tenir compte des majuscules.
 *
 * Les invitations sont écrites par les Cloud Functions (sendInvite,
 * resendInvite, cancelInvite, acceptInvite) ; seul le chef les lit.
 */
import { FirebaseError } from "firebase/app";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Invitation } from "@/lib/types";

/** Miroirs de backend/functions/src/utils/inviteCode.js. */
export const INVITE_CODE_LENGTH = 6;
export const INVITE_MAX_ATTEMPTS = 5;
export const INVITE_MESSAGE_MAX = 500;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Invitations en attente, les plus récentes d'abord (lecture réservée au chef). */
export function watchPendingInvitations(
  projectId: string,
  onChange: (invitations: Invitation[] | null) => void,
): () => void {
  return onSnapshot(
    // Un seul filtre d'égalité : pas d'index composé à créer. Tri côté client.
    query(collection(db, "projects", projectId, "invitations"), where("status", "==", "PENDING")),
    (snap) => {
      const list = snap.docs.map((d) => ({ ...(d.data() as Omit<Invitation, "id">), id: d.id }));
      list.sort((a, b) => (b.lastSentAt ?? 0) - (a.lastSentAt ?? 0));
      onChange(list);
    },
    () => onChange(null),
  );
}

export type InvitationState = "valid" | "code-expired" | "locked" | "link-expired" | "not-sent";

/** Où en est une invitation en attente, pour l'écran Équipe du chef. */
export function invitationState(inv: Invitation, now: number): InvitationState {
  if (!inv.linkExpiresAt || now > inv.linkExpiresAt) return inv.codesSent ? "link-expired" : "not-sent";
  if (inv.codeLocked) return "locked";
  if (!inv.codeExpiresAt || now > inv.codeExpiresAt) return "code-expired";
  return "valid";
}

/**
 * Saisie du code : lettres en majuscules, chiffres, sans les caractères
 * absents des codes (0, 1, O, I, L), un tiret après le 3e caractère.
 */
export function formatCodeInput(raw: string): string {
  const clean = [...raw.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).join("").slice(0, INVITE_CODE_LENGTH);
  return clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

export function codeIsComplete(formatted: string) {
  return formatted.replace("-", "").length === INVITE_CODE_LENGTH;
}

export interface InviteError {
  message: string;
  /** Raison donnée par le serveur : wrong, locked, code-expired, too-soon… */
  reason?: string;
  attemptsLeft?: number;
}

/** Erreur d'une Cloud Function d'invitation → texte pour l'écran. */
export function inviteError(err: unknown): InviteError {
  if (err instanceof FirebaseError && err.code.startsWith("functions/")) {
    const details = (err as FirebaseError & { details?: { reason?: string; attemptsLeft?: number } }).details;
    if (err.code === "functions/unavailable" && !details?.reason) {
      // Le message du serveur dit déjà quoi faire si l'e-mail n'est pas parti.
      if (err.message && err.message.toUpperCase() !== "UNAVAILABLE") return { message: err.message };
      return { message: "Le serveur ne répond pas. Réessaie dans un instant." };
    }
    if (err.message.toUpperCase() === "INTERNAL") {
      return { message: "Le serveur ne répond pas. Réessaie dans un instant." };
    }
    if (details?.reason === "wrong") {
      const left = details.attemptsLeft ?? 0;
      return {
        message: `Code incorrect. Il te reste ${left} essai${left > 1 ? "s" : ""}.`,
        reason: "wrong",
        attemptsLeft: left,
      };
    }
    // Les messages des fonctions d'invitation sont écrits pour l'utilisateur.
    return { message: err.message, reason: details?.reason, attemptsLeft: details?.attemptsLeft };
  }
  return { message: "Une erreur est survenue. Réessaie dans un instant." };
}

/** « 14 h 32 » */
export function formatClock(ms: number) {
  return new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit" }).format(new Date(ms));
}

/** « il y a 5 min », « il y a 2 h », « le 18 déc. » */
export function formatSince(ms: number, now: number) {
  const minutes = Math.round((now - ms) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return `le ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(ms))}`;
}
