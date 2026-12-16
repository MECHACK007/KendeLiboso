import { Suspense } from "react";
import { ProjectNav, ProjectNavFallback } from "@/components/projects/ProjectNav";

// Navigation d'un projet. L'identifiant est lu côté client, sous Suspense :
// la mise en page reste partagée par tous les projets (navigation instantanée).
export default function ProjectLayout({ children }: LayoutProps<"/projects/[projectId]">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense fallback={<ProjectNavFallback />}>
        <ProjectNav />
      </Suspense>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
