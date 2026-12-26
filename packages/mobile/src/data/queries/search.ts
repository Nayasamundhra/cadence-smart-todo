import { sql, type SQL } from 'drizzle-orm';
import {
  INBOX_PROJECT,
  resolveDateRange,
  type FilterDefinition,
  type LocalNow,
} from '@cadence/shared';
import type { AppDb } from '../db/types';
import type { ProjectItem, TagItem } from './lookups';
import { queryTasks, type TaskItem } from './tasks';

/**
 * Search and filters (doc 03 screen 24, doc 05 5.4, doc 04 4.11).
 *
 * Full-text decision: the blueprint prefers an FTS5 table "if available". It is not used. A plain `LIKE`
 * over title, notes and comments answers in a few milliseconds on the 5,000-task seed (measured in
 * `search.test.ts`), needs no trigger on every synced write, and cannot be unavailable on a device,
 * which FTS5 in `expo-sqlite` could be and could not be checked here. The cost is no stemming and
 * ASCII-only case folding (SQLite's `LIKE` ignores case for A-Z only).
 */

/** Words of a search text: split on whitespace, at most 8 (more only slow the query down). */
export function searchWords(text: string | undefined): string[] {
  return (text ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 8);
}

/** A `LIKE` pattern matching `word` anywhere, with the wildcard characters in it escaped (`ESCAPE '\'`). */
export function likePattern(word: string): string {
  return `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const and = (parts: SQL[]): SQL => (parts.length === 0 ? sql`1 = 1` : sql.join(parts, sql` and `));

function textMatch(words: readonly string[]): SQL[] {
  return words.map((w) => {
    const pat = likePattern(w);
    return sql`(t.title like ${pat} escape '\\' or t.notes like ${pat} escape '\\'
      or exists (select 1 from task_comments c where c.task_id = t.id and c.body like ${pat} escape '\\'))`;
  });
}

/** The `where` conditions of a filter, as SQL over `tasks t left join projects p`. */
export function filterConditions(def: FilterDefinition, now: LocalNow): SQL[] {
  const w = def.where;
  const parts: SQL[] = [sql`t.parent_task_id is null`];

  if (w.status === 'open') parts.push(sql`t.completed_at is null`);
  else if (w.status === 'completed') parts.push(sql`t.completed_at is not null`);
  if (!w.includeArchived) parts.push(sql`t.archived_at is null`);

  if (w.date) {
    const col = w.date.field === 'planned' ? sql`t.planned_date` : sql`t.due_date`;
    if (w.date.preset === 'overdue') {
      // The Today rules (doc 01 1.3): a deadline in the past, a deadline today whose time has passed, or a
      // plan for a past day with no deadline. Only open tasks can be overdue.
      parts.push(sql`t.completed_at is null and (
        t.due_date < ${now.date}
        or (t.due_date = ${now.date} and t.due_time is not null and t.due_time < ${now.time})
        or (t.due_date is null and t.planned_date < ${now.date}))`);
    } else if (w.date.preset === 'nodate') {
      parts.push(sql`${col} is null`);
    } else {
      const range = resolveDateRange(w.date, now.date);
      if (range?.from) parts.push(sql`${col} >= ${range.from}`);
      if (range?.to) parts.push(sql`${col} <= ${range.to}`);
      if (range) parts.push(sql`${col} is not null`);
    }
  }

  if (w.priorities?.length) parts.push(sql`t.priority in (${sql.join(w.priorities, sql`, `)})`);
  if (w.workspaceId) parts.push(sql`p.workspace_id = ${w.workspaceId}`);

  if (w.projectIds?.length) {
    const ids = w.projectIds.filter((id) => id !== INBOX_PROJECT);
    const inbox = w.projectIds.includes(INBOX_PROJECT);
    const options: SQL[] = [];
    if (ids.length) options.push(sql`t.project_id in (${sql.join(ids, sql`, `)})`);
    if (inbox) options.push(sql`t.project_id is null`);
    parts.push(sql`(${sql.join(options, sql` or `)})`);
  }
  if (w.categoryIds?.length)
    parts.push(sql`t.category_id in (${sql.join(w.categoryIds, sql`, `)})`);

  if (w.tagIds?.length) {
    const ids = sql.join(w.tagIds, sql`, `);
    if (w.tagMode === 'all') {
      parts.push(sql`(select count(distinct tt.tag_id) from task_tags tt
        where tt.task_id = t.id and tt.tag_id in (${ids})) = ${new Set(w.tagIds).size}`);
    } else {
      parts.push(
        sql`exists (select 1 from task_tags tt where tt.task_id = t.id and tt.tag_id in (${ids}))`,
      );
    }
  }

  const exists = (flag: boolean | undefined, subquery: SQL) => {
    if (flag === undefined) return;
    parts.push(flag ? sql`exists (${subquery})` : sql`not exists (${subquery})`);
  };
  exists(
    w.hasReminder,
    sql`select 1 from reminders rm where rm.task_id = t.id and rm.deleted_at is null`,
  );
  exists(
    w.hasAttachment,
    sql`select 1 from attachments a where a.task_id = t.id and a.deleted_at is null`,
  );
  if (w.recurring !== undefined)
    parts.push(w.recurring ? sql`t.rrule is not null` : sql`t.rrule is null`);

  parts.push(...textMatch(searchWords(w.text)));
  return parts;
}

function order(def: FilterDefinition): SQL {
  const words = searchWords(def.where.text);
  // With words to find, a title match ranks above a match in notes or comments (under the manual order only).
  const relevance =
    words.length > 0 && def.sort === 'manual'
      ? sql`case when ${and(words.map((w) => sql`t.title like ${likePattern(w)} escape '\\'`))} then 0 else 1 end, `
      : sql``;
  switch (def.sort) {
    case 'due':
      return sql`${relevance}(t.due_date is null), t.due_date, coalesce(t.due_time, '99:99'), t.position, t.id`;
    case 'priority':
      return sql`${relevance}t.priority desc, t.position, t.id`;
    case 'created':
      return sql`${relevance}t.created_at desc, t.id`;
    case 'title':
      return sql`${relevance}lower(t.title), t.id`;
    case 'completed':
      return sql`${relevance}t.completed_at desc, t.id`;
    default:
      return sql`${relevance}t.position, t.id`;
  }
}

/** Tasks matching a filter definition (a saved view, a smart list, the Search screen). */
export function filterTasks(
  db: AppDb,
  def: FilterDefinition,
  now: LocalNow,
  opts: { limit?: number } = {},
): TaskItem[] {
  return queryTasks(
    db,
    and(filterConditions(def, now)),
    order(def),
    opts.limit ? { limit: opts.limit, offset: 0 } : undefined,
  );
}

/** The Search screen shows at most this many tasks (and says so); a saved view shows them all. */
export const SEARCH_TASK_LIMIT = 100;

export interface SearchResults {
  tasks: TaskItem[];
  projects: ProjectItem[];
  tags: TagItem[];
}

/** Everything a search text finds: tasks (with the active filter), projects and tags by name. */
export function searchEverything(
  db: AppDb,
  def: FilterDefinition,
  now: LocalNow,
  limits: { tasks: number; others: number } = { tasks: SEARCH_TASK_LIMIT, others: 20 },
): SearchResults {
  const words = searchWords(def.where.text);
  const tasks = filterTasks(db, def, now, { limit: limits.tasks });
  if (words.length === 0) return { tasks, projects: [], tags: [] };

  const nameMatch = (col: SQL) =>
    and(words.map((w) => sql`${col} like ${likePattern(w)} escape '\\'`));
  const projects = db.all(sql`
    select p.id, p.name, p.color, p.icon, p.workspace_id, w.name as workspace_name, p.default_view,
           p.archived_at,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null
              and t.archived_at is null and t.completed_at is null and t.parent_task_id is null) as open_count,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null
              and t.archived_at is null and t.completed_at is not null and t.parent_task_id is null) as done_count,
           null as next_due
      from projects p join workspaces w on w.id = p.workspace_id
     where ${nameMatch(sql`p.name`)} ${def.where.includeArchived ? sql`` : sql`and p.archived_at is null`}
       ${def.where.workspaceId ? sql`and p.workspace_id = ${def.where.workspaceId}` : sql``}
     order by lower(p.name) limit ${limits.others}`) as ProjectItem[];
  const tags = db.all(sql`
    select g.id, g.name, g.color,
           (select count(*) from task_tags tt where tt.tag_id = g.id) as usage
      from tags g where ${nameMatch(sql`g.name`)} order by lower(g.name) limit ${limits.others}`) as TagItem[];
  return { tasks, projects, tags };
}
