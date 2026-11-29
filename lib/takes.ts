// Kept takes in part mode: one kept take per part, chosen by the creator (N4).
import type { Project, Take } from "./types";

/** The main (non-pickup) takes of a part, oldest first. */
export function partTakes(project: Project, partId: string): Take[] {
  return project.takes.filter((t) => t.partId === partId && !t.parentTakeId).sort((a, b) => a.idx - b.idx);
}

/** The take the creator kept for a part, or undefined when none is kept. */
export function keptTake(project: Project, partId: string): Take | undefined {
  return partTakes(project, partId).find((t) => t.keep);
}

/**
 * Keep `takeId` for its part: it becomes the only kept take of that part. Takes of other parts, whole-video
 * takes and pickups are left as they are. Unknown ids and takes with no part return the project unchanged.
 */
export function keepTake(project: Project, takeId: string): Project {
  const t = project.takes.find((x) => x.id === takeId);
  if (!t || !t.partId || t.parentTakeId) return project;
  return {
    ...project,
    takes: project.takes.map((x) => (x.partId === t.partId && !x.parentTakeId ? { ...x, keep: x.id === takeId } : x)),
  };
}
