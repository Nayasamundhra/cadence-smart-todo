import {
  addDays,
  compareDays,
  diffDays,
  expandOccurrences,
  formatDayShort,
  todayBucket,
  upcomingDay,
  type DateString,
  type LocalNow,
} from '@cadence/shared';
import type { SectionItem } from './lookups';
import type { TaskItem } from './tasks';

/** Screen-level shaping of query results: pure functions, no database. */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]; // prettier-ignore

const taskDates = (t: TaskItem) => ({
  due_date: t.due_date,
  due_time: t.due_time,
  planned_date: t.planned_date,
  completed_at: t.completed_at,
  archived_at: t.archived_at,
  deleted_at: null,
});

// ---- Today (screen 9) ------------------------------------------------------------------------------

export interface TodayGroups {
  overdue: TaskItem[];
  today: TaskItem[];
}

/**
 * Split Today candidates into Overdue and Today (doc 01 1.3). Overdue is oldest deadline first; Today keeps
 * the manual order.
 */
export function groupToday(items: readonly TaskItem[], now: LocalNow): TodayGroups {
  const overdue: TaskItem[] = [];
  const today: TaskItem[] = [];
  for (const t of items) {
    const bucket = todayBucket(taskDates(t), now);
    if (bucket === 'overdue') overdue.push(t);
    else if (bucket === 'today') today.push(t);
  }
  const key = (t: TaskItem) => t.due_date ?? t.planned_date ?? '';
  overdue.sort((a, b) => compareDays(key(a), key(b)) || (a.position < b.position ? -1 : 1));
  return { overdue, today };
}

// ---- Upcoming (screen 12) --------------------------------------------------------------------------

export interface UpcomingEntry {
  task: TaskItem;
  /** The day it is listed under. */
  date: DateString;
  /** True for a later occurrence of a recurring task: no row exists for it (C-06). */
  virtual: boolean;
}

export interface UpcomingSection {
  /** A day (`YYYY-MM-DD`) for the next 30 days, then a month (`YYYY-MM`). */
  key: string;
  title: string;
  /** The day a "+" quick add targets (for a month: its first day). */
  date: DateString;
  entries: UpcomingEntry[];
}

const UPCOMING_DAYS = 30;
const UPCOMING_HORIZON_DAYS = 180;

export function buildUpcoming(items: readonly TaskItem[], now: LocalNow): UpcomingSection[] {
  const entries: UpcomingEntry[] = [];
  const horizon = addDays(now.date, UPCOMING_HORIZON_DAYS);

  for (const t of items) {
    const bucket = todayBucket(taskDates(t), now);
    if (bucket === 'upcoming') {
      const date = upcomingDay(taskDates(t), now);
      if (date) entries.push({ task: t, date, virtual: false });
    }
    if (t.rrule && t.due_date) {
      // Later occurrences, beyond the one the task is currently due on.
      const days = expandOccurrences(t.rrule, t.due_date, addDays(now.date, 1), horizon, 60);
      for (const d of days) {
        if (d !== t.due_date && compareDays(d, now.date) > 0)
          entries.push({ task: t, date: d, virtual: true });
      }
    }
  }
  entries.sort(
    (a, b) =>
      compareDays(a.date, b.date) ||
      (a.task.due_time ?? '99:99').localeCompare(b.task.due_time ?? '99:99') ||
      (a.task.position < b.task.position ? -1 : 1),
  );

  const sections: UpcomingSection[] = [];
  const bySection = new Map<string, UpcomingSection>();
  for (const e of entries) {
    const withinDays = diffDays(now.date, e.date) <= UPCOMING_DAYS;
    const key = withinDays ? e.date : e.date.slice(0, 7);
    let section = bySection.get(key);
    if (!section) {
      section = {
        key,
        date: withinDays ? e.date : `${key}-01`,
        title: withinDays ? upcomingDayTitle(e.date, now) : monthTitle(key),
        entries: [],
      };
      bySection.set(key, section);
      sections.push(section);
    }
    section.entries.push(e);
  }
  return sections;
}

function upcomingDayTitle(day: DateString, now: LocalNow): string {
  const diff = diffDays(now.date, day);
  if (diff === 1) return `Tomorrow · ${formatDayShort(day, now)}`;
  return formatDayShort(day, now);
}

function monthTitle(key: string): string {
  return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
}

// ---- All tasks (screen 11) -------------------------------------------------------------------------

export type GroupBy = 'project' | 'due' | 'priority' | 'category';
export type SortBy = 'manual' | 'due' | 'priority' | 'created' | 'title';

export interface TaskGroup {
  key: string;
  title: string;
  tasks: TaskItem[];
}

const PRIORITY_TITLE = ['No priority', 'Low', 'Medium', 'High', 'Urgent'];

