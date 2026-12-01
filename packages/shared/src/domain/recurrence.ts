import { RRule, type Weekday } from 'rrule';
import {
  addDays,
  addMonths,
  compareDays,
  diffDays,
  fromUtcDate,
  isDateString,
  isoWeekday,
  toUtcDate,
  type DateString,
} from './dates';

/**
 * Recurrence (T-07, T-08). A task stores an RFC 5545 RRULE string WITHOUT a DTSTART: the task's own
 * `due_date` is the start. Only the subset the picker can build is supported (daily, weekly, monthly,
 * yearly, with interval, weekdays, a monthly day / last day / nth weekday, and one end condition);
 * LLM output and imports are untrusted input (CLAUDE.md rule 6), so anything else is rejected.
 *
 * Two modes (doc 01 T-07):
 *  - `schedule`: the next occurrence comes from the rule, counted from the occurrence just completed.
 *  - `completion`: the next occurrence is counted from the day the user completed it.
 *
 * COUNT means "occurrences remaining, including the one the task is currently due on". This code counts
 * it down on every advance and never lets the rrule library count, so the due date can be edited freely.
 *
 * Month-end (decided by the product owner): a monthly rule on the 29th-31st clamps instead of skipping, so
 * the 31st fires on 30 Apr and on 28/29 Feb; yearly 29 Feb fires on 28 Feb in common years. A plain monthly
 * rule is pinned to its day (BYMONTHDAY) on its first advance so a clamped month does not drag later ones.
 * "Last day of the month" (`BYMONTHDAY=-1`) is also available.
 */

// ---------------------------------------------------------------------------------------------------
// Structured form (what RecurrencePicker edits)
// ---------------------------------------------------------------------------------------------------

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type RecurrenceEnd =
  { kind: 'never' } | { kind: 'until'; date: DateString } | { kind: 'count'; count: number };

export type MonthlyPattern =
  | { kind: 'day'; day: number } // 1-31
  | { kind: 'last_day' }
  | { kind: 'nth_weekday'; nth: 1 | 2 | 3 | 4 | -1; weekday: number }; // weekday: ISO 1-7

export interface Recurrence {
  freq: RecurrenceFreq;
  interval: number; // 1-999
  weekdays?: number[]; // ISO 1-7, weekly only; omitted = the due date's weekday
  monthly?: MonthlyPattern; // monthly only; omitted = the due date's day of month
  end: RecurrenceEnd;
}

const FREQ_TO_RFC: Record<RecurrenceFreq, string> = {
  daily: 'DAILY',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY',
};
const RFC_TO_FREQ: Record<string, RecurrenceFreq> = {
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
};
const DAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const; // index = ISO weekday - 1
const MAX_INTERVAL = 999;
const MAX_COUNT = 1000;

/** Presets shown first in the picker (doc 02 2.6 RecurrencePicker). */
export const RECURRENCE_PRESETS = {
  daily: { freq: 'daily', interval: 1, end: { kind: 'never' } },
  weekdays: { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5], end: { kind: 'never' } },
  weekly: { freq: 'weekly', interval: 1, end: { kind: 'never' } },
  monthly: { freq: 'monthly', interval: 1, end: { kind: 'never' } },
  yearly: { freq: 'yearly', interval: 1, end: { kind: 'never' } },
} as const satisfies Record<string, Recurrence>;

function untilToRfc(day: DateString): string {
  return day.replaceAll('-', '');
}

/** The RRULE string for a structured recurrence. Throws RangeError when it is out of range. */
export function buildRRule(rec: Recurrence): string {
  if (!Number.isInteger(rec.interval) || rec.interval < 1 || rec.interval > MAX_INTERVAL) {
    throw new RangeError(`Interval must be 1-${MAX_INTERVAL}`);
  }
  const parts = [`FREQ=${FREQ_TO_RFC[rec.freq]}`];
  if (rec.interval > 1) parts.push(`INTERVAL=${rec.interval}`);

  if (rec.freq === 'weekly' && rec.weekdays && rec.weekdays.length > 0) {
    const days = [...new Set(rec.weekdays)].sort((a, b) => a - b);
    if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7))
      throw new RangeError('Weekday must be 1-7');
    parts.push(`BYDAY=${days.map((d) => DAY_CODES[d - 1]).join(',')}`);
  }
  if (rec.freq === 'monthly' && rec.monthly) {
    const m = rec.monthly;
    if (m.kind === 'day') {
      if (!Number.isInteger(m.day) || m.day < 1 || m.day > 31)
        throw new RangeError('Day must be 1-31');
      parts.push(`BYMONTHDAY=${m.day}`);
    } else if (m.kind === 'last_day') {
      parts.push('BYMONTHDAY=-1');
    } else {
      if (m.weekday < 1 || m.weekday > 7) throw new RangeError('Weekday must be 1-7');
      parts.push(`BYDAY=${m.nth}${DAY_CODES[m.weekday - 1]}`);
    }
  }
  if (rec.end.kind === 'count') {
    if (!Number.isInteger(rec.end.count) || rec.end.count < 1 || rec.end.count > MAX_COUNT) {
      throw new RangeError(`Count must be 1-${MAX_COUNT}`);
    }
    parts.push(`COUNT=${rec.end.count}`);
  } else if (rec.end.kind === 'until') {
    if (!isDateString(rec.end.date)) throw new RangeError('Invalid end date');
    parts.push(`UNTIL=${untilToRfc(rec.end.date)}`);
  }
  return parts.join(';');
}

