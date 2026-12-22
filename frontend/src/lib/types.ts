/**
 * Modèle de données — aligné sur backend/firestore.rules,
 * backend/functions et la section 5 du CDCF v2.0.
 */
import type { Timestamp } from "firebase/firestore";

export type CameraMode = "satellite" | "orbital" | "ascension" | "macro";
export type AscensionTheme = "mountain" | "volcano" | "rocket";
export type ProjectRole = "admin" | "collaborator" | "observer";
export type TaskStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE";
export type MilestoneStatus = "PENDING" | "COMPLETED";
/**
 * ACTIVE : en cours. COMPLETED : sommet atteint (100 %), posé une seule fois
 * par le trigger onTaskWrite. ARCHIVED : rangé par le chef, en lecture seule.
 * Décision du 22 déc. 2026 : le front suit les statuts du serveur.
 */
export type ProjectStatus = "ACTIVE" | "COMPLETED" | "ARCHIVED";
export type BadgeType = "SUMMIT" | "FIRST_COMMIT" | "SPEED_CLIMBER" | "TEAM_PLAYER";

// users/{uid}
export interface UserProfile {
  uid: string;
  displayName?: string;
  email?: string;
  /** Avatar : photo du fournisseur, photo importée (Storage), ou null = initiales. */
  photoURL?: string | null;
  projectIds?: string[];
  githubId?: string;
  githubUsername?: string;
  githubAvatarUrl?: string;
  githubLinkedAt?: Timestamp;
  cameraPrefs?: { reduceMotion: boolean; defaultMode: CameraMode };
  /** Fournisseur de la première connexion, écrit par onUserCreate. */
  provider?: string;
  /** Saisi à l'onboarding (écran 1). */
  teamName?: string;
  /** Posé à la fin de l'onboarding, même sans projet créé. */
  onboardedAt?: Timestamp;
  /** Posé quand l'écran de profil obligatoire est validé (nom + avatar). */
  profileCompletedAt?: Timestamp;
}

// users/{uid}/badges/{id}
export interface Badge {
  id: string;
  projectId: string;
  projectName: string;
  earnedAt: Timestamp;
  type: BadgeType;
}

// projects/{id}
export interface Project {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  members: string[];
  observers?: string[];
  targetDate?: Timestamp;
  status?: ProjectStatus;
  progress?: number;
  tasksTotal?: number;
  tasksDone?: number;
  ascensionTheme: AscensionTheme;
  /** Posé avec status COMPLETED quand la progression atteint 100 %. */
  completedAt?: Timestamp;
  /**
   * Sommet atteint : posé à true par le serveur avec COMPLETED. Chaque membre
   * voit ensuite l'écran de félicitations une fois (projects/{id}/summitSeen/{uid}).
   */
  ceremonyPending?: boolean;
  /** Ancien champ des projets créés avant le 22 déc. 2026 (plus écrit). */
  ceremonyCompleted?: boolean;
  timelapseUrl?: string | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  /** Dépôt lié, écrit uniquement par les Cloud Functions de l'écran GitHub. */
  githubRepo?: GithubRepoLink;
}

/**
 * projects/{id}.githubRepo — dépôt lié et branche suivie.
 * Règle du 22 déc. 2026 : seule une fusion dans trackedBranch faite par le
 * chef termine une tâche ; en solo, un push direct du chef sur trackedBranch.
 */
export interface GithubRepoLink {
  /** Identifiant numérique GitHub du dépôt (stable si le dépôt est renommé). */
  repoId?: number;
  owner: string;
  name: string;
  fullName?: string;
  private?: boolean;
  webhookId?: number | string;
  /** Branche suivie, develop par défaut. */
  trackedBranch?: string;
  /** Protection de la branche suivie, lue sur GitHub à la liaison. */
  trackedBranchProtected?: boolean;
  repoDefaultBranch?: string;
  /** Ancien champ (liaisons faites avant l'écran GitHub). */
  defaultBranch?: string;
  taskRefPattern: string; // ex: "#task-"
  linkedBy?: string;
  linkedAt?: Timestamp;
}

/**
 * projects/{id}/invitations/{inviteId} — lu par le chef (écran Équipe),
 * écrit uniquement par les Cloud Functions. Le code n'y figure pas.
 * Décisions du 22 déc. 2026 : lien + code de 30 minutes, 5 essais.
 */
