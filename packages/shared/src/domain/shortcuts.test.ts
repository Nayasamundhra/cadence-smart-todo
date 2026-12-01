import { describe, expect, it } from 'vitest';
import { nextWeekday, shortcutDate, weekdayOnOrAfter } from './shortcuts';

// 2026-12-01 is a Tuesday.
describe('shortcutDate', () => {
  it.each([
    ['today', '2026-12-01', 1, '2026-12-01'],
    ['tomorrow', '2026-12-01', 1, '2026-12-02'],
    ['tomorrow across a year end', '2026-12-31', 1, '2027-01-01'],
    ['this weekend from a Tuesday', '2026-12-01', 1, '2026-12-05'],
    ['this weekend from a Friday', '2026-12-04', 1, '2026-12-05'],
    ['this weekend from a Saturday is today', '2026-12-05', 1, '2026-12-05'],
    ['this weekend from a Sunday is today', '2026-12-06', 1, '2026-12-06'],
    ['this weekend from a Monday', '2026-12-07', 0, '2026-12-12'],
    ['next week, Monday start, from a Tuesday', '2026-12-01', 1, '2026-12-07'],
    ['next week, Monday start, from a Sunday', '2026-12-06', 1, '2026-12-07'],
    ['next week, Monday start, from a Monday', '2026-11-30', 1, '2026-12-07'],
    ['next week, Sunday start, from a Tuesday', '2026-12-01', 0, '2026-12-06'],
    ['next week, Sunday start, from a Sunday', '2026-12-06', 0, '2026-12-13'],
    ['next week, Saturday start, from a Tuesday', '2026-12-01', 6, '2026-12-05'],
    ['next week, Saturday start, from a Saturday', '2026-12-05', 6, '2026-12-12'],
  ] as const)('%s', (name, today, weekStart, expected) => {
    const shortcut = name.startsWith('today')
      ? 'today'
      : name.startsWith('tomorrow')
        ? 'tomorrow'
        : name.startsWith('this weekend')
          ? 'this_weekend'
          : 'next_week';
    expect(shortcutDate(shortcut, today, weekStart)).toBe(expected);
  });
});

describe('weekday helpers', () => {
  it('nextWeekday is strictly after today', () => {
    expect(nextWeekday('2026-12-01', 5)).toBe('2026-12-04'); // Tuesday -> Friday
    expect(nextWeekday('2026-12-04', 5)).toBe('2026-12-11'); // Friday -> next Friday
    expect(nextWeekday('2026-12-01', 1)).toBe('2026-12-07');
  });
  it('weekdayOnOrAfter includes today', () => {
    expect(weekdayOnOrAfter('2026-12-04', 5)).toBe('2026-12-04');
    expect(weekdayOnOrAfter('2026-12-05', 5)).toBe('2026-12-11');
    expect(weekdayOnOrAfter('2026-12-01', 2)).toBe('2026-12-01');
  });
});
