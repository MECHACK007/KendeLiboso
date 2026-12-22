"use client";

import { useEffect, useState } from "react";
import type { Milestone, Project, Task } from "@/lib/types";
import { watchMilestones, watchProject } from "@/services/projects";
import { loadTeam, watchTasks, type TeamMember } from "@/services/tasks";

/**
 * Projet, camps, équipe et tâches d'un projet, en temps réel.
 * Chaque état garde l'identifiant du projet qu'il décrit : en passant d'un
 * projet à l'autre, on n'affiche jamais les tâches du précédent.
 *
 * project : undefined = chargement, null = introuvable ou accès refusé.
 */
export function useTaskContext(projectId: string, { withTasks = true } = {}) {
  const [project, setProject] = useState<{ id: string; data: Project | null } | null>(null);
  const [milestones, setMilestones] = useState<{ id: string; list: Milestone[] } | null>(null);
  const [tasks, setTasks] = useState<{ id: string; list: Task[] | null } | null>(null);
  const [team, setTeam] = useState<{ key: string; list: TeamMember[] } | null>(null);

  useEffect(() => watchProject(projectId, (data) => setProject({ id: projectId, data })), [projectId]);
  useEffect(() => watchMilestones(projectId, (list) => setMilestones({ id: projectId, list })), [projectId]);
  useEffect(() => {
    if (!withTasks) return;
    return watchTasks(projectId, (list) => setTasks({ id: projectId, list }));
  }, [projectId, withTasks]);

  const current = project?.id === projectId ? project.data : undefined;
  // L'équipe ne change qu'à l'arrivée ou au départ d'un membre.
  const teamKey = current ? `${projectId}:${current.ownerId}:${(current.members ?? []).join(",")}` : null;

  useEffect(() => {
    if (!teamKey || !current) return;
    let alive = true;
    loadTeam(current).then((list) => {
      if (alive) setTeam({ key: teamKey, list });
    });
    return () => {
      alive = false;
    };
    // current est lu au moment où teamKey change ; ses autres champs n'y jouent pas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey]);

  return {
    project: current,
    milestones: milestones?.id === projectId ? milestones.list : [],
    /** undefined = chargement, null = lecture refusée. */
    tasks: tasks?.id === projectId ? tasks.list : undefined,
    team: team && team.key === teamKey ? team.list : [],
  };
}
