import { buildRRule, type Recurrence } from '@cadence/shared';
import {
  defaultCustom,
  matchPreset,
  presetRule,
  PRESETS,
  summarize,
  toggleWeekday,
  withFreq,
} from './recurrenceChoice';

describe('recurrence presets', () => {
  it('has the rule each preset stands for', () => {
    expect(presetRule('none')).toBeNull();
    expect(presetRule('daily')).toBe('FREQ=DAILY');
    expect(presetRule('weekdays')).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(presetRule('weekly')).toBe('FREQ=WEEKLY');
    expect(presetRule('monthly')).toBe('FREQ=MONTHLY');
    expect(presetRule('yearly')).toBe('FREQ=YEARLY');
    expect(PRESETS).toHaveLength(6);
  });

  it('recognises a stored rule as a preset, none or custom', () => {
    expect(matchPreset(null)).toBe('none');
    expect(matchPreset({ rrule: 'FREQ=DAILY', mode: 'schedule' })).toBe('daily');
    expect(matchPreset({ rrule: 'FREQ=DAILY', mode: 'completion' })).toBe('daily');
    expect(matchPreset({ rrule: 'FREQ=WEEKLY;BYDAY=MO,TH', mode: 'schedule' })).toBe('custom');
    expect(matchPreset({ rrule: 'FREQ=DAILY;INTERVAL=2', mode: 'schedule' })).toBe('custom');
  });

  it('summarises in plain language', () => {
    expect(summarize(null)).toBe("Doesn't repeat");
    expect(summarize({ rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH', mode: 'schedule' })).toBe(
      'Every 2 weeks on Mon, Thu',
    );
    expect(summarize({ rrule: 'FREQ=DAILY;INTERVAL=3', mode: 'completion' })).toBe(
      'Every 3 days after completion',
    );
  });
});

describe('custom builder state', () => {
  it('starts weekly on the due date weekday, or from the stored rule', () => {
    expect(defaultCustom('2026-12-04', null)).toEqual({
      freq: 'weekly',
      interval: 1,
      weekdays: [5],
      end: { kind: 'never' },
    });
    expect(defaultCustom(null, null).weekdays).toBeUndefined();
    expect(
      defaultCustom('2026-12-04', { rrule: 'FREQ=DAILY;INTERVAL=2', mode: 'schedule' }),
    ).toMatchObject({ freq: 'daily', interval: 2 });
  });

  it('switching frequency keeps the interval and end, and resets what no longer applies', () => {
    const weekly = {
      freq: 'weekly' as const,
      interval: 2,
      weekdays: [1, 4],
      end: { kind: 'count' as const, count: 5 },
    };
    expect(withFreq(weekly, 'daily', null)).toEqual({
      freq: 'daily',
      interval: 2,
      end: { kind: 'count', count: 5 },
    });
    expect(withFreq(weekly, 'monthly', null)).toEqual({
      freq: 'monthly',
      interval: 2,
      monthly: undefined,
      end: { kind: 'count', count: 5 },
    });
    expect(
      withFreq({ freq: 'daily', interval: 1, end: { kind: 'never' } }, 'weekly', '2026-12-04')
        .weekdays,
    ).toEqual([5]);
  });

  it('toggles weekdays but never leaves none', () => {
    let rec: Recurrence = {
      freq: 'weekly',
      interval: 1,
      weekdays: [1],
      end: { kind: 'never' },
    };
    rec = toggleWeekday(rec, 4);
    expect(rec.weekdays).toEqual([1, 4]);
    rec = toggleWeekday(rec, 1);
    expect(rec.weekdays).toEqual([4]);
    expect(toggleWeekday(rec, 4).weekdays).toEqual([4]);
    expect(buildRRule(toggleWeekday(rec, 2))).toBe('FREQ=WEEKLY;BYDAY=TU,TH');
  });
});
