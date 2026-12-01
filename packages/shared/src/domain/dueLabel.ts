import { diffDays, normalizeTime, toUtcDate, type DateString, type LocalNow } from './dates';
import { isOverdue, type TaskDates } from './today';

/**
 * Due labels for the task row metadata line (doc 02 2.6 TaskRow): "Today 17:00", "Tomorrow", "Fri 12 Jun".
 * English only (the blueprint ships English at launch); names are tables, not `Intl`, so output is
 * identical in the app, in Deno and in tests.
 */

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // index = JS getUTCDay()
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]; // prettier-ignore

export interface DueLabel {
  text: string;
  overdue: boolean;
}

function parts(day: DateString) {
  const d = toUtcDate(day);
  return {
    weekday: d.getUTCDay(),
    date: d.getUTCDate(),
    month: d.getUTCMonth(),
    year: d.getUTCFullYear(),
  };
}

/** "Fri 12 Jun" (adds the year when it is not the current one). */
export function formatDayShort(day: DateString, now: LocalNow): string {
  const p = parts(day);
  const base = `${DAY_SHORT[p.weekday]} ${p.date} ${MONTH_SHORT[p.month]}`;
  return p.year === parts(now.date).year ? base : `${base} ${p.year}`;
}

/** "Monday, 16 November": the Today header (display serif). */
export function formatDayHeader(day: DateString): string {
  const p = parts(day);
  return `${DAY_LONG[p.weekday]}, ${p.date} ${MONTH_LONG[p.month]}`;
}

/** The label for a due date, or null when the task has none. */
export function dueLabel(t: TaskDates, now: LocalNow): DueLabel | null {
  if (t.due_date === null) return null;
  const diff = diffDays(now.date, t.due_date);
  const dayText =
    diff === 0
      ? 'Today'
      : diff === 1
        ? 'Tomorrow'
        : diff === -1
          ? 'Yesterday'
          : formatDayShort(t.due_date, now);
  const time = t.due_time && normalizeTime(t.due_time) ? formatTime12(t.due_time) : null;
  return { text: time ? `${dayText} ${time}` : dayText, overdue: isOverdue(t, now) };
}

/** "5 PM", "5:30 PM": a clock time for people (the stored value stays `HH:mm`). */
export function formatTime12(time: string): string {
  const t = normalizeTime(time)!;
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === '00' ? `${h12} ${suffix}` : `${h12}:${m} ${suffix}`;
}

function spokenTime(time: string): string {
  return formatTime12(time);
}

/** Screen-reader phrase: "due Friday 12 June at 5 PM", "overdue, due yesterday" (doc 02 2.9). */
export function dueLabelSpoken(t: TaskDates, now: LocalNow): string | null {
  if (t.due_date === null) return null;
  const diff = diffDays(now.date, t.due_date);
  const p = parts(t.due_date);
  const when =
    diff === 0
      ? 'today'
      : diff === 1
        ? 'tomorrow'
        : diff === -1
          ? 'yesterday'
          : `${DAY_LONG[p.weekday]} ${p.date} ${MONTH_LONG[p.month]}${p.year === parts(now.date).year ? '' : ` ${p.year}`}`;
  const time = t.due_time ? ` at ${spokenTime(t.due_time)}` : '';
  return `${isOverdue(t, now) ? 'overdue, ' : ''}due ${when}${time}`;
}
