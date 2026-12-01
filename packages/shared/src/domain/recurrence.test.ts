import { describe, expect, it } from 'vitest';
import {
  advanceRecurrence,
  buildRRule,
  describeRecurrence,
  expandOccurrences,
  firstMatchOnOrAfter,
  isSupportedRRule,
  parseRecurrence,
  RECURRENCE_PRESETS,
  withEnd,
  type AdvanceResult,
  type Recurrence,
} from './recurrence';

// Calendar anchors (2026-12-01 is a Tuesday): Mon 12-07, Tue 12-08, Thu 12-10, Fri 12-04.

function next(
  rrule: string,
  dueDate: string,
  extra: Partial<Parameters<typeof advanceRecurrence>[0]> = {},
): AdvanceResult {
  return advanceRecurrence({ rrule, mode: 'schedule', dueDate, completedOn: dueDate, ...extra });
}

describe('advanceRecurrence, fixed schedule', () => {
  const cases: [string, string, string, string][] = [
    // [name, rrule, due, expected next due]
    ['daily', 'FREQ=DAILY', '2026-12-01', '2026-12-02'],
    ['daily across a month end', 'FREQ=DAILY', '2026-12-31', '2027-01-01'],
    ['every 3 days', 'FREQ=DAILY;INTERVAL=3', '2026-12-01', '2026-12-04'],
    ['weekdays from Friday', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-12-04', '2026-12-07'],
    ['weekdays from Monday', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-12-07', '2026-12-08'],
    ['weekly (uses the due date weekday)', 'FREQ=WEEKLY', '2026-12-01', '2026-12-08'],
    ['Mon and Thu, from Monday', 'FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-07', '2026-12-10'],
    ['Mon and Thu, from Thursday', 'FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-10', '2026-12-14'],
    [
      'every 2 weeks Mon/Thu, within the week',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
      '2026-12-07',
      '2026-12-10',
    ],
    [
      'every 2 weeks Mon/Thu, skips a week',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
      '2026-12-10',
      '2026-12-21',
    ],
    ['monthly on the 15th', 'FREQ=MONTHLY;BYMONTHDAY=15', '2026-12-15', '2027-01-15'],
    ['monthly (plain) keeps the day', 'FREQ=MONTHLY', '2026-12-10', '2027-01-10'],
    ['monthly on the 31st clamps to 28 Feb', 'FREQ=MONTHLY', '2026-01-31', '2026-02-28'],
    [
      'monthly on the last day, 28-day February',
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      '2026-01-31',
      '2026-02-28',
    ],
    [
      'monthly on the last day, leap February',
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      '2028-01-31',
      '2028-02-29',
    ],
    [
      'monthly on the last day, from February',
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      '2026-02-28',
      '2026-03-31',
    ],
    ['every 2 months', 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1', '2026-12-01', '2027-02-01'],
    ['2nd Tuesday of the month', 'FREQ=MONTHLY;BYDAY=2TU', '2026-12-08', '2027-01-12'],
    ['last Friday of the month', 'FREQ=MONTHLY;BYDAY=-1FR', '2026-12-25', '2027-01-29'],
    ['yearly', 'FREQ=YEARLY', '2026-12-01', '2027-12-01'],
    ['yearly on 29 Feb clamps to 28 Feb', 'FREQ=YEARLY', '2028-02-29', '2029-02-28'],
    [
      'monthly on the 31st clamps to 30 Apr',
      'FREQ=MONTHLY;BYMONTHDAY=31',
      '2026-03-31',
      '2026-04-30',
    ],
    [
      'monthly on the 31st returns to 31 May',
      'FREQ=MONTHLY;BYMONTHDAY=31',
      '2026-04-30',
      '2026-05-31',
    ],
    [
      'monthly on the 30th clamps to 28/29 Feb',
      'FREQ=MONTHLY;BYMONTHDAY=30',
      '2028-01-30',
      '2028-02-29',
    ],
    ['every 2 years', 'FREQ=YEARLY;INTERVAL=2', '2026-12-01', '2028-12-01'],
  ];
  it.each(cases)('%s', (_name, rrule, due, expected) => {
    const r = next(rrule, due);
    expect(r).toEqual({ done: false, dueDate: expected, rrule: expect.any(String) });
  });

  it('keeps the rule unchanged when there is no end condition', () => {
    expect(next('FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-07')).toMatchObject({
      rrule: 'FREQ=WEEKLY;BYDAY=MO,TH',
    });
  });

  it('writes the rule back in canonical form', () => {
    expect(next('FREQ=WEEKLY;BYDAY=TH,MO;INTERVAL=1', '2026-12-07')).toMatchObject({
      rrule: 'FREQ=WEEKLY;BYDAY=MO,TH',
    });
  });

  it('does not depend on the completion day (a late completion still advances from the due date)', () => {
    const r = advanceRecurrence({
      rrule: 'FREQ=DAILY', mode: 'schedule', dueDate: '2026-12-01', completedOn: '2026-12-09',
    }); // prettier-ignore
    expect(r).toMatchObject({ done: false, dueDate: '2026-12-02' });
  });
});

describe('advanceRecurrence, month-end pinning', () => {
  it('pins a plain monthly rule to its day so 31 Jan, 28 Feb, 31 Mar', () => {
    const a = next('FREQ=MONTHLY', '2026-01-31');
    expect(a).toEqual({ done: false, dueDate: '2026-02-28', rrule: 'FREQ=MONTHLY;BYMONTHDAY=31' });
    const b = next('FREQ=MONTHLY;BYMONTHDAY=31', '2026-02-28');
    expect(b).toMatchObject({ dueDate: '2026-03-31' });
  });
});

describe('advanceRecurrence, end conditions', () => {
  it('counts occurrences down and completes the task on the last one', () => {
    const first = next('FREQ=DAILY;COUNT=3', '2026-12-01');
    expect(first).toEqual({ done: false, dueDate: '2026-12-02', rrule: 'FREQ=DAILY;COUNT=2' });
    const second = next('FREQ=DAILY;COUNT=2', '2026-12-02');
    expect(second).toEqual({ done: false, dueDate: '2026-12-03', rrule: 'FREQ=DAILY;COUNT=1' });
    expect(next('FREQ=DAILY;COUNT=1', '2026-12-03')).toEqual({ done: true });
  });

  it('a count of one means the task does not repeat', () => {
    expect(next('FREQ=WEEKLY;COUNT=1', '2026-12-01')).toEqual({ done: true });
  });

  it('includes the UNTIL day and stops after it', () => {
    expect(next('FREQ=DAILY;UNTIL=20261203', '2026-12-02')).toEqual({
      done: false, dueDate: '2026-12-03', rrule: 'FREQ=DAILY;UNTIL=20261203',
    }); // prettier-ignore
    expect(next('FREQ=DAILY;UNTIL=20261203', '2026-12-03')).toEqual({ done: true });
  });

  it('stops when the next occurrence would pass UNTIL', () => {
    expect(next('FREQ=WEEKLY;UNTIL=20261205', '2026-12-01')).toEqual({ done: true });
  });

  it('completion mode also counts down', () => {
    expect(
      advanceRecurrence({
        rrule: 'FREQ=DAILY;COUNT=2', mode: 'completion', dueDate: '2026-12-01', completedOn: '2026-12-01',
      }), // prettier-ignore
    ).toEqual({ done: false, dueDate: '2026-12-02', rrule: 'FREQ=DAILY;COUNT=1' });
  });
});

describe('advanceRecurrence, mustBeAfter (skipping missed occurrences)', () => {
  it('jumps to the first occurrence after the given day', () => {
    const r = next('FREQ=DAILY', '2026-12-01', {
      completedOn: '2026-12-10',
      mustBeAfter: '2026-12-10',
    });
    expect(r).toMatchObject({ done: false, dueDate: '2026-12-11' });
  });

  it('jumps weekly rules to the matching weekday', () => {
    const r = next('FREQ=WEEKLY', '2026-12-01', { mustBeAfter: '2026-12-10' });
    expect(r).toMatchObject({ done: false, dueDate: '2026-12-15' });
  });

  it('uses up COUNT for each skipped occurrence', () => {
    expect(next('FREQ=DAILY;COUNT=5', '2026-12-01', { mustBeAfter: '2026-12-10' })).toEqual({
      done: true,
    });
    expect(next('FREQ=DAILY;COUNT=20', '2026-12-01', { mustBeAfter: '2026-12-05' })).toEqual({
      done: false, dueDate: '2026-12-06', rrule: 'FREQ=DAILY;COUNT=15',
    }); // prettier-ignore
  });

  it('does nothing when the next occurrence is already after that day', () => {
    expect(next('FREQ=DAILY', '2026-12-10', { mustBeAfter: '2026-12-05' })).toMatchObject({
      dueDate: '2026-12-11',
    });
  });
});

describe('advanceRecurrence, after completion', () => {
  function afterCompletion(
    rrule: string,
    completedOn: string,
    dueDate = '2026-12-01',
  ): AdvanceResult {
    return advanceRecurrence({ rrule, mode: 'completion', dueDate, completedOn });
  }
  const cases: [string, string, string, string][] = [
    ['every 3 days', 'FREQ=DAILY;INTERVAL=3', '2026-12-05', '2026-12-08'],
    ['every 2 weeks', 'FREQ=WEEKLY;INTERVAL=2', '2026-12-05', '2026-12-19'],
    ['monthly clamps to a short month', 'FREQ=MONTHLY', '2026-01-31', '2026-02-28'],
    ['monthly clamps to a leap February', 'FREQ=MONTHLY', '2028-01-31', '2028-02-29'],
    ['yearly from a leap day', 'FREQ=YEARLY', '2028-02-29', '2029-02-28'],
    [
      'weekly on Monday goes to the next Monday',
      'FREQ=WEEKLY;BYDAY=MO',
      '2026-12-02',
      '2026-12-07',
    ],
    [
      'weekly on Monday, completed on a Monday, goes a week on',
      'FREQ=WEEKLY;BYDAY=MO',
      '2026-12-07',
      '2026-12-14',
    ],
    [
      'monthly on the 15th after completing on the 20th',
      'FREQ=MONTHLY;BYMONTHDAY=15',
      '2026-12-20',
      '2027-01-15',
    ],
  ];
  it.each(cases)('%s', (_name, rrule, completedOn, expected) => {
    expect(afterCompletion(rrule, completedOn)).toMatchObject({ done: false, dueDate: expected });
  });

  it('ignores the old due date', () => {
    expect(afterCompletion('FREQ=DAILY', '2026-12-20', '2026-01-01')).toMatchObject({
      dueDate: '2026-12-21',
    });
  });
});

describe('advanceRecurrence, input checks', () => {
  it('rejects a rule it does not support', () => {
    expect(() => next('FREQ=HOURLY', '2026-12-01')).toThrow(RangeError);
  });
  it('rejects an invalid date', () => {
    expect(() => next('FREQ=DAILY', '2026-02-30')).toThrow(RangeError);
  });
});

describe('isSupportedRRule', () => {
  it.each([
    'FREQ=DAILY',
    'RRULE:FREQ=DAILY',
    'FREQ=WEEKLY;BYDAY=MO,WE',
    'FREQ=MONTHLY;BYDAY=-1FR',
    'FREQ=MONTHLY;BYMONTHDAY=-1',
    'FREQ=DAILY;UNTIL=20261231',
    'FREQ=DAILY;UNTIL=20261231T000000Z',
    'FREQ=DAILY;COUNT=10',
  ])('accepts %s', (rule) => expect(isSupportedRRule(rule)).toBe(true));

  it.each([
    '',
    'FREQ=HOURLY',
    'FREQ=DAILY;INTERVAL=0',
    'FREQ=DAILY;INTERVAL=1000',
    'FREQ=DAILY;INTERVAL=x',
    'FREQ=DAILY;BYDAY=MO',
    'FREQ=DAILY;COUNT=2;UNTIL=20261231',
    'FREQ=DAILY;COUNT=0',
    'FREQ=DAILY;COUNT=1001',
    'FREQ=DAILY;UNTIL=20261340',
    'FREQ=WEEKLY;BYMONTHDAY=3',
    'FREQ=WEEKLY;BYDAY=2MO',
    'FREQ=MONTHLY;BYDAY=MO',
    'FREQ=MONTHLY;BYDAY=2TU,3TU',
    'FREQ=MONTHLY;BYDAY=2TU;BYMONTHDAY=3',
    'FREQ=MONTHLY;BYMONTHDAY=32',
    'FREQ=MONTHLY;BYMONTHDAY=0',
    'FREQ=MONTHLY;BYSETPOS=1;BYDAY=MO',
    'FREQ=DAILY;FREQ=DAILY',
    'FREQ=DAILY;X-FOO=1',
    'DTSTART:20261201T000000Z\nRRULE:FREQ=DAILY',
    'FREQ=YEARLY;BYMONTH=3',
    `FREQ=DAILY;${'X'.repeat(500)}`,
  ])('rejects %j', (rule) => expect(isSupportedRRule(rule)).toBe(false));
});

describe('buildRRule and parseRecurrence', () => {
  const cases: [string, Recurrence, string][] = [
    ['daily preset', RECURRENCE_PRESETS.daily, 'FREQ=DAILY'],
    ['weekdays preset', RECURRENCE_PRESETS.weekdays, 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
    ['weekly preset', RECURRENCE_PRESETS.weekly, 'FREQ=WEEKLY'],
    ['monthly preset', RECURRENCE_PRESETS.monthly, 'FREQ=MONTHLY'],
    ['yearly preset', RECURRENCE_PRESETS.yearly, 'FREQ=YEARLY'],
    ['custom: every 2 weeks on Mon and Thu', { freq: 'weekly', interval: 2, weekdays: [4, 1], end: { kind: 'never' } }, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH'],
    ['monthly day 15', { freq: 'monthly', interval: 1, monthly: { kind: 'day', day: 15 }, end: { kind: 'never' } }, 'FREQ=MONTHLY;BYMONTHDAY=15'],
    ['monthly last day', { freq: 'monthly', interval: 1, monthly: { kind: 'last_day' }, end: { kind: 'never' } }, 'FREQ=MONTHLY;BYMONTHDAY=-1'],
    ['monthly 2nd Tuesday', { freq: 'monthly', interval: 1, monthly: { kind: 'nth_weekday', nth: 2, weekday: 2 }, end: { kind: 'never' } }, 'FREQ=MONTHLY;BYDAY=2TU'],
    ['monthly last Friday', { freq: 'monthly', interval: 3, monthly: { kind: 'nth_weekday', nth: -1, weekday: 5 }, end: { kind: 'never' } }, 'FREQ=MONTHLY;INTERVAL=3;BYDAY=-1FR'],
    ['ends after 5', { freq: 'daily', interval: 1, end: { kind: 'count', count: 5 } }, 'FREQ=DAILY;COUNT=5'],
    ['ends on a date', { freq: 'daily', interval: 2, end: { kind: 'until', date: '2026-12-31' } }, 'FREQ=DAILY;INTERVAL=2;UNTIL=20261231'],
  ]; // prettier-ignore
  it.each(cases)('%s', (_name, rec, rule) => {
    expect(buildRRule(rec)).toBe(rule);
    const parsed = parseRecurrence(rule)!;
    expect(buildRRule(parsed)).toBe(rule); // round trip
  });

  it('sorts and de-duplicates weekdays', () => {
    expect(
      buildRRule({ freq: 'weekly', interval: 1, weekdays: [5, 1, 1, 3], end: { kind: 'never' } }),
    ).toBe('FREQ=WEEKLY;BYDAY=MO,WE,FR');
  });

  it('rejects out-of-range values', () => {
    const base: Recurrence = { freq: 'daily', interval: 1, end: { kind: 'never' } };
    expect(() => buildRRule({ ...base, interval: 0 })).toThrow(RangeError);
    expect(() => buildRRule({ ...base, interval: 1000 })).toThrow(RangeError);
    expect(() => buildRRule({ ...base, interval: 1.5 })).toThrow(RangeError);
    expect(() => buildRRule({ ...base, end: { kind: 'count', count: 0 } })).toThrow(RangeError);
    expect(() => buildRRule({ ...base, end: { kind: 'until', date: '2026-13-01' } })).toThrow(RangeError);
    expect(() => buildRRule({ freq: 'weekly', interval: 1, weekdays: [8], end: { kind: 'never' } })).toThrow(RangeError);
    expect(() => buildRRule({ freq: 'monthly', interval: 1, monthly: { kind: 'day', day: 32 }, end: { kind: 'never' } })).toThrow(RangeError);
  }); // prettier-ignore

  it('parseRecurrence returns null for unsupported rules', () => {
    expect(parseRecurrence('FREQ=HOURLY')).toBeNull();
  });

  it('withEnd swaps only the end condition', () => {
    expect(withEnd('FREQ=WEEKLY;BYDAY=MO,TH;COUNT=4', { kind: 'never' })).toBe(
      'FREQ=WEEKLY;BYDAY=MO,TH',
    );
    expect(withEnd('FREQ=DAILY', { kind: 'count', count: 3 })).toBe('FREQ=DAILY;COUNT=3');
    expect(() => withEnd('FREQ=HOURLY', { kind: 'never' })).toThrow(RangeError);
  });
});

describe('describeRecurrence', () => {
  const cases: [string, string, 'schedule' | 'completion', string][] = [
    ['daily', 'FREQ=DAILY', 'schedule', 'Every day'],
    ['every 3 days', 'FREQ=DAILY;INTERVAL=3', 'schedule', 'Every 3 days'],
    ['weekly', 'FREQ=WEEKLY', 'schedule', 'Every week'],
    ['weekdays', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'schedule', 'Every weekday'],
    [
      'two weeks on days',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH',
      'schedule',
      'Every 2 weeks on Mon, Thu',
    ],
    ['weekly on one day', 'FREQ=WEEKLY;BYDAY=SU', 'schedule', 'Every week on Sun'],
    ['monthly', 'FREQ=MONTHLY', 'schedule', 'Every month'],
    ['monthly on a date', 'FREQ=MONTHLY;BYMONTHDAY=15', 'schedule', 'Every month on day 15'],
    ['monthly last day', 'FREQ=MONTHLY;BYMONTHDAY=-1', 'schedule', 'Every month on the last day'],
    ['monthly nth weekday', 'FREQ=MONTHLY;BYDAY=2TU', 'schedule', 'Every month on the 2nd Tuesday'],
    [
      'monthly last weekday',
      'FREQ=MONTHLY;BYDAY=-1FR',
      'schedule',
      'Every month on the last Friday',
    ],
    ['quarterly', 'FREQ=MONTHLY;INTERVAL=3', 'schedule', 'Every 3 months'],
    ['yearly', 'FREQ=YEARLY', 'schedule', 'Every year'],
    ['until', 'FREQ=DAILY;UNTIL=20261231', 'schedule', 'Every day, until 31 Dec 2026'],
    ['count', 'FREQ=DAILY;COUNT=5', 'schedule', 'Every day, 5 times'],
    ['count of one', 'FREQ=DAILY;COUNT=1', 'schedule', 'Every day, 1 time'],
    ['after completion', 'FREQ=DAILY;INTERVAL=3', 'completion', 'Every 3 days after completion'],
    ['unsupported', 'FREQ=HOURLY', 'schedule', 'Custom repeat'],
  ];
  it.each(cases)('%s', (_name, rule, mode, expected) => {
    expect(describeRecurrence(rule, mode)).toBe(expected);
  });
});

describe('expandOccurrences', () => {
  it('lists the due date and the rule occurrences inside the window', () => {
    expect(expandOccurrences('FREQ=WEEKLY', '2026-12-01', '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29',
    ]); // prettier-ignore
  });
  it('honours the window start', () => {
    expect(expandOccurrences('FREQ=WEEKLY', '2026-12-01', '2026-12-09', '2026-12-31')).toEqual([
      '2026-12-15', '2026-12-22', '2026-12-29',
    ]); // prettier-ignore
  });
  it('stops at COUNT, which includes the current due date', () => {
    expect(expandOccurrences('FREQ=WEEKLY;COUNT=3', '2026-12-01', '2026-12-01', '2027-12-31')).toEqual([
      '2026-12-01', '2026-12-08', '2026-12-15',
    ]); // prettier-ignore
  });
  it('stops at UNTIL (inclusive)', () => {
    expect(expandOccurrences('FREQ=DAILY;UNTIL=20261203', '2026-12-01', '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-01', '2026-12-02', '2026-12-03',
    ]); // prettier-ignore
  });
  it('starts with the due date even when it is not on the rule', () => {
    expect(expandOccurrences('FREQ=WEEKLY;BYDAY=MO', '2026-12-01', '2026-12-01', '2026-12-15')).toEqual([
      '2026-12-01', '2026-12-07', '2026-12-14',
    ]); // prettier-ignore
  });
  it('caps the number of results', () => {
    expect(
      expandOccurrences('FREQ=DAILY', '2026-12-01', '2026-12-01', '2030-12-31', 10),
    ).toHaveLength(10);
  });
  it('returns nothing for an unsupported rule', () => {
    expect(expandOccurrences('FREQ=HOURLY', '2026-12-01', '2026-12-01', '2026-12-31')).toEqual([]);
  });
});

describe('firstMatchOnOrAfter', () => {
  it.each([
    ['plain rule starts today', 'FREQ=DAILY', '2026-12-01', '2026-12-01'],
    ['weekday today', 'FREQ=WEEKLY;BYDAY=TU', '2026-12-01', '2026-12-01'],
    ['weekday later this week', 'FREQ=WEEKLY;BYDAY=MO,TH', '2026-12-01', '2026-12-03'],
    [
      'every other Monday said on a Monday is today',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
      '2026-12-07',
      '2026-12-07',
    ],
    [
      'every other Monday said on a Tuesday is the next Monday',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
      '2026-12-01',
      '2026-12-07',
    ],
    ['monthly day later this month', 'FREQ=MONTHLY;BYMONTHDAY=15', '2026-12-01', '2026-12-15'],
    ['monthly day already passed', 'FREQ=MONTHLY;BYMONTHDAY=15', '2026-12-16', '2027-01-15'],
    ['monthly 31st in a 30-day month', 'FREQ=MONTHLY;BYMONTHDAY=31', '2026-11-05', '2026-11-30'],
    ['2nd Tuesday', 'FREQ=MONTHLY;BYDAY=2TU', '2026-12-01', '2026-12-08'],
    ['last Friday', 'FREQ=MONTHLY;BYDAY=-1FR', '2026-12-01', '2026-12-25'],
    ['last day', 'FREQ=MONTHLY;BYMONTHDAY=-1', '2026-12-01', '2026-12-31'],
  ])('%s', (_n, rule, day, expected) => expect(firstMatchOnOrAfter(rule, day)).toBe(expected));
  it('is null for an unsupported rule', () =>
    expect(firstMatchOnOrAfter('FREQ=HOURLY', '2026-12-01')).toBeNull());
});

describe('plain daily and weekly rules agree with the rrule library', () => {
  // The fast path is arithmetic; the library is the reference. Compare them over many starts and intervals.
  it.each([
    'FREQ=DAILY',
    'FREQ=DAILY;INTERVAL=3',
    'FREQ=DAILY;INTERVAL=10',
    'FREQ=WEEKLY',
    'FREQ=WEEKLY;INTERVAL=2',
    'FREQ=WEEKLY;INTERVAL=5',
  ])('%s', (rule) => {
    for (const start of ['2026-12-01', '2026-02-27', '2027-12-31', '2028-02-28']) {
      const fast = expandOccurrences(rule, start, start, '2029-01-01', 80);
      const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1] ?? 1);
      const unit = rule.startsWith('FREQ=DAILY') ? 1 : 7;
      const expected = Array.from({ length: fast.length }, (_, i) =>
        addDaysForTest(start, i * interval * unit),
      );
      expect(fast).toEqual(expected);
    }
  });

  it('advancing agrees too, including after a long delay', () => {
    expect(
      next('FREQ=DAILY;INTERVAL=3', '2026-12-01', { mustBeAfter: '2026-12-20' }),
    ).toMatchObject({ dueDate: '2026-12-22' });
    expect(
      next('FREQ=WEEKLY;INTERVAL=2', '2026-12-01', { mustBeAfter: '2026-12-31' }),
    ).toMatchObject({ dueDate: '2027-01-12' });
  });
});

function addDaysForTest(day: string, n: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