export type InvitationStatus = "PENDING" | "ACCEPTED" | "CANCELLED";

export interface Invitation {
  id: string;
  email: string;
  emailLower?: string;
  role: "collaborator" | "observer";
  invitedBy: string;
  inviterName?: string;
  message?: string;
  status: InvitationStatus;
  createdAt?: Timestamp;
  /** Échéances en millisecondes (Date.now()). */
  linkExpiresAt?: number;
  codeExpiresAt?: number;
  codesSent?: number;
  lastSentAt?: number;
  /** 5 essais faux : il faut un nouveau code. */
  codeLocked?: boolean;
  acceptedBy?: string;
}

/**
 * projects/{id}/milestones/{id} — « Camps de Base ».
 * Décision du 22 déc. 2026 : un camp est franchi quand la progression du
 * projet atteint son seuil. status et completedAt sont écrits par le trigger
 * onTaskWrite ; le chef modifie le nom, la description et l'ordre des camps
 * pas encore franchis (écran Camps de base).
 */
export interface Milestone {
  id: string;
  name: string;
  description?: string | null;
  threshold: number; // 25 | 50 | 75 | 100
  order?: number;
  status: MilestoneStatus;
  completedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// projects/{id}/tasks/task_{number}
export interface Task {
  /** Toujours « task_ » + number : le webhook retrouve la tâche par son numéro court. */
  id: string;
  /** Numéro court par projet, donné par le compteur projects/{id}/counters/tasks : #task-12. */
  number: number;
  title: string;
  description?: string | null;
  /** DONE n'est jamais posé par le client : seulement par le webhook GitHub. */
  status: TaskStatus;
  assignedTo: string[];
  milestoneId?: string | null;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  /** Dernier commit GitHub qui a fait avancer la tâche (écrit par le webhook). */
  lastGithubSync?: { sha: string; url: string } | null;
  /** Ce qui a rendu la tâche Terminée : fusion d'une PR par le chef, ou push solo. */
  doneBy?: {
    kind: "merge" | "push";
    branch?: string;
    prNumber?: number;
    sha?: string;
    url?: string;
    githubLogin?: string | null;
  } | null;
  doneAt?: Timestamp;
}

// projects/{id}/counters/tasks — compteur des numéros courts (#task-N)
export interface TaskCounter {
  value: number;
}

// projects/{id}/commits/{id} (écrit uniquement par les Cloud Functions)
export interface Commit {
  sha: string;
  author: string;
  authorUid?: string;
  message: string;
  /** Identifiant de la première tâche citée (« task_12 » pour #task-12). */
  linkedTaskRef?: string | null;
  /** Toutes les tâches citées dans le message, par identifiant. */
  linkedTaskRefs?: string[];
  url: string;
  branch: string;
  createdAt: Timestamp;
}

// projects/{id}/activity/{id}
export interface Activity {
  id: string;
  /**
   * Écrits par les Cloud Functions : merge, task_taken, member_joined,
   * milestone, commit, release, github_link, github_ignored.
   * Les clients ne peuvent créer que comment et task_update.
   */
  type: "merge" | "task_taken" | "member_joined" | "milestone" | "commit" | "comment" | "task_update" | string;
  message: string;
  createdAt: Timestamp;
  /** Lien GitHub (fusion, release). */
  url?: string;
  /** member_joined : la personne arrivée. */
  uid?: string;
  /** task_taken : la tâche et les personnes qui l'ont prise. */
  taskId?: string;
  taskNumber?: number | null;
  taskTitle?: string;
  assignees?: string[];
}

/**
 * projects/{id}/merges/{id} — écrit uniquement par le webhook GitHub quand une
 * fusion du chef dans la branche suivie (ou un push solo du chef) termine des
 * tâches. Lu par la fenêtre après fusion de la page Montagne.
 */
export interface MergeEvent {
  id: string;
  kind: "merge" | "push";
  prNumber?: number | null;
  url?: string | null;
  branch?: string | null;
  sha?: string | null;
  githubLogin?: string | null;
  taskIds: string[];
  tasks: { id: string; number: number; title: string; assignedTo?: string[] }[];
  progressBefore: number;
  progressAfter: number;
  tasksDone: number;
  tasksTotal: number;
  /** Camps franchis par cette fusion (seuils 25 / 50 / 75 / 100). */
  campsCrossed: { threshold: number; name: string | null }[];
  createdAt?: Timestamp;
}
