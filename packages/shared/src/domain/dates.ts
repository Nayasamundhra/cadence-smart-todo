/**
 * Calendar-day helpers. A "day" is a `YYYY-MM-DD` string in the user's own time zone (doc 05 5.1:
 * `date` columns are calendar days, `timestamptz` columns are instants). Everything here works on those
 * strings through UTC arithmetic, so results never depend on the device's zone or on DST.
 */

export type DateString = string; // YYYY-MM-DD
export type TimeString = string; // HH:mm (seconds tolerated on input)

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isDateString(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The UTC midnight `Date` for a day string. Throws on an invalid day. */
export function toUtcDate(day: DateString): Date {
  if (!isDateString(day)) throw new RangeError(`Invalid date string: ${day}`);
  return new Date(`${day}T00:00:00Z`);
}

export function fromUtcDate(date: Date): DateString {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: DateString, n: number): DateString {
  return fromUtcDate(new Date(toUtcDate(day).getTime() + n * MS_PER_DAY));
}

/** Add calendar months, clamping the day to the end of a shorter month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: DateString, n: number): DateString {
  const d = toUtcDate(day);
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + n;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromUtcDate(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))));
}

/** b - a in whole days. */
export function diffDays(a: DateString, b: DateString): number {
  return Math.round((toUtcDate(b).getTime() - toUtcDate(a).getTime()) / MS_PER_DAY);
}

export function compareDays(a: DateString, b: DateString): number {
  return a < b ? -1 : a > b ? 1 : 0; // YYYY-MM-DD sorts lexicographically
}

/** ISO weekday: 1 = Monday ... 7 = Sunday (the same numbering as `user_preferences.work_days`). */
export function isoWeekday(day: DateString): number {
  const w = toUtcDate(day).getUTCDay(); // 0 = Sunday
  return w === 0 ? 7 : w;
}

/**
 * The first day of the week containing `day`. `weekStart` uses the preference numbering:
 * 0 = Sunday, 1 = Monday, 6 = Saturday.
 */
export function startOfWeek(day: DateString, weekStart: 0 | 1 | 6): DateString {
  const w = toUtcDate(day).getUTCDay(); // 0 = Sunday
  const back = (w - weekStart + 7) % 7;
  return addDays(day, -back);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Normalise `HH:mm` or `HH:mm:ss` to `HH:mm`. Returns null when it is not a valid time. */
export function normalizeTime(value: string): TimeString | null {
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value);
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  if (h > 23 || mi > 59) return null;
  return `${m[1]}:${m[2]}`;
}

export function minutesOfDay(time: TimeString): number {
  const t = normalizeTime(time);
  if (!t) throw new RangeError(`Invalid time string: ${time}`);
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
}

/** "Now" as the user sees it: their local calendar day and wall-clock time. Callers build it from the device clock. */
export interface LocalNow {
  date: DateString;
  time: TimeString;
}
