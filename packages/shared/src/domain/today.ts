import { compareDays, type DateString, type LocalNow, type TimeString } from './dates';

/**
 * Today / Overdue / Upcoming rules (doc 01 1.3). Pure functions over the few task fields they need, so
 * the app's SQL, the AI context builder and server jobs can all be checked against the same answers.
 *
 *  - Overdue:  open, deadline in the past (`due_date` before today, or today with `due_time` already passed).
 *  - Today:    open, not overdue, and `planned_date` or `due_date` is today.
 *  - Upcoming: open, not overdue, not today, and `due_date` or `planned_date` is after today.
 *
 * Deadlines are sacred (principle 6): a task planned for today whose deadline has passed is Overdue, not
 * Today. A task planned for a past day with no deadline matches none of the buckets (see the open question
 * recorded in docs/09 Phase 2 notes); it is still listed under All tasks.
 */

export interface TaskDates {
  due_date: DateString | null;
  due_time: TimeString | null;
  planned_date: DateString | null;
  completed_at: string | null;
  archived_at: string | null;
  deleted_at: string | null;
}

export type TodayBucket = 'overdue' | 'today' | 'upcoming' | 'none';

export function isOpen(t: Pick<TaskDates, 'completed_at' | 'archived_at' | 'deleted_at'>): boolean {
  return t.completed_at === null && t.archived_at === null && t.deleted_at === null;
}

export function isOverdue(t: TaskDates, now: LocalNow): boolean {
  if (!isOpen(t) || t.due_date === null) return false;
  const cmp = compareDays(t.due_date, now.date);
  if (cmp < 0) return true;
  if (cmp > 0) return false;
  return t.due_time !== null && t.due_time.slice(0, 5) < now.time;
}

export function todayBucket(t: TaskDates, now: LocalNow): TodayBucket {
  if (!isOpen(t)) return 'none';
  if (isOverdue(t, now)) return 'overdue';
  if (t.planned_date === now.date || t.due_date === now.date) return 'today';
  // Planned for a past day with no deadline: the plan slipped, so it is shown as overdue (owner decision).
  if (t.due_date === null && t.planned_date !== null && compareDays(t.planned_date, now.date) < 0) {
    return 'overdue';
  }
  const later = (d: DateString | null) => d !== null && compareDays(d, now.date) > 0;
  if (later(t.due_date) || later(t.planned_date)) return 'upcoming';
  return 'none';
}

/** The day an upcoming task is listed under: the earlier of its planned and due dates that is after today. */
export function upcomingDay(t: TaskDates, now: LocalNow): DateString | null {
  const days = [t.planned_date, t.due_date].filter(
    (d): d is DateString => d !== null && compareDays(d, now.date) > 0,
  );
  if (days.length === 0) return null;
  return days.reduce((a, b) => (compareDays(a, b) <= 0 ? a : b));
}
