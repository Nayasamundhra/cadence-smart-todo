import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import type { DateString, LocalNow, TimeString } from './dates';

/**
 * Converting between the user's wall-clock days/times and UTC instants (doc 05 5.1: `due_date` and
 * `due_time` are floating wall-clock values, `due_at` and `remind_at` are instants computed on device
 * from the profile time zone).
 */

/** Wall-clock time used for `due_at` when a task has a due date but no due time: the end of that day. */
export const END_OF_DAY: TimeString = '23:59';

/** A local wall-clock reading expressed as UTC milliseconds, so two readings can be compared and subtracted. */
function wallAsUtcMs(instant: Date, timeZone: string): number {
  const { date, time } = localNowAt(instant, timeZone);
  return Date.parse(`${date}T${time}:00Z`);
}

/**
 * The UTC instant (ISO 8601 with `Z`) for a local day and time in an IANA time zone. `time` null means
 * the end of the day. Null when there is no due date.
 *
 * Daylight-saving edges are resolved the same way everywhere (this follows the "compatible" rule used by
 * the Temporal proposal, because `date-fns-tz` alone puts a gap time an hour EARLY and an ambiguous time
 * on its second occurrence):
 *  - a wall-clock time that does not exist (the hour skipped when clocks go forward) moves forward by the
 *    length of the gap: 02:30 on a US spring-forward day is 03:30;
 *  - a wall-clock time that happens twice (clocks go back) is its first occurrence.
 */
export function dueAtFor(
  date: DateString | null,
  time: TimeString | null,
  timeZone: string,
): string | null {
  if (date === null) return null;
  const wall = (time ?? END_OF_DAY).slice(0, 5);
  const wantedMs = Date.parse(`${date}T${wall}:00Z`);
  let instant = fromZonedTime(`${date}T${wall}:00`, timeZone);

  const actualMs = wallAsUtcMs(instant, timeZone);
  if (actualMs !== wantedMs) {
    instant = new Date(instant.getTime() + (wantedMs - actualMs)); // inside a gap: move forward
  } else {
    for (const shiftMs of [3_600_000, 1_800_000]) {
      const earlier = new Date(instant.getTime() - shiftMs);
      if (wallAsUtcMs(earlier, timeZone) === wantedMs) {
        instant = earlier; // ambiguous: take the first occurrence
        break;
      }
    }
  }
  return instant.toISOString();
}

/** `remind_at` for a relative reminder: `offsetMin` minutes before `dueAt`. */
export function remindAtFor(dueAt: string, offsetMin: number): string {
  return new Date(new Date(dueAt).getTime() - offsetMin * 60_000).toISOString();
}

/** The user's local day and time at an instant, in their time zone. */
export function localNowAt(instant: Date, timeZone: string): LocalNow {
  return {
    date: formatInTimeZone(instant, timeZone, 'yyyy-MM-dd'),
    time: formatInTimeZone(instant, timeZone, 'HH:mm'),
  };
}
