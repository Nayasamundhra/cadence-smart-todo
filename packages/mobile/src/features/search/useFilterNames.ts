import { useMemo } from 'react';
import { useCategories, useProjects, useTags, useWorkspaces } from '@/data/queries/hooks';
import type { FilterNames } from './filterChips';

/** Id to name maps for the filter chips. */
export function useFilterNames(): FilterNames {
  const projects = useProjects();
  const categories = useCategories();
  const tags = useTags();
  const workspaces = useWorkspaces();
  return useMemo(
    () => ({
      projects: new Map(projects.map((p) => [p.id, p.name])),
      categories: new Map(categories.map((c) => [c.id, c.name])),
      tags: new Map(tags.map((t) => [t.id, t.name])),
      workspaces: new Map(workspaces.map((w) => [w.id, w.name])),
    }),
    [projects, categories, tags, workspaces],
  );
}
