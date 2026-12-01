import {
  buildRRule,
  describeRecurrence,
  isoWeekday,
  parseRecurrence,
  RECURRENCE_PRESETS,
  type DateString,
  type Recurrence,
} from '@cadence/shared';

/** What the repeat picker produces: a rule and its mode, or null for "does not repeat". */
export type RecurrenceChoice = { rrule: string; mode: 'schedule' | 'completion' } | null;

export type PresetId = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export const PRESETS: { id: PresetId; label: string }[] = [
  { id: 'none', label: "Doesn't repeat" },
  { id: 'daily', label: 'Every day' },
  { id: 'weekdays', label: 'Every weekday' },
  { id: 'weekly', label: 'Every week' },
  { id: 'monthly', label: 'Every month' },
  { id: 'yearly', label: 'Every year' },
];

/** The rule a preset stands for (null for "none"). Plain rules take their day from the task's due date. */
export function presetRule(id: PresetId): string | null {
  return id === 'none' ? null : buildRRule(RECURRENCE_PRESETS[id]);
}

/** Which preset a stored rule is, "custom" when it is none of them, "none" for no repeat. */
export function matchPreset(choice: RecurrenceChoice): PresetId | 'custom' {
  if (choice === null) return 'none';
  for (const p of PRESETS) {
    if (p.id !== 'none' && presetRule(p.id) === choice.rrule) return p.id;
  }
  return 'custom';
}

/** A sensible starting point for the custom builder: weekly on the due date's weekday. */
export function defaultCustom(dueDate: DateString | null, current: RecurrenceChoice): Recurrence {
  const parsed = current ? parseRecurrence(current.rrule) : null;
  if (parsed) return parsed;
  return {
    freq: 'weekly',
    interval: 1,
    weekdays: dueDate ? [isoWeekday(dueDate)] : undefined,
    end: { kind: 'never' },
  };
}

/** The line shown on the row that opens the picker ("Every 2 weeks on Mon, Thu"). */
export function summarize(choice: RecurrenceChoice): string {
  return choice ? describeRecurrence(choice.rrule, choice.mode) : "Doesn't repeat";
}

/** Switch the builder to another frequency, dropping options that no longer apply. */
export function withFreq(
  rec: Recurrence,
  freq: Recurrence['freq'],
  dueDate: DateString | null,
): Recurrence {
  const next: Recurrence = { freq, interval: rec.interval, end: rec.end };
  if (freq === 'weekly')
    next.weekdays = rec.weekdays ?? (dueDate ? [isoWeekday(dueDate)] : undefined);
  if (freq === 'monthly') next.monthly = rec.monthly;
  return next;
}

/** Toggle a weekday in a weekly rule; at least one day stays selected. */
export function toggleWeekday(rec: Recurrence, weekday: number): Recurrence {
  const days = new Set(rec.weekdays ?? []);
  if (days.has(weekday)) {
    if (days.size > 1) days.delete(weekday);
  } else days.add(weekday);
  return { ...rec, weekdays: [...days].sort((a, b) => a - b) };
}
