import { describe, expect, it } from 'vitest';
import { dueLabel, dueLabelSpoken, formatDayHeader, formatDayShort } from './dueLabel';
import { isOpen, isOverdue, todayBucket, upcomingDay, type TaskDates } from './today';

const NOW = { date: '2026-12-01', time: '10:00' }; // a Tuesday

function task(over: Partial<TaskDates> = {}): TaskDates {
  return {
    due_date: null, due_time: null, planned_date: null,
    completed_at: null, archived_at: null, deleted_at: null,
    ...over,
  }; // prettier-ignore
}

describe('overdue', () => {
  const cases: [string, Partial<TaskDates>, boolean][] = [
    ['deadline yesterday', { due_date: '2026-11-30' }, true],
    ['deadline today, no time', { due_date: '2026-12-01' }, false],
    ['deadline today, time passed', { due_date: '2026-12-01', due_time: '09:59' }, true],
    ['deadline today, time is now', { due_date: '2026-12-01', due_time: '10:00' }, false],
    ['deadline today, time later', { due_date: '2026-12-01', due_time: '10:01' }, false],
    ['time with seconds', { due_date: '2026-12-01', due_time: '09:00:00' }, true],
    ['deadline tomorrow', { due_date: '2026-12-02' }, false],
    ['no deadline', {}, false],
    ['only planned in the past', { planned_date: '2026-11-30' }, false],
    [
      'completed with a past deadline',
      { due_date: '2026-11-30', completed_at: '2026-11-30T10:00:00Z' },
      false,
    ],
    [
      'archived with a past deadline',
      { due_date: '2026-11-30', archived_at: '2026-11-30T10:00:00Z' },
      false,
    ],
    [
      'deleted with a past deadline',
      { due_date: '2026-11-30', deleted_at: '2026-11-30T10:00:00Z' },
      false,
    ],
  ];
  it.each(cases)('%s', (_name, over, expected) => {
    expect(isOverdue(task(over), NOW)).toBe(expected);
  });
});

describe('todayBucket', () => {
  const cases: [string, Partial<TaskDates>, string][] = [
    ['planned today', { planned_date: '2026-12-01' }, 'today'],
    ['due today', { due_date: '2026-12-01' }, 'today'],
    ['due today later', { due_date: '2026-12-01', due_time: '17:00' }, 'today'],
    ['due today, time passed', { due_date: '2026-12-01', due_time: '08:00' }, 'overdue'],
    [
      'planned today, due tomorrow',
      { planned_date: '2026-12-01', due_date: '2026-12-02' },
      'today',
    ],
    [
      'planned today, deadline passed: the deadline wins',
      { planned_date: '2026-12-01', due_date: '2026-11-30' },
      'overdue',
    ],
    ['due yesterday', { due_date: '2026-11-30' }, 'overdue'],
    ['due tomorrow', { due_date: '2026-12-02' }, 'upcoming'],
    ['planned tomorrow', { planned_date: '2026-12-02' }, 'upcoming'],
    [
      'planned yesterday, due next week',
      { planned_date: '2026-11-30', due_date: '2026-12-08' },
      'upcoming',
    ],
    [
      'planned yesterday, nothing else: the plan slipped',
      { planned_date: '2026-11-30' },
      'overdue',
    ],
    ['no dates', {}, 'none'],
    ['completed', { due_date: '2026-12-01', completed_at: '2026-12-01T08:00:00Z' }, 'none'],
    ['archived', { due_date: '2026-12-01', archived_at: '2026-12-01T08:00:00Z' }, 'none'],
    ['deleted', { due_date: '2026-12-01', deleted_at: '2026-12-01T08:00:00Z' }, 'none'],
  ];
  it.each(cases)('%s', (_name, over, expected) => {
    expect(todayBucket(task(over), NOW)).toBe(expected);
  });

  it('isOpen follows completed, archived and deleted', () => {
    expect(isOpen(task())).toBe(true);
    expect(isOpen(task({ completed_at: 'x' }))).toBe(false);
    expect(isOpen(task({ archived_at: 'x' }))).toBe(false);
    expect(isOpen(task({ deleted_at: 'x' }))).toBe(false);
  });

  it('works across a year boundary', () => {
    const now = { date: '2026-12-31', time: '23:00' };
    expect(todayBucket(task({ due_date: '2027-01-01' }), now)).toBe('upcoming');
    expect(todayBucket(task({ due_date: '2026-12-30' }), now)).toBe('overdue');
  });
});

