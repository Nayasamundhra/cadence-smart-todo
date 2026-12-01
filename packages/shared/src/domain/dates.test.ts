import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  compareDays,
  diffDays,
  isDateString,
  isoWeekday,
  minutesOfDay,
  normalizeTime,
  startOfWeek,
} from './dates';

describe('dates', () => {
  it('validates calendar days', () => {
    expect(isDateString('2026-12-01')).toBe(true);
    expect(isDateString('2028-02-29')).toBe(true);
    expect(isDateString('2026-02-29')).toBe(false);
    expect(isDateString('2026-13-01')).toBe(false);
    expect(isDateString('2026-1-1')).toBe(false);
    expect(isDateString('')).toBe(false);
  });

  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09'); // a US DST day has no effect on calendar days
  });

  it('adds months, clamping to the end of a short month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-12-15', 12)).toBe('2027-12-15');
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15');
  });

  it('measures and compares days', () => {
    expect(diffDays('2026-12-01', '2026-12-08')).toBe(7);
    expect(diffDays('2026-12-08', '2026-12-01')).toBe(-7);
    expect(diffDays('2026-12-01', '2026-12-01')).toBe(0);
    expect(compareDays('2026-12-01', '2026-12-02')).toBe(-1);
    expect(compareDays('2026-12-02', '2026-12-01')).toBe(1);
    expect(compareDays('2026-12-01', '2026-12-01')).toBe(0);
  });

  it('gives ISO weekdays (Monday = 1, Sunday = 7)', () => {
    expect(isoWeekday('2026-12-01')).toBe(2); // Tuesday
    expect(isoWeekday('2026-12-06')).toBe(7); // Sunday
    expect(isoWeekday('2026-12-07')).toBe(1); // Monday
  });

  it.each([
    ['Monday start, on a Wednesday', '2026-12-02', 1, '2026-11-30'],
    ['Monday start, on the Monday', '2026-11-30', 1, '2026-11-30'],
    ['Monday start, on a Sunday', '2026-12-06', 1, '2026-11-30'],
    ['Sunday start, on a Wednesday', '2026-12-02', 0, '2026-11-29'],
    ['Sunday start, on the Sunday', '2026-11-29', 0, '2026-11-29'],
    ['Saturday start, on a Friday', '2026-12-04', 6, '2026-11-28'],
    ['Saturday start, on the Saturday', '2026-12-05', 6, '2026-12-05'],
  ] as const)('start of week: %s', (_name, day, weekStart, expected) => {
    expect(startOfWeek(day, weekStart)).toBe(expected);
  });

  it('normalises and reads times', () => {
    expect(normalizeTime('09:30')).toBe('09:30');
    expect(normalizeTime('09:30:00')).toBe('09:30');
    expect(normalizeTime('24:00')).toBeNull();
    expect(normalizeTime('9:30')).toBeNull();
    expect(minutesOfDay('01:30')).toBe(90);
    expect(() => minutesOfDay('nope')).toThrow(RangeError);
  });
});