// ---------------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------------

interface Parts {
  freq: RecurrenceFreq;
  interval: number;
  byday: { nth: number | null; weekday: number }[]; // weekday ISO 1-7
  bymonthday: number | null;
  count: number | null;
  until: DateString | null;
}

function parseUntil(value: string): DateString | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/.exec(value);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  return isDateString(day) ? day : null;
}

/** Strict parse of the supported subset. Returns null for anything else (never throws). */
function parseParts(rrule: string): Parts | null {
  if (typeof rrule !== 'string' || rrule.length === 0 || rrule.length > 500) return null;
  const text = rrule.startsWith('RRULE:') ? rrule.slice(6) : rrule;
  const map = new Map<string, string>();
  for (const piece of text.split(';')) {
    const eq = piece.indexOf('=');
    if (eq <= 0) return null;
    const key = piece.slice(0, eq).toUpperCase();
    if (map.has(key)) return null;
    map.set(key, piece.slice(eq + 1));
  }
  const allowed = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'COUNT', 'UNTIL']);
  for (const key of map.keys()) if (!allowed.has(key)) return null;

  const freq = RFC_TO_FREQ[map.get('FREQ') ?? ''];
  if (!freq) return null;

  let interval = 1;
  if (map.has('INTERVAL')) {
    if (!/^\d+$/.test(map.get('INTERVAL')!)) return null;
    interval = Number(map.get('INTERVAL'));
    if (interval < 1 || interval > MAX_INTERVAL) return null;
  }

  const byday: Parts['byday'] = [];
  if (map.has('BYDAY')) {
    for (const token of map.get('BYDAY')!.split(',')) {
      const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(token);
      if (!m) return null;
      const nth = m[1] === undefined ? null : Number(m[1]);
      if (nth !== null && ![1, 2, 3, 4, -1].includes(nth)) return null;
      byday.push({ nth, weekday: DAY_CODES.indexOf(m[2] as (typeof DAY_CODES)[number]) + 1 });
    }
  }

  let bymonthday: number | null = null;
  if (map.has('BYMONTHDAY')) {
    if (!/^-?\d+$/.test(map.get('BYMONTHDAY')!)) return null;
    bymonthday = Number(map.get('BYMONTHDAY'));
    if (!((bymonthday >= 1 && bymonthday <= 31) || bymonthday === -1)) return null;
  }

  let count: number | null = null;
  if (map.has('COUNT')) {
    if (!/^\d+$/.test(map.get('COUNT')!)) return null;
    count = Number(map.get('COUNT'));
    if (count < 1 || count > MAX_COUNT) return null;
  }
  let until: DateString | null = null;
  if (map.has('UNTIL')) {
    until = parseUntil(map.get('UNTIL')!);
    if (!until) return null;
  }
  if (count !== null && until !== null) return null; // RFC 5545: COUNT and UNTIL are mutually exclusive

  // Which parts each frequency may carry.
  const hasPlainDays = byday.some((d) => d.nth === null);
  const hasNth = byday.some((d) => d.nth !== null);
  if (freq === 'weekly' && (hasNth || bymonthday !== null)) return null;
  if (freq === 'monthly') {
    if (hasPlainDays) return null;
    if (hasNth && (byday.length !== 1 || bymonthday !== null)) return null;
  }
  if ((freq === 'daily' || freq === 'yearly') && (byday.length > 0 || bymonthday !== null))
    return null;

  return { freq, interval, byday, bymonthday, count, until };
}