describe('upcomingDay', () => {
  it('prefers the planned day when it is sooner than the deadline', () => {
    expect(upcomingDay(task({ planned_date: '2026-12-02', due_date: '2026-12-08' }), NOW)).toBe(
      '2026-12-02',
    );
  });
  it('uses the deadline when the planned day has passed', () => {
    expect(upcomingDay(task({ planned_date: '2026-11-30', due_date: '2026-12-08' }), NOW)).toBe(
      '2026-12-08',
    );
  });
  it('is null with nothing after today', () => {
    expect(upcomingDay(task({ due_date: '2026-12-01' }), NOW)).toBeNull();
    expect(upcomingDay(task(), NOW)).toBeNull();
  });
});

describe('dueLabel', () => {
  const cases: [string, Partial<TaskDates>, string | null, boolean][] = [
    ['no due date', {}, null, false],
    ['today', { due_date: '2026-12-01' }, 'Today', false],
    ['today with a time', { due_date: '2026-12-01', due_time: '17:00:00' }, 'Today 5 PM', false],
    ['today, time passed', { due_date: '2026-12-01', due_time: '09:00' }, 'Today 9 AM', true],
    ['tomorrow', { due_date: '2026-12-02' }, 'Tomorrow', false],
    [
      'tomorrow with a time',
      { due_date: '2026-12-02', due_time: '08:30' },
      'Tomorrow 8:30 AM',
      false,
    ],
    ['yesterday', { due_date: '2026-11-30' }, 'Yesterday', true],
    ['later this year', { due_date: '2026-12-18' }, 'Fri 18 Dec', false],
    ['earlier this year', { due_date: '2026-11-20' }, 'Fri 20 Nov', true],
    ['another year', { due_date: '2027-01-08' }, 'Fri 8 Jan 2027', false],
    [
      'completed tasks are never overdue',
      { due_date: '2026-11-20', completed_at: 'x' },
      'Fri 20 Nov',
      false,
    ],
  ];
  it.each(cases)('%s', (_name, over, text, overdue) => {
    const label = dueLabel(task(over), NOW);
    if (text === null) expect(label).toBeNull();
    else expect(label).toEqual({ text, overdue });
  });

  it('matches the blueprint example "Fri 12 Jun"', () => {
    expect(
      dueLabel(task({ due_date: '2026-06-12' }), { date: '2026-06-01', time: '10:00' })?.text,
    ).toBe('Fri 12 Jun');
  });
});

describe('dueLabelSpoken', () => {
  const cases: [string, Partial<TaskDates>, string | null][] = [
    ['none', {}, null],
    ['today', { due_date: '2026-12-01' }, 'due today'],
    ['tomorrow afternoon', { due_date: '2026-12-02', due_time: '17:00' }, 'due tomorrow at 5 PM'],
    ['with minutes', { due_date: '2026-12-02', due_time: '08:30' }, 'due tomorrow at 8:30 AM'],
    ['noon', { due_date: '2026-12-02', due_time: '12:00' }, 'due tomorrow at 12 PM'],
    ['midnight', { due_date: '2026-12-02', due_time: '00:00' }, 'due tomorrow at 12 AM'],
    ['overdue', { due_date: '2026-11-30' }, 'overdue, due yesterday'],
    [
      'a named day',
      { due_date: '2026-12-18', due_time: '17:00' },
      'due Friday 18 December at 5 PM',
    ],
    ['another year', { due_date: '2027-01-08' }, 'due Friday 8 January 2027'],
  ];
  it.each(cases)('%s', (_name, over, expected) => {
    expect(dueLabelSpoken(task(over), NOW)).toBe(expected);
  });
});

describe('day formatting', () => {
  it('formats the Today header', () => {
    expect(formatDayHeader('2026-11-16')).toBe('Monday, 16 November');
  });
  it('omits the year only for the current year', () => {
    expect(formatDayShort('2026-06-12', NOW)).toBe('Fri 12 Jun');
    expect(formatDayShort('2027-06-11', NOW)).toBe('Fri 11 Jun 2027');
  });
});
