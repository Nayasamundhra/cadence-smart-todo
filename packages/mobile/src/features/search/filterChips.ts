import type { FilterDefinition, FilterWhere } from '@cadence/shared';
import { INBOX_PROJECT } from '@cadence/shared';

/** Names the chips need, looked up by id (a deleted project or tag reads as a plain word, never a crash). */
export interface FilterNames {
  projects: ReadonlyMap<string, string>;
  categories: ReadonlyMap<string, string>;
  tags: ReadonlyMap<string, string>;
  workspaces: ReadonlyMap<string, string>;
}

export interface FilterChip {
  id: string;
  label: string;
  /** The definition with this one condition removed. */
  remove: (def: FilterDefinition) => FilterDefinition;
}

const DATE_LABEL: Record<string, string> = {
  overdue: 'Overdue',
  today: 'Today',
  next7: 'Next 7 days',
  next30: 'Next 30 days',
  nodate: 'No date',
  custom: 'Dates',
};
export const PRIORITY_LABEL = ['No priority', 'Low', 'Medium', 'High', 'Urgent'];

const without = (def: FilterDefinition, patch: Partial<FilterWhere>): FilterDefinition => ({
  ...def,
  where: { ...def.where, ...patch },
});

/** One removable chip for each condition set in a filter (screen 24 "active filters as chips"). The text is the search box. */
export function filterChips(def: FilterDefinition, names: FilterNames): FilterChip[] {
  const w = def.where;
  const chips: FilterChip[] = [];
  const add = (id: string, label: string, patch: Partial<FilterWhere>) =>
    chips.push({ id, label, remove: (d) => without(d, patch) });

  if (w.status !== 'open')
    add('status', w.status === 'completed' ? 'Completed' : 'Open and completed', {
      status: 'open',
    });
  if (w.date)
    add(
      'date',
      `${w.date.field === 'planned' ? 'Planned: ' : ''}${DATE_LABEL[w.date.preset] ?? 'Dates'}${
        w.date.preset === 'custom' ? ` ${w.date.from ?? '…'} to ${w.date.to ?? '…'}` : ''
      }`,
      { date: undefined },
    );
  if (w.priorities?.length)
    add('priorities', w.priorities.map((p) => PRIORITY_LABEL[p]).join(', '), {
      priorities: undefined,
    });
  if (w.workspaceId)
    add('workspace', names.workspaces.get(w.workspaceId) ?? 'Workspace', {
      workspaceId: undefined,
    });
  for (const id of w.projectIds ?? [])
    chips.push({
      id: `project:${id}`,
      label: id === INBOX_PROJECT ? 'Inbox' : (names.projects.get(id) ?? 'Project'),
      remove: (d) => {
        const rest = (d.where.projectIds ?? []).filter((p) => p !== id);
        return without(d, { projectIds: rest.length ? rest : undefined });
      },
    });
  for (const id of w.categoryIds ?? [])
    chips.push({
      id: `category:${id}`,
      label: names.categories.get(id) ?? 'Category',
      remove: (d) => {
        const rest = (d.where.categoryIds ?? []).filter((c) => c !== id);
        return without(d, { categoryIds: rest.length ? rest : undefined });
      },
    });
  for (const id of w.tagIds ?? [])
    chips.push({
      id: `tag:${id}`,
      label: `#${names.tags.get(id) ?? 'tag'}`,
      remove: (d) => {
        const rest = (d.where.tagIds ?? []).filter((t) => t !== id);
        return without(d, { tagIds: rest.length ? rest : undefined });
      },
    });
  if (w.hasReminder !== undefined)
    add('reminder', w.hasReminder ? 'Has reminder' : 'No reminder', { hasReminder: undefined });
  if (w.recurring !== undefined)
    add('recurring', w.recurring ? 'Repeats' : 'Does not repeat', { recurring: undefined });
  if (w.hasAttachment !== undefined)
    add('attachment', w.hasAttachment ? 'Has attachment' : 'No attachment', {
      hasAttachment: undefined,
    });
  if (w.includeArchived) add('archived', 'Including archived', { includeArchived: false });
  return chips;
}
