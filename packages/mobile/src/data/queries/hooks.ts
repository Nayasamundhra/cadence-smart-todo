import type {
  FilterDefinition,
  LocalNow,
  ProjectRow,
  ReminderRow,
  SectionRow,
  TaskCommentRow,
} from '@cadence/shared';
import { useData } from '../DataProvider';
import { useLive } from '../useLive';
import {
  listCategories,
  listSavedViews,
  getPreferences,
  listProjects,
  listSections,
  listTags,
  listWorkspaces,
  tagsOfTask,
} from './lookups';
import { filterTasks, searchEverything } from './search';
import {
  archivedTasks,
  completedBetween,
  completedTasks,
  getTaskItem,
  inboxCount,
  inboxTasks,
  openTasks,
  projectTasks,
  subtaskItems,
  TASK_ITEM_TABLES,
  todayCandidates,
  upcomingCandidates,
} from './tasks';
import { buildUpcoming, groupToday } from './views';

/**
 * Live hooks: each runs its query synchronously on the first render (no loading state for local data) and
 * again whenever a table it reads changes. They are the only way screens read synced data.
 */

export function useInbox() {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => inboxTasks(db));
}

export function useInboxCount() {
  const { db, bus } = useData();
  return useLive(bus, ['tasks'], () => inboxCount(db));
}

export function useOpenTasks(workspaceId: string | null) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => openTasks(db, { workspaceId }), [workspaceId]);
}

export function useProjectTasks(projectId: string, includeCompleted = false) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => projectTasks(db, projectId, { includeCompleted }), [
    projectId,
    includeCompleted,
  ]);
}

export function useTodayGroups(now: LocalNow) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => groupToday(todayCandidates(db, now.date), now), [
    now.date,
    now.time,
  ]);
}

/** Tasks completed in `[fromIso, toIso)`, for "Done today". */
export function useDoneToday(fromIso: string, toIso: string) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => completedBetween(db, fromIso, toIso), [
    fromIso,
    toIso,
  ]);
}

export function useUpcoming(now: LocalNow) {
  const { db, bus } = useData();
  return useLive(
    bus,
    TASK_ITEM_TABLES,
    () => buildUpcoming(upcomingCandidates(db, now.date), now),
    [now.date, now.time],
  );
}

/** The first `limit` completed (or archived) tasks; raise `limit` to load the next page. */
export function useCompleted(limit: number, archived = false) {
  const { db, bus } = useData();
  return useLive(
    bus,
    TASK_ITEM_TABLES,
    () => (archived ? archivedTasks : completedTasks)(db, { limit, offset: 0 }),
    [limit, archived],
  );
}

export function useTask(id: string) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => getTaskItem(db, id), [id]);
}

export function useSubtasks(parentId: string) {
  const { db, bus } = useData();
  return useLive(bus, TASK_ITEM_TABLES, () => subtaskItems(db, parentId), [parentId]);
}

export function useTaskTags(taskId: string) {
  const { db, bus } = useData();
  return useLive(bus, ['task_tags', 'tags'], () => tagsOfTask(db, taskId), [taskId]);
}

export function useReminders(taskId: string): ReminderRow[] {
  const { repos, bus } = useData();
  return useLive(bus, ['reminders'], () => repos.reminders.list(taskId), [taskId]);
}

export function useComments(taskId: string): TaskCommentRow[] {
  const { repos, bus } = useData();
  return useLive(bus, ['task_comments'], () => repos.comments.list(taskId), [taskId]);
}

export function useWorkspaces() {
  const { db, bus } = useData();
  return useLive(bus, ['workspaces'], () => listWorkspaces(db));
}

export function useProjects() {
  const { db, bus } = useData();
  return useLive(bus, ['projects', 'workspaces', 'tasks'], () => listProjects(db));
}

export function useSections(projectId: string | null) {
  const { db, bus } = useData();
  return useLive(bus, ['sections'], () => (projectId ? listSections(db, projectId) : []), [
    projectId,
  ]);
}

export function useCategories() {
  const { db, bus } = useData();
  return useLive(bus, ['categories', 'tasks'], () => listCategories(db));
}

export function useTags() {
  const { db, bus } = useData();
  return useLive(bus, ['tags', 'task_tags', 'tasks'], () => listTags(db));
}

export function usePreferences() {
  const { db, bus } = useData();
  return useLive(bus, ['user_preferences'], () => getPreferences(db));
}

/** One project row (name, colour, view, target date), or undefined once it is deleted. */
export function useProject(id: string): ProjectRow | undefined {
  const { repos, bus } = useData();
  return useLive(bus, ['projects'], () => repos.projects.get(id), [id]);
}

export function useSection(id: string | null): SectionRow | undefined {
  const { repos, bus } = useData();
  return useLive(bus, ['sections'], () => (id ? repos.sections.get(id) : undefined), [id]);
}

/** Every task of a project for the list and the board, completed ones included (a done section holds them). */
export function useProjectBoardTasks(projectId: string) {
  const { db, bus } = useData();
  return useLive(
    bus,
    TASK_ITEM_TABLES,
    () => projectTasks(db, projectId, { includeCompleted: true }),
    [projectId],
  );
}

export function useSavedViews() {
  const { db, bus } = useData();
  return useLive(bus, ['saved_filters'], () => listSavedViews(db));
}

/** Tasks matching a filter definition. Re-runs when the definition or the clock minute changes. */
export function useFilteredTasks(def: FilterDefinition, now: LocalNow, limit?: number) {
  const { db, bus } = useData();
  return useLive(
    bus,
    [...TASK_ITEM_TABLES, 'reminders'],
    () => filterTasks(db, def, now, { limit }),
    [JSON.stringify(def), now.date, now.time, limit],
  );
}

/** Tasks, projects and tags matching the search text and filter. */
export function useSearchResults(def: FilterDefinition, now: LocalNow) {
  const { db, bus } = useData();
  return useLive(
    bus,
    [...TASK_ITEM_TABLES, 'reminders', 'categories', 'workspaces'],
    () => searchEverything(db, def, now),
    [JSON.stringify(def), now.date, now.time],
  );
}
