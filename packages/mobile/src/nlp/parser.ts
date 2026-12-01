import * as chrono from 'chrono-node';
import {
  addDays,
  addMonths,
  buildRRule,
  firstMatchOnOrAfter,
  nextWeekday,
  shortcutDate,
  weekdayOnOrAfter,
  type DateString,
  type LocalNow,
  type Recurrence,
} from '@cadence/shared';

/**
 * The on-device quick-add parser (T-13, doc 03 screen 14). Deterministic and offline: it finds a date, a
 * time, a priority, a project (`#name`), tags (`@name`) and a repeat in free text, reports each as a token
 * with its position so the sheet can highlight it as a chip, and returns the title with those tokens removed.
 *
 * How it works: each kind of token is found in turn and its text is blanked out (same length, so offsets
 * stay valid) before the next kind looks. Order: project, tag, priority, repeat, fixed date phrases, then
 * chrono-node for everything else about dates and times.
 */

export type TokenKind = 'date' | 'time' | 'priority' | 'project' | 'tag' | 'recurrence';

export interface ParsedToken {
  kind: TokenKind;
  /** Offsets into the original input. */
  start: number;
  end: number;
  text: string;
}

export interface ParseContext {
  /** The user's local day and time. */
  now: LocalNow;
  weekStart: 0 | 1 | 6;
  /** Projects `#name` can refer to. A `#word` that matches none stays plain text. */
  projects: readonly { id: string; name: string }[];
  /**
   * Tokens the user dismissed (tapped to turn back into text), as `kind:text` in lower case, for example
   * `date:friday`. They are left in the title.
   */
  dismissed?: readonly string[];
}

export interface ParseResult {
  title: string;
  tokens: ParsedToken[];
  due_date: DateString | null;
  due_time: string | null;
  priority: 1 | 2 | 3 | 4 | null;
  project_id: string | null;
  /** Tag names as typed (without the `@`), in order, without case-insensitive duplicates. */
  tags: string[];
  recurrence: { rrule: string; mode: 'schedule' } | null;
}

/** The key the sheet stores when a token is dismissed. */
export const dismissKey = (t: Pick<ParsedToken, 'kind' | 'text'>): string =>
  `${t.kind}:${t.text.trim().toLowerCase()}`;

// ---- small helpers ----------------------------------------------------------------------------------

const blank = (s: string, start: number, end: number) =>
  s.slice(0, start) + ' '.repeat(end - start) + s.slice(end);

const pad = (n: number) => String(n).padStart(2, '0');

const WEEKDAY_NAMES: [RegExp, number][] = [
  [/^mon/i, 1], [/^tue/i, 2], [/^wed/i, 3], [/^thu/i, 4], [/^fri/i, 5], [/^sat/i, 6], [/^sun/i, 7],
]; // prettier-ignore
const weekdayOf = (word: string): number => WEEKDAY_NAMES.find(([re]) => re.test(word))![1];

const WD =
  '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const NTH: Record<string, 1 | 2 | 3 | 4 | -1> = {
  '1st': 1, first: 1, '2nd': 2, second: 2, '3rd': 3, third: 3, '4th': 4, fourth: 4, last: -1,
}; // prettier-ignore
const UNIT: Record<string, Recurrence['freq']> = {
  day: 'daily',
  week: 'weekly',
  month: 'monthly',
  year: 'yearly',
};

// ---- the parser -------------------------------------------------------------------------------------

