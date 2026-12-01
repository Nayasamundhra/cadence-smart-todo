import { addDays, daysInMonth, startOfWeek, type DateString } from './dates';

/** The month grid of the date picker and the calendar tab (doc 02 2.6, doc 03 screen 23). */

const pad = (n: number) => String(n).padStart(2, '0');

export interface GridDay {
  date: DateString;
  /** False for the leading and trailing days that belong to the neighbouring months. */
  inMonth: boolean;
}

/**
 * The weeks of a month, each a row of seven days starting on `weekStart` (0 = Sunday, 1 = Monday,
 * 6 = Saturday). Always whole weeks: 4 to 6 rows. `month1` is 1-12.
 */
export function monthGrid(year: number, month1: number, weekStart: 0 | 1 | 6): GridDay[][] {
  const first: DateString = `${year}-${pad(month1)}-01`;
  const last: DateString = `${year}-${pad(month1)}-${pad(daysInMonth(year, month1))}`;
  const weeks: GridDay[][] = [];
  let cursor = startOfWeek(first, weekStart);
  while (cursor <= last) {
    const week: GridDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(cursor, i);
      week.push({ date, inMonth: date >= first && date <= last });
    }
    weeks.push(week);
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

const INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']; // index = Sunday-based weekday

/** The seven weekday initials in the order the grid shows them. */
export function weekdayInitials(weekStart: 0 | 1 | 6): string[] {
  return Array.from({ length: 7 }, (_, i) => INITIALS[(weekStart + i) % 7]!);
}

/** "December 2026" for the picker header. */
export function monthTitle(year: number, month1: number): string {
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]; // prettier-ignore
  return `${names[month1 - 1]} ${year}`;
}

/** The month `delta` months from (year, month1). */
export function shiftMonth(
  year: number,
  month1: number,
  delta: number,
): { year: number; month1: number } {
  const index = year * 12 + (month1 - 1) + delta;
  return { year: Math.floor(index / 12), month1: (index % 12) + 1 };
}
