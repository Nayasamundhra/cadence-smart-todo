import { describe, expect, it } from 'vitest';
import { dueAtFor, localNowAt, remindAtFor } from './instants';

describe('dueAtFor', () => {
  it('is null without a due date', () => {
    expect(dueAtFor(null, '09:00', 'UTC')).toBeNull();
    expect(dueAtFor(null, null, 'UTC')).toBeNull();
  });

  it.each([
    ['UTC', '2026-12-01', '17:00', '2026-12-01T17:00:00.000Z'],
    ['Asia/Kolkata (UTC+5:30, no DST)', '2026-12-01', '17:00', '2026-12-01T11:30:00.000Z'],
    ['America/New_York in winter (UTC-5)', '2026-12-01', '17:00', '2026-12-01T22:00:00.000Z'],
    ['America/New_York in summer (UTC-4)', '2026-06-12', '17:00', '2026-06-12T21:00:00.000Z'],
    ['Europe/London in winter (UTC+0)', '2026-12-01', '17:00', '2026-12-01T17:00:00.000Z'],
    ['Europe/London in summer (UTC+1)', '2026-06-12', '17:00', '2026-06-12T16:00:00.000Z'],
    ['Australia/Sydney in December (UTC+11)', '2026-12-01', '09:00', '2026-11-30T22:00:00.000Z'],
  ])('%s', (tz, date, time, expected) => {
    expect(dueAtFor(date, time, tz.split(' ')[0]!)).toBe(expected);
  });

  it('accepts a time with seconds', () => {
    expect(dueAtFor('2026-12-01', '17:00:00', 'UTC')).toBe('2026-12-01T17:00:00.000Z');
  });

  it('uses the end of the day when there is no time', () => {
    expect(dueAtFor('2026-12-01', null, 'UTC')).toBe('2026-12-01T23:59:00.000Z');
    expect(dueAtFor('2026-12-01', null, 'Asia/Kolkata')).toBe('2026-12-01T18:29:00.000Z');
  });

  describe('daylight-saving boundaries', () => {
    it('is unaffected by a transition elsewhere in the day', () => {
      // US clocks go forward on 8 Mar 2026 at 02:00. 09:00 that day is already EDT (UTC-4).
      expect(dueAtFor('2026-03-08', '09:00', 'America/New_York')).toBe('2026-03-08T13:00:00.000Z');
      // The day before is still EST (UTC-5).
      expect(dueAtFor('2026-03-07', '09:00', 'America/New_York')).toBe('2026-03-07T14:00:00.000Z');
    });

    it('keeps the wall-clock time across a transition', () => {
      const before = new Date(dueAtFor('2026-11-01', '09:00', 'America/New_York')!);
      const after = new Date(dueAtFor('2026-11-02', '09:00', 'America/New_York')!);
      expect(before.toISOString()).toBe('2026-11-01T14:00:00.000Z'); // EST after the clocks went back
      expect(after.toISOString()).toBe('2026-11-02T14:00:00.000Z');
      // 24 h on the calendar is 25 h of elapsed time across the fall-back night, not across these two mornings.
      expect(after.getTime() - before.getTime()).toBe(24 * 3_600_000);
    });

    it('moves a time inside the spring-forward gap forward by the gap (02:30 becomes 03:30 EDT)', () => {
      // 02:30 on 8 Mar 2026 does not exist in New York; 03:30 EDT is 07:30Z.
      expect(dueAtFor('2026-03-08', '02:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z');
      expect(dueAtFor('2026-03-08', '02:00', 'America/New_York')).toBe('2026-03-08T07:00:00.000Z');
      // London, 29 Mar 2026: 01:30 does not exist; 02:30 BST is 01:30Z.
      expect(dueAtFor('2026-03-29', '01:30', 'Europe/London')).toBe('2026-03-29T01:30:00.000Z');
    });

    it('takes the first occurrence of a time that happens twice on the fall-back night', () => {
      // 01:30 on 1 Nov 2026 happens twice in New York; the first is EDT (05:30Z).
      expect(dueAtFor('2026-11-01', '01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z');
      // London, 25 Oct 2026: the first 01:30 is BST (00:30Z).
      expect(dueAtFor('2026-10-25', '01:30', 'Europe/London')).toBe('2026-10-25T00:30:00.000Z');
    });

    it('leaves the times just outside the gap and the overlap alone', () => {
      expect(dueAtFor('2026-03-08', '01:59', 'America/New_York')).toBe('2026-03-08T06:59:00.000Z');
      expect(dueAtFor('2026-03-08', '03:00', 'America/New_York')).toBe('2026-03-08T07:00:00.000Z');
      expect(dueAtFor('2026-11-01', '00:59', 'America/New_York')).toBe('2026-11-01T04:59:00.000Z');
      expect(dueAtFor('2026-11-01', '02:00', 'America/New_York')).toBe('2026-11-01T07:00:00.000Z');
    });

    it('handles the European transitions', () => {
      expect(dueAtFor('2026-03-29', '12:00', 'Europe/London')).toBe('2026-03-29T11:00:00.000Z'); // BST from 29 Mar
      expect(dueAtFor('2026-10-25', '12:00', 'Europe/London')).toBe('2026-10-25T12:00:00.000Z'); // GMT from 25 Oct
    });
  });
});

describe('remindAtFor', () => {
  it('subtracts the offset in minutes', () => {
    expect(remindAtFor('2026-12-01T17:00:00.000Z', 0)).toBe('2026-12-01T17:00:00.000Z');
    expect(remindAtFor('2026-12-01T17:00:00.000Z', 15)).toBe('2026-12-01T16:45:00.000Z');
    expect(remindAtFor('2026-12-01T17:00:00.000Z', 1440)).toBe('2026-11-30T17:00:00.000Z');
  });
});

describe('localNowAt', () => {
  it('gives the local day and time in a zone', () => {
    const instant = new Date('2026-12-01T22:30:00Z');
    expect(localNowAt(instant, 'UTC')).toEqual({ date: '2026-12-01', time: '22:30' });
    expect(localNowAt(instant, 'Asia/Kolkata')).toEqual({ date: '2026-12-02', time: '04:00' });
    expect(localNowAt(instant, 'America/Los_Angeles')).toEqual({
      date: '2026-12-01',
      time: '14:30',
    });
  });
});