export function parseQuickAdd(input: string, ctx: ParseContext): ParseResult {
  const dismissed = new Set(ctx.dismissed ?? []);
  let work = input;
  const tokens: ParsedToken[] = [];
  const take = (kind: TokenKind, start: number, end: number): boolean => {
    const text = input.slice(start, end);
    work = blank(work, start, end);
    if (dismissed.has(dismissKey({ kind, text }))) return false; // blanked so nothing re-reads it, but not a token
    tokens.push({ kind, start, end, text });
    return true;
  };

  let project_id: string | null = null;
  const tags: string[] = [];
  let priority: ParseResult['priority'] = null;
  let recurrence: Recurrence | null = null;
  let due_date: DateString | null = null;
  let due_time: string | null = null;
  let recurrenceDate: DateString | null = null;

  // 1. Project: "#Work" or "#My project" (longest matching project name wins).
  const byLength = [...ctx.projects].sort((a, b) => b.name.length - a.name.length);
  for (const m of work.matchAll(/(?<![\w#])#/g)) {
    const after = work.slice(m.index + 1);
    const hit = byLength.find((p) => {
      const n = p.name.length;
      return (
        after.slice(0, n).toLowerCase() === p.name.toLowerCase() &&
        !/[\p{L}\p{N}_]/u.test(after[n] ?? ' ')
      );
    });
    if (hit && project_id === null && take('project', m.index, m.index + 1 + hit.name.length)) {
      project_id = hit.id;
    }
  }

  // 2. Tags: "@urgent". Not inside a word, so "bob@example.com" is left alone.
  for (const m of work.matchAll(
    /(?<![\p{L}\p{N}_@#])@([\p{L}\p{N}_-]{1,40})(?![\p{L}\p{N}_@])/gu,
  )) {
    const name = m[1]!;
    if (
      take('tag', m.index, m.index + m[0].length) &&
      !tags.some((t) => t.toLowerCase() === name.toLowerCase())
    ) {
      tags.push(name);
    }
  }

  // 3. Priority: "!3", "high priority", "priority urgent". The first one counts.
  const PRIORITY_WORD: Record<string, 1 | 2 | 3 | 4> = { low: 1, medium: 2, high: 3, urgent: 4 };
  const priorityPatterns: [RegExp, (m: RegExpMatchArray) => 1 | 2 | 3 | 4][] = [
    [/(?<![\w!])!([1-4])(?!\w)/g, (m) => Number(m[1]) as 1 | 2 | 3 | 4],
    [/\b(low|medium|high|urgent)\s+priority\b/gi, (m) => PRIORITY_WORD[m[1]!.toLowerCase()]!],
    [/\bpriority\s+(low|medium|high|urgent)\b/gi, (m) => PRIORITY_WORD[m[1]!.toLowerCase()]!],
    [/\bpriority\s+([1-4])\b/gi, (m) => Number(m[1]) as 1 | 2 | 3 | 4],
  ];
  for (const [re, value] of priorityPatterns) {
    for (const m of work.matchAll(re)) {
      if (m.index === undefined) continue;
      const taken = take('priority', m.index, m.index + m[0].length);
      if (taken && priority === null) priority = value(m);
    }
  }

  // 4. Repeat: "every monday", "every 2 weeks", "daily", ...
  const rec = findRecurrence(work);
  if (rec && take('recurrence', rec.start, rec.end)) {
    recurrence = rec.recurrence;
    const rule = buildRRule(recurrence);
    recurrenceDate = firstMatchOnOrAfter(rule, ctx.now.date);
  }

  // 5. Fixed date phrases chrono gets wrong or does not know: "this weekend", "next week".
  const fixed = findFixedDate(work, ctx);
  if (fixed && take('date', withConnector(work, fixed.start), fixed.end)) due_date = fixed.date;

  // 6. Everything else about dates and times.
  const ref = new Date(
    Number(ctx.now.date.slice(0, 4)),
    Number(ctx.now.date.slice(5, 7)) - 1,
    Number(ctx.now.date.slice(8, 10)),
    Number(ctx.now.time.slice(0, 2)),
    Number(ctx.now.time.slice(3, 5)),
  );
  for (const result of chrono.parse(work, ref, { forwardDate: true })) {
    const s = result.start;
    const certain = (c: Parameters<typeof s.isCertain>[0]) => s.isCertain(c);
    const text = result.text;

    // Not supported, on purpose: 5/12 is 12 May in some countries and 5 December in others.
    if (/\d{1,2}\/\d{1,2}/.test(text)) continue;
    // A bare number or ordinal ("the 3rd floor", "2026") is not a date.
    if (/^\s*(?:the\s+)?\d{1,4}(?:st|nd|rd|th)?\s*$/i.test(text)) continue;
    // "now" is not a deadline, and "1000 days" with no "in" in front is not a date either.
    if (/^\s*now\s*$/i.test(text)) continue;
    if (/^\s*\d+\s*(?:days?|weeks?|months?|years?|hours?|minutes?)\s*$/i.test(text)) continue;

    const hasDate = certain('weekday') || certain('day');
    const hasTime =
      certain('hour') &&
      /\d\s*(?:am|pm|a\.m\.|p\.m\.)|\d:\d|\bat\s+\d|noon|midnight|o'clock/i.test(text);
    if (!hasDate && !hasTime) continue;
    if (hasDate && due_date !== null && !hasTime) continue; // a second date: leave it in the title
    if (hasDate && fixed) continue;

    const start = withConnector(work, result.index);
    if (!take(hasDate ? 'date' : 'time', start, result.index + text.length)) continue;

    if (hasDate && due_date === null) {
      due_date = `${s.get('year')}-${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
    }
    if (hasTime && due_time === null) {
      let hour = s.get('hour')!;
      // A bare "at 5" means the afternoon; 7 to 11 stay as typed. A leading zero ("05:00") is 24-hour.
      if (hour >= 1 && hour <= 6 && !certain('meridiem') && !/\b0\d/.test(text)) hour += 12;
      const minute = s.get('minute') ?? 0;
      due_time = `${pad(hour)}:${pad(minute)}`;
      if (!hasDate && due_date === null && recurrence === null) {
        // A time on its own means the next time that happens: today if it is still ahead, else tomorrow.
        due_date = due_time > ctx.now.time ? ctx.now.date : addDays(ctx.now.date, 1);
      }
    }
  }

  // A repeat needs a due date: use its first occurrence unless a date was given.
  if (recurrence !== null && due_date === null) due_date = recurrenceDate;

  // Build the title from what is left. If nothing is, the date/time/repeat words ARE the title.
  tokens.sort((a, b) => a.start - b.start);
  let kept = tokens;
  let title = collapse(removeTokens(input, kept));
  if (title === '') {
    kept = tokens.filter((t) => t.kind === 'project' || t.kind === 'tag' || t.kind === 'priority');
    title = collapse(removeTokens(input, kept));
    if (kept.length < tokens.length) {
      due_date = null;
      due_time = null;
      recurrence = null;
    }
  }

  return {
    title,
    tokens: kept,
    due_date,
    due_time,
    priority: kept.some((t) => t.kind === 'priority') ? priority : null,
    project_id: kept.some((t) => t.kind === 'project') ? project_id : null,
    tags: kept.some((t) => t.kind === 'tag') ? tags : [],
    recurrence: recurrence ? { rrule: buildRRule(recurrence), mode: 'schedule' } : null,
  };
}

function removeTokens(input: string, tokens: readonly ParsedToken[]): string {
  let out = '';
  let at = 0;
  for (const t of tokens) {
    out += input.slice(at, t.start) + ' ';
    at = t.end;
  }
  return out + input.slice(at);
}

/** Where a date/time token really starts: it takes a connecting word with it ("by Friday", "on Monday"). */
function withConnector(text: string, index: number): number {
  const before = /\b(?:by|on|at|due|before|until)\s+(?:the\s+)?$/i.exec(text.slice(0, index));
  return before ? index - before[0].length : index;
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

// ---- repeats ----------------------------------------------------------------------------------------

interface RecurrenceMatch {
  start: number;
  end: number;
  recurrence: Recurrence;
}

function findRecurrence(text: string): RecurrenceMatch | null {
  const never = { kind: 'never' } as const;
  const make = (m: RegExpExecArray, rec: Omit<Recurrence, 'end'>): RecurrenceMatch => ({
    start: m.index,
    end: m.index + m[0].length,
    recurrence: { ...rec, end: never },
  });
  const weekdayList = (s: string) =>
    [...new Set([...s.matchAll(new RegExp(WD, 'gi'))].map((x) => weekdayOf(x[0])))].sort(
      (a, b) => a - b,
    );
  let m: RegExpExecArray | null;

  // "every 2nd tuesday", "every last friday", "every month on the 2nd tuesday"
  m = new RegExp(
    `\\bevery\\s+(?:month\\s+on\\s+the\\s+|the\\s+)?(1st|2nd|3rd|4th|first|second|third|fourth|last)\\s+(${WD})\\b`,
    'i',
  ).exec(text);
  if (m) {
    return make(m, { freq: 'monthly', interval: 1, monthly: { kind: 'nth_weekday', nth: NTH[m[1]!.toLowerCase()]!, weekday: weekdayOf(m[2]!) } });
  } // prettier-ignore

  // "every last day of the month", "last day of every month"
  m = /\b(?:every\s+last\s+day(?:\s+of\s+the\s+month)?|last\s+day\s+of\s+every\s+month)\b/i.exec(
    text,
  );
  if (m) return make(m, { freq: 'monthly', interval: 1, monthly: { kind: 'last_day' } });

  // "every 15th", "every month on the 15th"
  m =
    /\bevery\s+(?:month\s+on\s+the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:day|week|month|year))/i.exec(
      text,
    );
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31) {
    return make(m, { freq: 'monthly', interval: 1, monthly: { kind: 'day', day: Number(m[1]) } });
  }

  // "every 3 days", "every 2 weeks"
  m = /\bevery\s+(\d{1,3})\s+(day|week|month|year)s?\b/i.exec(text);
  if (m && Number(m[1]) >= 1)
    return make(m, { freq: UNIT[m[2]!.toLowerCase()]!, interval: Number(m[1]) });

  // "every other week", "every other monday"
  m = new RegExp(`\\bevery\\s+other\\s+(?:(day|week|month|year)|(${WD}))\\b`, 'i').exec(text);
  if (m) {
    if (m[1]) return make(m, { freq: UNIT[m[1].toLowerCase()]!, interval: 2 });
    return make(m, { freq: 'weekly', interval: 2, weekdays: [weekdayOf(m[2]!)] });
  }

  m = /\bevery\s+weekday\b/i.exec(text);
  if (m) return make(m, { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] });
  m = /\bevery\s+weekend\b/i.exec(text);
  if (m) return make(m, { freq: 'weekly', interval: 1, weekdays: [6, 7] });

  // "every monday", "every mon and thu", "every mon, wed, fri"
  m = new RegExp(`\\bevery\\s+(${WD}(?:\\s*(?:,|and|&)\\s*${WD})*)\\b`, 'i').exec(text);
  if (m) return make(m, { freq: 'weekly', interval: 1, weekdays: weekdayList(m[1]!) });

  m = /\b(?:every\s+day|daily)\b/i.exec(text);
  if (m) return make(m, { freq: 'daily', interval: 1 });
  m = /\b(?:every\s+week|weekly)\b/i.exec(text);
  if (m) return make(m, { freq: 'weekly', interval: 1 });
  m = /\b(?:every\s+month|monthly)\b/i.exec(text);
  if (m) return make(m, { freq: 'monthly', interval: 1 });
  m = /\b(?:every\s+year|yearly|annually)\b/i.exec(text);
  if (m) return make(m, { freq: 'yearly', interval: 1 });
  return null;
}

// ---- fixed date phrases -----------------------------------------------------------------------------

function findFixedDate(
  text: string,
  ctx: ParseContext,
): { start: number; end: number; date: DateString } | null {
  const today = ctx.now.date;
  const at = (m: RegExpExecArray, date: DateString) => ({
    start: m.index,
    end: m.index + m[0].length,
    date,
  });

  let m = /\b(?:(next|this)\s+)?weekend\b/i.exec(text);
  if (m) {
    const base = shortcutDate('this_weekend', today, ctx.weekStart);
    return at(m, m[1]?.toLowerCase() === 'next' ? addDays(base, 7) : base);
  }
  m = /\bnext\s+week\b/i.exec(text);
  if (m) return at(m, shortcutDate('next_week', today, ctx.weekStart));
  m = /\bnext\s+month\b/i.exec(text);
  if (m) return at(m, addMonths(today, 1));
  m = /\bnext\s+year\b/i.exec(text);
  if (m) return at(m, addMonths(today, 12));
  m = new RegExp(`\\bnext\\s+(${WD})\\b`, 'i').exec(text);
  if (m) return at(m, nextWeekday(today, weekdayOf(m[1]!)));
  m = new RegExp(`\\bthis\\s+(${WD})\\b`, 'i').exec(text);
  if (m) return at(m, weekdayOnOrAfter(today, weekdayOf(m[1]!)));
  return null;
}
