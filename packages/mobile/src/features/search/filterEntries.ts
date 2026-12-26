import type { FilterDefinition, LocalNow } from '@cadence/shared';
import { entriesFromGroups, type ListEntry } from '@/components/domain/TaskList';
import type { TaskItem } from '@/data/queries/tasks';
import { groupTasks } from '@/data/queries/views';

/**
 * The tasks a filter found as list entries, under headers when the filter groups them (O-08: a saved view is filter +
 * sort + group). `title` heads the ungrouped list; without it there is no header.
 */
export function filterEntries(
  tasks: readonly TaskItem[],
  groupBy: FilterDefinition['groupBy'],
  now: LocalNow,
  categoryNames: ReadonlyMap<string, string>,
  title?: string,
): ListEntry[] {
  if (groupBy === 'none') {
    return entriesFromGroups([{ key: 'all', title: title ?? '', tasks }], {
      showHeaders: title !== undefined,
    });
  }
  return entriesFromGroups(groupTasks(tasks, groupBy, now, categoryNames));
}
