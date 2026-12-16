/**
 * Création d'une montagne — CDCF Phase B, étapes 5 et 6.
 * L'utilisateur devient l'Admin (ownerId). Le trigger onProjectCreate
 * ajoute ensuite le projet à son profil (users/{uid}.projectIds).
 */
import {
  Timestamp,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { AscensionTheme, Milestone, Project, ProjectRole, UserProfile } from "@/lib/types";

export interface NewProjectInput {
  name: string;
  description: string;
  /** Date cible (fin de journée locale), ou null. */
  targetDate: Date | null;
  ascensionTheme: AscensionTheme;
  /** Camps de base à 25 / 50 / 75 / 100 %. */
  camps: { name: string; threshold: number }[];
}

export async function createProject(uid: string, input: NewProjectInput): Promise<string> {
  const projectRef = doc(collection(db, "projects"));

  await setDoc(projectRef, {
    name: input.name,
    description: input.description || null,
    ownerId: uid,
    members: [],
    observers: [],
    status: "ACTIVE",
    progress: 0,
    tasksTotal: 0,
    tasksDone: 0,
    ascensionTheme: input.ascensionTheme,
    targetDate: input.targetDate ? Timestamp.fromDate(input.targetDate) : null,
    ceremonyCompleted: false,
    timelapseUrl: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Les règles des jalons lisent le projet : il doit exister avant ce lot.
  const batch = writeBatch(db);
  input.camps.forEach((camp, order) => {
    batch.set(doc(collection(projectRef, "milestones")), {
      name: camp.name,
      threshold: camp.threshold,
      order,
      status: "PENDING",
      createdAt: serverTimestamp(),
    });
  });
  await batch.commit();

  return projectRef.id;
}

/* ─────────────────────────── Lecture ─────────────────────────── */

export interface MyProjects {
  /** null tant que le profil n'est pas chargé. */
  projects: Project[] | null;
  profile: UserProfile | null;
  error: string | null;
}

/**
 * « Mes montagnes » en temps réel : le profil donne la liste des projets
 * (users/{uid}.projectIds, tenue à jour par les triggers), puis chaque
 * projet est écouté séparément. Les règles n'autorisent la lecture qu'aux
 * membres et observateurs, d'où un écouteur par document plutôt qu'une requête.
 */
export function watchMyProjects(uid: string, onChange: (state: MyProjects) => void): () => void {
  const docs = new Map<string, Project | "missing">();
  const listeners = new Map<string, () => void>();
  let ids: string[] | null = null;
  let profile: UserProfile | null = null;

  const emit = (error: string | null = null) => {
    if (!ids) return onChange({ projects: null, profile, error });
    // On attend que chaque projet ait répondu une fois, pour éviter un affichage en cascade.
    if (ids.some((id) => !docs.has(id))) return;
    const projects = ids.map((id) => docs.get(id)).filter((p): p is Project => !!p && p !== "missing");
    onChange({ projects, profile, error });
  };

  const stopProfile = onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      profile = snap.exists() ? ({ uid, ...snap.data() } as UserProfile) : null;
      ids = [...new Set(profile?.projectIds ?? [])];

      for (const [id, stop] of listeners) {
        if (!ids.includes(id)) {
          stop();
          listeners.delete(id);
          docs.delete(id);
        }
      }
      for (const id of ids) {
        if (listeners.has(id)) continue;
        listeners.set(
          id,
          onSnapshot(
            doc(db, "projects", id),
            (p) => {
              docs.set(id, p.exists() ? ({ ...(p.data() as Omit<Project, "id">), id } as Project) : "missing");
              emit();
            },
            // Projet supprimé ou accès retiré : on l'ignore simplement.
            () => {
              docs.set(id, "missing");
              emit();
            },
          ),
        );
      }
      emit();
    },
    (err) => {
      console.error(err);
      onChange({ projects: [], profile, error: "Impossible de charger tes montagnes." });
    },
  );

  return () => {
    stopProfile();
    listeners.forEach((stop) => stop());
  };
}

/** Camps de base d'un projet, triés par seuil. */
export function watchMilestones(projectId: string, onChange: (milestones: Milestone[]) => void): () => void {
  return onSnapshot(
    query(collection(db, "projects", projectId, "milestones"), orderBy("threshold")),
    (snap) => onChange(snap.docs.map((d) => ({ ...(d.data() as Omit<Milestone, "id">), id: d.id }))),
    () => onChange([]),
  );
}

/** Rôle de l'utilisateur dans un projet (CDCF §2 : Admin, Collaborateur, Observateur). */
export function roleIn(project: Project, uid: string): ProjectRole {
  if (project.ownerId === uid) return "admin";
  if (project.members?.includes(uid)) return "collaborator";
  return "observer";
}

/**
 * Un projet en temps réel. null : introuvable ou accès refusé (les règles
 * ne laissent lire que les membres et observateurs).
 */
export function watchProject(projectId: string, onChange: (project: Project | null) => void): () => void {
  return onSnapshot(
    doc(db, "projects", projectId),
    (snap) => onChange(snap.exists() ? ({ ...(snap.data() as Omit<Project, "id">), id: snap.id } as Project) : null),
    () => onChange(null),
  );
}
