import { describe, expect, it } from 'vitest';
import { monthGrid, monthTitle, shiftMonth, weekdayInitials } from './calendarGrid';

describe('monthGrid', () => {
  it('December 2026 with a Monday start: 5 whole weeks from Mon 30 Nov to Sun 3 Jan', () => {
    const g = monthGrid(2026, 12, 1);
    expect(g).toHaveLength(5);
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g[0]![0]).toEqual({ date: '2026-11-30', inMonth: false });
    expect(g[0]![1]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(g[4]![6]).toEqual({ date: '2027-01-03', inMonth: false });
  });

  it('a Sunday start shifts the first row', () => {
    const g = monthGrid(2026, 12, 0);
    expect(g[0]![0]!.date).toBe('2026-11-29');
    expect(g[0]![2]!.date).toBe('2026-12-01');
  });

  it('a Saturday start', () => {
    expect(monthGrid(2026, 12, 6)[0]![0]!.date).toBe('2026-11-28');
  });

  it('February 2027 (28 days, starts on a Monday) is exactly 4 weeks with a Monday start', () => {
    const g = monthGrid(2027, 2, 1);
    expect(g).toHaveLength(4);
    expect(g.flat().every((d) => d.inMonth)).toBe(true);
  });

  it('a month can need 6 rows', () => {
    expect(monthGrid(2026, 8, 1)).toHaveLength(6); // 1 Aug 2026 is a Saturday, 31 days
  });

  it('handles leap years', () => {
    const days = monthGrid(2028, 2, 1)
      .flat()
      .filter((d) => d.inMonth);
    expect(days).toHaveLength(29);
  });

  it('every day appears once and in order', () => {
    const all = monthGrid(2026, 12, 1)
      .flat()
      .map((d) => d.date);
    expect([...all].sort()).toEqual(all);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('weekday initials, titles and month shifting', () => {
  it('orders initials from the week start', () => {
    expect(weekdayInitials(1)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect(weekdayInitials(0)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(weekdayInitials(6)).toEqual(['S', 'S', 'M', 'T', 'W', 'T', 'F']);
  });
  it('titles a month', () => expect(monthTitle(2026, 12)).toBe('December 2026'));
  it('shifts across year ends', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month1: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month1: 12 });
    expect(shiftMonth(2026, 6, 0)).toEqual({ year: 2026, month1: 6 });
    expect(shiftMonth(2026, 11, 14)).toEqual({ year: 2028, month1: 1 });
  });
});
