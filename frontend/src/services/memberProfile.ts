/**
 * Page Profil d'un membre (version stable, 22 déc. 2026).
 *
 * Lit le profil users/{uid}, ses badges « Sommet Atteint » et ses montagnes.
 * Les règles Firestore ne laissent lire un profil qu'à lui-même et aux
 * personnes qui partagent au moins une montagne avec lui (projectIds). Pour
 * les montagnes, chacun ne voit que celles dont il fait partie : sur le profil
 * d'un coéquipier, on ne montre que les montagnes partagées.
 *
 * Pas de fiche publique sans connexion ici, ni d'autres badges que le sommet :
 * ils viendront dans une version suivante.
 */
import { FirebaseError } from "firebase/app";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { AscensionTheme, Badge, Project, ProjectRole, Task, UserProfile } from "@/lib/types";
import { projectProgress } from "@/services/camps";
import { isSummitReached } from "@/services/summit";

/** Une montagne vue depuis le profil : rôle du membre, progression, ses tâches terminées. */
export interface ProfileMountain {
  id: string;
  name: string;
  theme: AscensionTheme;
  role: ProjectRole;
  progress: number;
  status: "ACTIVE" | "COMPLETED" | "ARCHIVED";
  summited: boolean;
  /** Tâches terminées où le membre était assigné ; null si illisible. */
  tasksDone: number | null;
}

/** Un sommet atteint : badge « Sommet Atteint » et/ou montagne à 100 %. */
export interface ProfileSummit {
  projectId: string;
  name: string;
  theme: AscensionTheme | null;
  earnedAt: Date | null;
  /** Le lecteur fait partie de cette montagne : on peut l'ouvrir. */
  canOpen: boolean;
  role: ProjectRole | null;
}

export interface MemberProfileView {
  uid: string;
  name: string;
  photoURL: string | null;
  githubUsername: string | null;
  summits: ProfileSummit[];
  /** Montagnes en cours (ni archivées, ni au sommet). */
  current: ProfileMountain[];
  /** Somme des tâches terminées sur les montagnes visibles ; null si rien n'a pu être compté. */
  tasksDone: number | null;
}

export type MemberProfileResult =
  | { kind: "ok"; view: MemberProfileView }
  /** Profil introuvable, ou pas de montagne partagée (règles Firestore). */
  | { kind: "hidden" }
  | { kind: "error" };

/** Identifiant GitHub valide (lettres, chiffres, tirets, 39 caractères). */
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function safeGithubLogin(login: unknown): string | null {
  return typeof login === "string" && GITHUB_LOGIN.test(login) ? login : null;
}

/** Rôle du membre dans la montagne, ou null s'il n'en fait plus partie. */
export function roleIn(project: Pick<Project, "ownerId" | "members" | "observers">, uid: string): ProjectRole | null {
  if (project.ownerId === uid) return "admin";
  if ((project.members ?? []).includes(uid)) return "collaborator";
  if ((project.observers ?? []).includes(uid)) return "observer";
  return null;
}

export const ROLE_LABEL: Record<ProjectRole, string> = {
  admin: "Chef",
  collaborator: "Collaborateur",
  observer: "Observateur",
};

function stamp(t: { toDate?: () => Date } | undefined | null): Date | null {
  return t && typeof t.toDate === "function" ? t.toDate() : null;
}

/**
 * Assemble la page à partir de ce qui a pu être lu. Pur : pas d'accès réseau.
 * Les sommets viennent des badges (même pour une montagne que le lecteur ne
 * voit pas) et des montagnes visibles qui ont atteint le sommet.
 */
