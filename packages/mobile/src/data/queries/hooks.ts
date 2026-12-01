import type { LocalNow, ReminderRow, TaskCommentRow } from '@cadence/shared';
import { useData } from '../DataProvider';
import { useLive } from '../useLive';
import {
  listCategories,
  getPreferences,
  listProjects,
  listSections,
  listTags,
  listWorkspaces,
  tagsOfTask,
} from './lookups';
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
  return useLive(bus, ['tags', 'task_tags'], () => listTags(db));
}

export function usePreferences() {
  const { db, bus } = useData();
  return useLive(bus, ['user_preferences'], () => getPreferences(db));
}