/** True when `rrule` is a rule this app understands. Use as the Zod refinement for `tasks.rrule`. */
export function isSupportedRRule(rrule: string): boolean {
  return parseParts(rrule) !== null;
}

/** The structured form, or null when the string is not supported. */
export function parseRecurrence(rrule: string): Recurrence | null {
  const p = parseParts(rrule);
  if (!p) return null;
  return {
    ...partsToRecurrence(p),
    end:
      p.count !== null
        ? { kind: 'count', count: p.count }
        : p.until !== null
          ? { kind: 'until', date: p.until }
          : { kind: 'never' },
  };
}

function partsToRecurrence(p: Parts): Recurrence {
  const rec: Recurrence = { freq: p.freq, interval: p.interval, end: { kind: 'never' } };
  if (p.freq === 'weekly' && p.byday.length > 0) {
    rec.weekdays = [...new Set(p.byday.map((d) => d.weekday))].sort((a, b) => a - b);
  }
  if (p.freq === 'monthly') {
    if (p.bymonthday === -1) rec.monthly = { kind: 'last_day' };
    else if (p.bymonthday !== null) rec.monthly = { kind: 'day', day: p.bymonthday };
    else if (p.byday[0]?.nth != null) {
      rec.monthly = {
        kind: 'nth_weekday',
        nth: p.byday[0].nth as 1 | 2 | 3 | 4 | -1,
        weekday: p.byday[0].weekday,
      };
    }
  }
  return rec;
}

/** The same rule with a different end condition (used when the user edits only the "ends" row). */
export function withEnd(rrule: string, end: RecurrenceEnd): string {
  const rec = parseRecurrence(rrule);
  if (!rec) throw new RangeError('Unsupported recurrence rule');
  return buildRRule({ ...rec, end });
}

// ---------------------------------------------------------------------------------------------------
// Plain-language summary
// ---------------------------------------------------------------------------------------------------

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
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
const NTH_WORD: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', [-1]: 'last' };

function everyUnit(interval: number, unit: string): string {
  return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
}