export function sortTasks(items: readonly TaskItem[], by: SortBy): TaskItem[] {
  const manual = (a: TaskItem, b: TaskItem) =>
    a.position === b.position ? (a.id < b.id ? -1 : 1) : a.position < b.position ? -1 : 1;
  const cmp: Record<SortBy, (a: TaskItem, b: TaskItem) => number> = {
    manual,
    // Tasks without a deadline last.
    due: (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || manual(a, b),
    priority: (a, b) => b.priority - a.priority || manual(a, b),
    created: (a, b) => b.created_at.localeCompare(a.created_at) || manual(a, b),
    title: (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }) || manual(a, b),
  };
  return [...items].sort(cmp[by]);
}

export function groupTasks(
  items: readonly TaskItem[],
  by: GroupBy,
  now: LocalNow,
  categoryNames: ReadonlyMap<string, string> = new Map(),
): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  const order: string[] = [];
  const add = (key: string, title: string, t: TaskItem) => {
    let g = groups.get(key);
    if (!g) {
      g = { key, title, tasks: [] };
      groups.set(key, g);
      order.push(key);
    }
    g.tasks.push(t);
  };

  for (const t of items) {
    if (by === 'project') add(t.project_id ?? 'inbox', t.project_name ?? 'Inbox', t);
    else if (by === 'priority') add(String(t.priority), PRIORITY_TITLE[t.priority]!, t);
    else if (by === 'category') {
      add(
        t.category_id ?? 'none',
        (t.category_id && categoryNames.get(t.category_id)) || 'No category',
        t,
      );
    } else {
      const d = t.due_date;
      if (d === null) add('none', 'No date', t);
      else if (compareDays(d, now.date) < 0 && t.completed_at === null)
        add('overdue', 'Overdue', t);
      else if (d === now.date) add('today', 'Today', t);
      else if (diffDays(now.date, d) === 1) add('tomorrow', 'Tomorrow', t);
      else add(d, formatDayShort(d, now), t);
    }
  }

  const rank = (g: TaskGroup): string => {
    if (by === 'priority') return String(9 - Number(g.key)); // urgent first
    if (by === 'due') {
      if (g.key === 'overdue') return '0';
      if (g.key === 'today') return '1';
      if (g.key === 'tomorrow') return '2';
      if (g.key === 'none') return '9';
      return `3${g.key}`;
    }
    if (g.key === 'inbox' || g.key === 'none') return ''; // Inbox / uncategorised first
    return g.title.toLowerCase();
  };
  return order.map((k) => groups.get(k)!).sort((a, b) => rank(a).localeCompare(rank(b)));
}

// ---- Project list and board (screens 19 and 22) -----------------------------------------------------------

export interface ProjectColumn {
  /** The section id, or null for "No section". */
  id: string | null;
  name: string;
  isDone: boolean;
  tasks: TaskItem[];
}

/**
 * Split a project's tasks into one column per section, in section order. "No section" comes first and is
 * included only when it holds a task (or the project has no sections at all, so the tasks have somewhere to be).
 * Tasks keep the order they were given (manual order unless sorted by the caller).
 */
export function buildProjectColumns(
  sections: readonly SectionItem[],
  tasks: readonly TaskItem[],
): ProjectColumn[] {
  const bySection = new Map<string | null, TaskItem[]>();
  const known = new Set(sections.map((s) => s.id));
  for (const t of tasks) {
    // A task whose section was deleted on another device (not yet pulled) is shown under "No section".
    const key = t.section_id !== null && known.has(t.section_id) ? t.section_id : null;
    const list = bySection.get(key);
    if (list) list.push(t);
    else bySection.set(key, [t]);
  }
  const columns: ProjectColumn[] = [];
  const unsectioned = bySection.get(null) ?? [];
  if (unsectioned.length > 0 || sections.length === 0) {
    columns.push({ id: null, name: 'No section', isDone: false, tasks: unsectioned });
  }
  for (const s of sections) {
    columns.push({
      id: s.id,
      name: s.name,
      isDone: s.is_done_section === 1,
      tasks: bySection.get(s.id) ?? [],
    });
  }
  return columns;
}

/**
 * Where a card dropped at `index` of a column lands: the neighbours it will sit between, ignoring the dragged
 * task itself (it may already be in that column). The board and the list view both turn a drop into this.
 */
export function dropNeighbours(
  column: readonly { id: string }[],
  index: number,
  draggedId: string,
): { afterId: string | null; beforeId: string | null } {
  const others = column.filter((t) => t.id !== draggedId);
  const at = Math.max(0, Math.min(index, others.length));
  return { afterId: others[at - 1]?.id ?? null, beforeId: others[at]?.id ?? null };
}