export function buildProfileView(
  uid: string,
  profile: UserProfile,
  badges: Badge[],
  projects: Project[],
  doneByProject: Map<string, number | null>,
): MemberProfileView {
  const mountains: ProfileMountain[] = [];
  for (const p of projects) {
    const role = roleIn(p, uid);
    if (!role) continue;
    const summited = isSummitReached(p);
    mountains.push({
      id: p.id,
      name: p.name,
      theme: p.ascensionTheme ?? "mountain",
      role,
      progress: summited ? Math.max(projectProgress(p), 100) : projectProgress(p),
      status: p.status ?? "ACTIVE",
      summited,
      tasksDone: doneByProject.get(p.id) ?? null,
    });
  }
  const byId = new Map(mountains.map((m) => [m.id, m]));

  const summits = new Map<string, ProfileSummit>();
  for (const b of badges) {
    if (b.type !== "SUMMIT" || !b.projectId || summits.has(b.projectId)) continue;
    const m = byId.get(b.projectId);
    summits.set(b.projectId, {
      projectId: b.projectId,
      name: m?.name ?? b.projectName ?? "Montagne",
      theme: m?.theme ?? null,
      earnedAt: stamp(b.earnedAt),
      canOpen: !!m,
      role: m?.role ?? null,
    });
  }
  // Sommet atteint sans badge (ancien projet, ou badge pas encore écrit) : on le montre quand même.
  for (const p of projects) {
    const m = byId.get(p.id);
    if (!m?.summited || summits.has(p.id)) continue;
    summits.set(p.id, {
      projectId: p.id,
      name: m.name,
      theme: m.theme,
      earnedAt: stamp(p.completedAt),
      canOpen: true,
      role: m.role,
    });
  }

  const counted = mountains.map((m) => m.tasksDone).filter((n): n is number => n !== null);

  return {
    uid,
    name: profile.displayName?.trim() || "Grimpeur sans nom",
    photoURL: profile.photoURL ?? null,
    githubUsername: safeGithubLogin(profile.githubUsername),
    summits: [...summits.values()].sort((a, b) => (b.earnedAt?.getTime() ?? 0) - (a.earnedAt?.getTime() ?? 0)),
    current: mountains
      .filter((m) => !m.summited && m.status !== "ARCHIVED")
      .sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, "fr")),
    tasksDone: counted.length ? counted.reduce((s, n) => s + n, 0) : null,
  };
}

/** Tâches terminées du membre dans une montagne (une tâche à plusieurs compte pour chacun). */
async function countDoneTasks(projectId: string, uid: string): Promise<number | null> {
  try {
    const snap = await getDocs(
      query(collection(db, "projects", projectId, "tasks"), where("assignedTo", "array-contains", uid)),
    );
    return snap.docs.filter((d) => (d.data() as Task).status === "DONE").length;
  } catch {
    return null;
  }
}

/** Charge tout ce que la page Profil montre pour ce membre. */
export async function loadMemberProfile(uid: string): Promise<MemberProfileResult> {
  let profile: UserProfile;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return { kind: "hidden" };
    profile = { ...(snap.data() as Omit<UserProfile, "uid">), uid };
  } catch (err) {
    if (err instanceof FirebaseError && err.code === "permission-denied") return { kind: "hidden" };
    console.error(err);
    return { kind: "error" };
  }

  const ids = [...new Set(profile.projectIds ?? [])];
  const [badges, projects] = await Promise.all([
    getDocs(collection(db, "users", uid, "badges"))
      .then((s) => s.docs.map((d) => ({ ...(d.data() as Omit<Badge, "id">), id: d.id }) as Badge))
      .catch(() => [] as Badge[]),
    Promise.all(
      ids.map((id) =>
        getDoc(doc(db, "projects", id))
          // Montagne non partagée avec le lecteur, ou supprimée : on l'ignore.
          .then((s) => (s.exists() ? ({ ...(s.data() as Omit<Project, "id">), id: s.id } as Project) : null))
          .catch(() => null),
      ),
    ),
  ]);
  const visible = projects.filter((p): p is Project => !!p && !!roleIn(p, uid));
  const counts = await Promise.all(visible.map((p) => countDoneTasks(p.id, uid)));
  const doneByProject = new Map(visible.map((p, i) => [p.id, counts[i]]));

  return { kind: "ok", view: buildProfileView(uid, profile, badges, visible, doneByProject) };
}