function formatDay(day: DateString): string {
  const d = toUtcDate(day);
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Every 2 weeks on Mon, Thu" (doc 02 2.6). Returns "Custom repeat" for an unsupported rule. */
export function describeRecurrence(
  rrule: string,
  mode: 'schedule' | 'completion' = 'schedule',
): string {
  const rec = parseRecurrence(rrule);
  if (!rec) return 'Custom repeat';

  let text: string;
  switch (rec.freq) {
    case 'daily':
      text = everyUnit(rec.interval, 'day');
      break;
    case 'weekly': {
      const days = rec.weekdays ?? [];
      const isWeekdays = days.length === 5 && days.every((d, i) => d === i + 1);
      if (isWeekdays && rec.interval === 1) text = 'Every weekday';
      else {
        text = everyUnit(rec.interval, 'week');
        if (days.length > 0) text += ` on ${days.map((d) => DAY_SHORT[d - 1]).join(', ')}`;
      }
      break;
    }
    case 'monthly': {
      text = everyUnit(rec.interval, 'month');
      const m = rec.monthly;
      if (m?.kind === 'day') text += ` on day ${m.day}`;
      else if (m?.kind === 'last_day') text += ' on the last day';
      else if (m?.kind === 'nth_weekday')
        text += ` on the ${NTH_WORD[m.nth]} ${DAY_LONG[m.weekday - 1]}`;
      break;
    }
    case 'yearly':
      text = everyUnit(rec.interval, 'year');
      break;
  }

  if (mode === 'completion') text += ' after completion';
  if (rec.end.kind === 'until') text += `, until ${formatDay(rec.end.date)}`;
  else if (rec.end.kind === 'count')
    text += `, ${rec.end.count} ${rec.end.count === 1 ? 'time' : 'times'}`;
  return text;
}

// ---------------------------------------------------------------------------------------------------
// Occurrences
// ---------------------------------------------------------------------------------------------------

const ISO_TO_RRULE_DAY: Weekday[] = [
  RRule.MO,
  RRule.TU,
  RRule.WE,
  RRule.TH,
  RRule.FR,
  RRule.SA,
  RRule.SU,
];

/** The rrule-library rule for `parts` anchored at `start`. COUNT is deliberately not passed (see top). */
function libRule(p: Parts, start: DateString): RRule {
  const options: ConstructorParameters<typeof RRule>[0] = {
    freq: {
      daily: RRule.DAILY,
      weekly: RRule.WEEKLY,
      monthly: RRule.MONTHLY,
      yearly: RRule.YEARLY,
    }[p.freq],
    interval: p.interval,
    dtstart: toUtcDate(start),
    wkst: RRule.MO,
  };
  if (p.until) options.until = toUtcDate(p.until);
  if (p.byday.length > 0) {
    options.byweekday = p.byday.map((d) =>
      d.nth === null
        ? ISO_TO_RRULE_DAY[d.weekday - 1]!
        : ISO_TO_RRULE_DAY[d.weekday - 1]!.nth(d.nth),
    );
  }
  if (p.bymonthday !== null) options.bymonthday = p.bymonthday;
  return new RRule(options);
}

/** The first occurrence of `rule` strictly after `after`. Null when the rule has ended. */
function firstAfter(rule: RRule, after: DateString): DateString | null {
  const d = rule.after(toUtcDate(after), false);
  return d ? fromUtcDate(d) : null;
}

/** The day of month a monthly day rule targets (plain monthly uses the anchor's day), else null. */
function monthlyTargetDay(p: Parts, anchor: DateString): number | null {
  if (p.freq !== 'monthly' || p.byday.length > 0 || p.bymonthday === -1) return null;
  return p.bymonthday ?? Number(anchor.slice(8, 10));
}

/** The target day clamped to the length of the month: the 31st becomes the 30th, or 28/29 in February. */
function clampedDay(year: number, month0: number, target: number): DateString {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return fromUtcDate(new Date(Date.UTC(year, month0, Math.min(target, last))));
}

/**
 * "Next occurrence strictly after a day" for a rule anchored at `anchor`. Monthly day rules and yearly
 * rules clamp to the end of a short month instead of skipping it (a rule on the 31st fires on 30 Apr and
 * 28/29 Feb); everything else uses the rrule library.
 */
function makeStepper(p: Parts, anchor: DateString): (after: DateString) => DateString | null {
  // Plain every-N-days and every-N-weeks rules are arithmetic: no rrule iteration (a phone expands hundreds
  // of recurring tasks for the Upcoming screen, and the library costs milliseconds per task).
  if (isPlainInterval(p) && (p.freq === 'daily' || p.freq === 'weekly')) {
    const stepDays = (p.freq === 'daily' ? 1 : 7) * p.interval;
    return (after) => {
      const diff = diffDays(anchor, after);
      return diff < 0 ? anchor : addDays(anchor, (Math.floor(diff / stepDays) + 1) * stepDays);
    };
  }
  const target = monthlyTargetDay(p, anchor);
  const a = toUtcDate(anchor);
  const monthsPerStep = p.freq === 'yearly' ? 12 * p.interval : p.interval;
  if (target === null && p.freq !== 'yearly') {
    const rule = libRule(p, anchor);
    return (after) => firstAfter(rule, after);
  }
  const dayTarget = target ?? a.getUTCDate();
  const monthTarget = p.freq === 'yearly' ? a.getUTCMonth() : null;
  const baseIndex = a.getUTCFullYear() * 12 + (monthTarget ?? a.getUTCMonth());
  return (after) => {
    const f = toUtcDate(after);
    const fIndex = f.getUTCFullYear() * 12 + f.getUTCMonth();
    let k = Math.max(0, Math.floor((fIndex - baseIndex) / monthsPerStep) - 1);
    for (let guard = 0; guard < 6; guard++, k++) {
      const idx = baseIndex + k * monthsPerStep;
      const day = clampedDay(Math.floor(idx / 12), idx % 12, dayTarget);
      if (compareDays(day, after) > 0 && compareDays(day, anchor) >= 0) return day;
    }
    return null;
  };
}

function isPlainInterval(p: Parts): boolean {
  return p.byday.length === 0 && p.bymonthday === null;
}

function stepFrom(p: Parts, day: DateString): DateString {
  switch (p.freq) {
    case 'daily':
      return addDays(day, p.interval);
    case 'weekly':
      return addDays(day, 7 * p.interval);
    case 'monthly':
      return addMonths(day, p.interval);
    case 'yearly':
      return addMonths(day, 12 * p.interval);
  }
}

export type AdvanceResult = { done: false; dueDate: DateString; rrule: string } | { done: true };

export interface AdvanceInput {
  rrule: string;
  mode: 'schedule' | 'completion';
  /** The due date of the occurrence being completed. */
  dueDate: DateString;
  /** The local calendar day the user completed it. Used by `completion` mode. */
  completedOn: DateString;
  /**
   * Skip occurrences that are not after this day. Repositories always pass today (decided by the product
   * owner): completing a task that is days overdue advances to the first occurrence after today. Skipped
   * occurrences use up COUNT. Only applies to `schedule` mode.
   */
  mustBeAfter?: DateString;
}

/** The canonical rule string with COUNT set to `remaining` (or the original UNTIL / no end). */
function ruleWithRemaining(
  p: Parts,
  remaining: number | null,
  pinDay: number | null = null,
): string {
  const end: RecurrenceEnd =
    remaining !== null
      ? { kind: 'count', count: remaining }
      : p.until !== null
        ? { kind: 'until', date: p.until }
        : { kind: 'never' };
  const rec = partsToRecurrence(p);
  // Pin a plain monthly rule to its day so a clamped month (28 Feb) does not drag later months with it.
  if (pinDay !== null && p.freq === 'monthly' && !rec.monthly)
    rec.monthly = { kind: 'day', day: pinDay };
  return buildRRule({ ...rec, end });
}

/**
 * Completing an occurrence of a recurring task (T-08): the next due date and the rule to store, or
 * `{ done: true }` when this was the last occurrence (the task then completes for good).
 */
export function advanceRecurrence(input: AdvanceInput): AdvanceResult {
  const p = parseParts(input.rrule);
  if (!p) throw new RangeError(`Unsupported recurrence rule: ${input.rrule}`);
  if (!isDateString(input.dueDate) || !isDateString(input.completedOn)) {
    throw new RangeError('Invalid date');
  }

  // This completion uses one occurrence.
  let remaining = p.count;
  if (remaining !== null && remaining <= 1) return { done: true };
  if (remaining !== null) remaining -= 1;

  let next: DateString | null;
  if (input.mode === 'completion') {
    next = isPlainInterval(p)
      ? stepFrom(p, input.completedOn)
      : makeStepper(p, input.completedOn)(input.completedOn);
  } else {
    const floor =
      input.mustBeAfter && compareDays(input.mustBeAfter, input.dueDate) > 0
        ? input.mustBeAfter
        : null;
    const step = makeStepper(p, input.dueDate);
    next = step(input.dueDate);
    // Skip forward over missed occurrences, each one using up COUNT.
    while (next && floor && compareDays(next, floor) <= 0) {
      if (remaining !== null) {
        if (remaining <= 1) return { done: true };
        remaining -= 1;
      }
      next = step(next);
    }
  }

  if (next === null || (p.until !== null && compareDays(next, p.until) > 0)) return { done: true };
  return {
    done: false,
    dueDate: next,
    rrule: ruleWithRemaining(p, remaining, monthlyTargetDay(p, input.dueDate)),
  };
}

/**
 * Virtual occurrences for the calendar and Upcoming (C-06, T-07): the task's current due date first, then
 * the rule's occurrences, within `[from, to]` and at most `limit`. No rows are created for these.
 */
export function expandOccurrences(
  rrule: string,
  dueDate: DateString,
  from: DateString,
  to: DateString,
  limit = 400,
): DateString[] {
  const p = parseParts(rrule);
  if (!p) return [];
  const step = makeStepper(p, dueDate);
  const out: DateString[] = [];
  let remaining = p.count ?? Number.POSITIVE_INFINITY;
  let cur: DateString | null = dueDate;
  while (cur !== null && remaining > 0 && compareDays(cur, to) <= 0 && out.length < limit) {
    if (p.until !== null && compareDays(cur, p.until) > 0) break;
    if (compareDays(cur, from) >= 0) out.push(cur);
    remaining -= 1;
    cur = step(cur);
  }
  return out;
}

/**
 * The first day on or after `day` that the rule produces, treating `day` as the start of the series. For a
 * plain rule (every N days/weeks/months/years) that is `day` itself; with weekdays, a monthly day or an nth
 * weekday it is the first matching day. Null when the rule is unsupported or never matches.
 */
export function firstMatchOnOrAfter(rrule: string, day: DateString): DateString | null {
  const p = parseParts(rrule);
  if (!p) return null;
  if (isPlainInterval(p)) return day;
  if (p.freq === 'weekly') {
    // The next listed weekday, whatever the interval: the series is counted from that day.
    const wanted = new Set(p.byday.map((d) => d.weekday));
    for (let i = 0; i < 7; i++) {
      const candidate = addDays(day, i);
      if (wanted.has(isoWeekday(candidate))) return candidate;
    }
  }
  return makeStepper(p, day)(addDays(day, -1));
}
