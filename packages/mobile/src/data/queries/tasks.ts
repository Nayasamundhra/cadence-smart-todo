import { sql, type SQL } from 'drizzle-orm';
import type { DateString } from '@cadence/shared';
import type { AppDb } from '../db/types';

/**
 * Read queries for task lists (doc 04 4.10): one SQL statement per list, with the subtask counts, first tag,
 * project and comment/attachment counts computed as subqueries, so a row needs no further queries.
 * Pure functions of the database; the live hooks in `hooks.ts` re-run them when tables change.
 */

export interface TaskItem {
  id: string;
  title: string;
  notes: string | null;
  priority: 0 | 1 | 2 | 3 | 4;
  completed_at: string | null;
  archived_at: string | null;
  due_date: DateString | null;
  due_time: string | null;
  planned_date: DateString | null;
  duration_min: number | null;
  rrule: string | null;
  recurrence_mode: 'schedule' | 'completion' | null;
  project_id: string | null;
  section_id: string | null;
  parent_task_id: string | null;
  category_id: string | null;
  position: string;
  created_at: string;
  sub_total: number;
  sub_done: number;
  first_tag: string | null;
  project_name: string | null;
  project_color: string | null;
  comment_count: number;
  attachment_count: number;
}

/** The tables a task list reads: re-run the query when any of them changes. */
export const TASK_ITEM_TABLES = [
  'tasks',
  'projects',
  'task_tags',
  'tags',
  'task_comments',
  'attachments',
] as const;

const SELECT = sql`
  select t.id, t.title, t.notes, t.priority, t.completed_at, t.archived_at, t.due_date, t.due_time,
         t.planned_date, t.duration_min, t.rrule, t.recurrence_mode, t.project_id, t.section_id,
         t.parent_task_id, t.category_id, t.position, t.created_at,
         (select count(*) from tasks s where s.parent_task_id = t.id and s.deleted_at is null) as sub_total,
         (select count(*) from tasks s where s.parent_task_id = t.id and s.deleted_at is null
                                          and s.completed_at is not null) as sub_done,
         (select g.name from task_tags tt join tags g on g.id = tt.tag_id
           where tt.task_id = t.id order by g.name limit 1) as first_tag,
         p.name as project_name, p.color as project_color,
         (select count(*) from task_comments c where c.task_id = t.id) as comment_count,
         (select count(*) from attachments a where a.task_id = t.id and a.deleted_at is null) as attachment_count
    from tasks t left join projects p on p.id = t.project_id`;

export function queryTasks(
  db: AppDb,
  where: SQL,
  order: SQL,
  page?: { limit: number; offset: number },
): TaskItem[] {
  const paging = page ? sql` limit ${page.limit} offset ${page.offset}` : sql``;
  return db.all(
    sql`${SELECT} where t.deleted_at is null and ${where} order by ${order}${paging}`,
  ) as TaskItem[];
}

/** A top-level open task: not completed, archived, deleted or a subtask. */
const OPEN_TOP = sql`t.parent_task_id is null and t.completed_at is null and t.archived_at is null`;
const BY_POSITION = sql`t.position, t.id`;

export function getTaskItem(db: AppDb, id: string): TaskItem | undefined {
  const rows = db.all(sql`${SELECT} where t.id = ${id} and t.deleted_at is null`) as TaskItem[];
  return rows[0];
}

/** Open tasks with no project (screen 10). */
export function inboxTasks(db: AppDb): TaskItem[] {
  return queryTasks(db, sql`${OPEN_TOP} and t.project_id is null`, BY_POSITION);
}

/** Every open task (screen 11), optionally limited to the projects of one workspace. */
export function openTasks(db: AppDb, opts: { workspaceId?: string | null } = {}): TaskItem[] {
  const ws = opts.workspaceId ? sql` and p.workspace_id = ${opts.workspaceId}` : sql``;
  return queryTasks(db, sql`${OPEN_TOP}${ws}`, BY_POSITION);
}

/** Open top-level tasks of a project, in manual order (screen 19). */
export function projectTasks(
  db: AppDb,
  projectId: string,
  opts: { includeCompleted?: boolean } = {},
) {
  const open = opts.includeCompleted
    ? sql`t.parent_task_id is null and t.archived_at is null`
    : OPEN_TOP;
  return queryTasks(db, sql`${open} and t.project_id = ${projectId}`, BY_POSITION);
}

/**
 * Candidates for the Today screen: open tasks planned or due on or before `today`. The caller buckets them
 * with `todayBucket` (a task planned for a past day with no deadline is overdue; one planned today is Today).
 */
export function todayCandidates(db: AppDb, today: DateString): TaskItem[] {
  return queryTasks(
    db,
    sql`${OPEN_TOP} and (t.due_date <= ${today} or t.planned_date <= ${today})`,
    BY_POSITION,
  );
}

/** Candidates for Upcoming: dated after today, plus every recurring task (its future occurrences are expanded by the caller). */
export function upcomingCandidates(db: AppDb, today: DateString): TaskItem[] {
  return queryTasks(
    db,
    sql`${OPEN_TOP} and (t.due_date > ${today} or t.planned_date > ${today} or t.rrule is not null)`,
    sql`coalesce(t.planned_date, t.due_date), t.position`,
  );
}

/** Completed tasks, newest first, one page at a time (screen 13). */
export function completedTasks(db: AppDb, page: { limit: number; offset: number }): TaskItem[] {
  return queryTasks(
    db,
    sql`t.parent_task_id is null and t.completed_at is not null and t.archived_at is null`,
    sql`t.completed_at desc, t.id`,
    page,
  );
}

/** Archived tasks, most recently archived first (screen 13, Archived segment). */
export function archivedTasks(db: AppDb, page: { limit: number; offset: number }): TaskItem[] {
  return queryTasks(
    db,
    sql`t.parent_task_id is null and t.archived_at is not null`,
    sql`t.archived_at desc, t.id`,
    page,
  );
}

/** Tasks completed in `[fromIso, toIso)`, for "Done today". */
export function completedBetween(db: AppDb, fromIso: string, toIso: string): TaskItem[] {
  return queryTasks(
    db,
    sql`t.parent_task_id is null and t.completed_at >= ${fromIso} and t.completed_at < ${toIso} and t.archived_at is null`,
    sql`t.completed_at desc, t.id`,
  );
}

/** A task's subtasks in manual order, open and done (screens 15 and 17). */
export function subtaskItems(db: AppDb, parentId: string): TaskItem[] {
  return queryTasks(db, sql`t.parent_task_id = ${parentId}`, BY_POSITION);
}

export function inboxCount(db: AppDb): number {
  const row = db.get(
    sql`select count(*) as n from tasks t where t.deleted_at is null and t.parent_task_id is null
        and t.completed_at is null and t.archived_at is null and t.project_id is null`,
  ) as { n: number } | undefined;
  return row?.n ?? 0;
}

/** Completed tasks finished before `beforeIso`, for "Archive completed older than 30 days". */
export function completedBefore(db: AppDb, beforeIso: string): TaskItem[] {
  return queryTasks(
    db,
    sql`t.parent_task_id is null and t.completed_at is not null and t.completed_at < ${beforeIso} and t.archived_at is null`,
    sql`t.completed_at desc, t.id`,
  );
}
