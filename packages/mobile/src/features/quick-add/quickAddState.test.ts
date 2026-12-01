import {
  buildDraft,
  canSubmit,
  dismissKeys,
  draftChips,
  EMPTY_MANUAL,
  segmentText,
  toCreateInput,
  type QuickAddInput,
} from './quickAddState';

const NOW = { date: '2026-12-01', time: '10:00' }; // a Tuesday
const PROJECTS = [
  { id: 'w', name: 'Work' },
  { id: 'h', name: 'Home' },
];

function input(over: Partial<QuickAddInput> = {}): QuickAddInput {
  return {
    text: '',
    dismissed: [],
    manual: EMPTY_MANUAL,
    context: {},
    now: NOW,
    weekStart: 1,
    projects: PROJECTS,
    ...over,
  };
}

describe('buildDraft', () => {
  it('takes everything from the text when nothing else is set', () => {
    const d = buildDraft(input({ text: 'Submit report next Friday 5pm !3 #Work @fin' }));
    expect(d).toMatchObject({
      title: 'Submit report', priority: 3, projectId: 'w', tagNames: ['fin'],
      dateTime: { date: '2026-12-04', time: '17:00', recurrence: null, reminderOffsets: [] },
    }); // prettier-ignore
  });

  it('manual choices beat the parser, which beats the screen the sheet was opened from', () => {
    const base = input({ text: 'Do it #Work !2', context: { projectId: 'h' } });
    expect(buildDraft(base)).toMatchObject({ projectId: 'w', priority: 2 });
    expect(
      buildDraft({ ...base, manual: { ...EMPTY_MANUAL, projectId: 'h', priority: 4 } }),
    ).toMatchObject({ projectId: 'h', priority: 4 });
    expect(buildDraft({ ...base, text: 'Do it' })).toMatchObject({ projectId: 'h', priority: 0 });
  });

  it('an explicit Inbox choice beats a project from the context', () => {
    const d = buildDraft(
      input({
        text: 'x',
        context: { projectId: 'h' },
        manual: { ...EMPTY_MANUAL, projectId: null },
      }),
    );
    expect(d.projectId).toBeNull();
  });

  it('keeps the context section only inside the context project', () => {
    const ctx = { projectId: 'h', sectionId: 's1' };
    expect(buildDraft(input({ text: 'x', context: ctx })).sectionId).toBe('s1');
    expect(buildDraft(input({ text: 'x #Work', context: ctx })).sectionId).toBeNull();
  });

  it('uses the context day as the deadline or the plan when the text names none', () => {
    expect(buildDraft(input({ text: 'x', context: { dueDate: '2026-12-09' } })).dateTime.date).toBe(
      '2026-12-09',
    );
    expect(
      buildDraft(input({ text: 'x tomorrow', context: { dueDate: '2026-12-09' } })).dateTime.date,
    ).toBe('2026-12-02');
    expect(
      buildDraft(input({ text: 'x', context: { plannedDate: '2026-12-01' } })).plannedDate,
    ).toBe('2026-12-01');
  });

  it('can remove the planned day the screen supplied', () => {
    const d = buildDraft(
      input({
        text: 'x',
        context: { plannedDate: '2026-12-01' },
        manual: { ...EMPTY_MANUAL, plannedDate: null },
      }),
    );
    expect(d.plannedDate).toBeNull();
  });

  it('a picker choice for the date replaces the parsed date, time and repeat as a whole', () => {
    const manual = {
      ...EMPTY_MANUAL,
      dateTime: { date: '2026-12-20', time: null, recurrence: null, reminderOffsets: [] },
    };
    const d = buildDraft(input({ text: 'Gym every monday at 9am', manual }));
    expect(d.dateTime).toEqual(manual.dateTime);
  });

  it('dismissed tokens stay in the title', () => {
    const d = buildDraft(input({ text: 'Pay rent friday', dismissed: ['date:friday'] }));
    expect(d.title).toBe('Pay rent friday');
    expect(d.dateTime.date).toBeNull();
  });

  it('only needs a title to submit', () => {
    expect(canSubmit(buildDraft(input({ text: '   ' })))).toBe(false);
    expect(canSubmit(buildDraft(input({ text: 'tomorrow' })))).toBe(true); // the date words become the title
    expect(canSubmit(buildDraft(input({ text: '#Work' })))).toBe(false);
  });
});

describe('toCreateInput', () => {
  it('builds the task with the quick_add source and the quick-add defaults', () => {
    const d = buildDraft(
      input({
        text: 'Submit report next Friday 5pm !3 #Work',
        manual: { ...EMPTY_MANUAL, notes: 'details', tagIds: ['t9'] },
      }),
    );
    expect(toCreateInput(d, ['t1'])).toEqual({
      title: 'Submit report', notes: 'details', priority: 3, project_id: 'w', section_id: null, goal_id: null,
      due_date: '2026-12-04', due_time: '17:00', planned_date: null, recurrence: undefined,
      tag_ids: ['t1', 't9'], reminders: [], source: 'quick_add',
    }); // prettier-ignore
  });

  it('carries a repeat, reminders (only with a time) and drops empty notes', () => {
    const manual = {
      ...EMPTY_MANUAL,
      dateTime: {
        date: '2026-12-04',
        time: '09:00',
        recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' as const },
        reminderOffsets: [0, 15],
      },
    };
    const d = buildDraft(input({ text: 'Pill', manual }));
    expect(toCreateInput(d, [])).toMatchObject({
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
      reminders: [{ kind: 'relative', offset_min: 0 }, { kind: 'relative', offset_min: 15 }],
      notes: undefined,
    }); // prettier-ignore
    const noTime = buildDraft(
      input({
        text: 'Pill',
        manual: { ...EMPTY_MANUAL, dateTime: { ...manual.dateTime, time: null } },
      }),
    );
    expect(toCreateInput(noTime, []).reminders).toBeUndefined();
  });

  it('never sends a time or repeat without a date', () => {
    const manual = {
      ...EMPTY_MANUAL,
      dateTime: {
        date: null,
        time: '09:00',
        recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' as const },
        reminderOffsets: [5],
      },
    };
    const c = toCreateInput(buildDraft(input({ text: 'x', manual })), []);
    expect(c).toMatchObject({
      due_date: null,
      due_time: null,
      recurrence: undefined,
      reminders: undefined,
    });
  });
});

describe('draftChips', () => {
  const chips = (i: QuickAddInput) => draftChips(i, buildDraft(i));

  it('shows nothing when nothing is set', () => {
    expect(chips(input({ text: 'Buy milk' }))).toEqual([]);
  });

  it('lists date, repeat, priority and tags with where each came from', () => {
    const c = chips(input({ text: 'Gym every monday at 9am !2 @fit' }));
    expect(c.map((x) => [x.kind, x.label, x.source])).toEqual([
      ['date', 'Mon 7 Dec 09:00', 'parsed'],
      ['repeat', 'Every week on Mon', 'parsed'],
      ['priority', 'Medium priority', 'parsed'],
      ['tags', '@fit', 'parsed'],
    ]);
  });

  it('lists manual and context values, and counts extra tags', () => {
    const manual = {
      ...EMPTY_MANUAL,
      priority: 4 as const,
      tagIds: ['a', 'b'],
      dateTime: { date: '2026-12-01', time: null, recurrence: null, reminderOffsets: [] },
    };
    const c = chips(input({ text: 'x @one', manual, context: { plannedDate: '2026-12-01' } }));
    expect(c.map((x) => [x.kind, x.label, x.source])).toEqual([
      ['date', 'Today', 'manual'],
      ['priority', 'Urgent priority', 'manual'],
      ['tags', '@one +2', 'parsed'],
      ['planned', 'Planned today', 'context'],
    ]);
    expect(chips(input({ text: 'x', context: { dueDate: '2026-12-02' } }))[0]).toMatchObject({
      kind: 'date',
      label: 'Tomorrow',
      source: 'context',
    });
  });

  it('shows a reminder chip only with a due time', () => {
    const manual = {
      ...EMPTY_MANUAL,
      dateTime: { date: '2026-12-04', time: '09:00', recurrence: null, reminderOffsets: [5, 15] },
    };
    expect(
      chips(input({ text: 'x', manual })).some(
        (c) => c.kind === 'reminder' && c.label === '2 reminders',
      ),
    ).toBe(true);
  });

  it('gives a parsed chip the tokens to dismiss, as keys the parser understands', () => {
    const i = input({ text: 'Pay rent friday 5pm' });
    const date = chips(i).find((c) => c.kind === 'date')!;
    expect(dismissKeys(date.tokens)).toEqual(['date:friday 5pm']);
    const dismissed = buildDraft({ ...i, dismissed: dismissKeys(date.tokens) });
    expect(dismissed.title).toBe('Pay rent friday 5pm');
  });
});

describe('segmentText', () => {
  it('splits plain and recognised parts in order', () => {
    const d = buildDraft(input({ text: 'Report #Work friday !3' }));
    expect(segmentText('Report #Work friday !3', d.parsed.tokens)).toEqual([
      { text: 'Report ', token: false },
      { text: '#Work', token: true },
      { text: ' ', token: false },
      { text: 'friday', token: true },
      { text: ' ', token: false },
      { text: '!3', token: true },
    ]);
  });
  it('returns the text whole when nothing is recognised', () => {
    expect(segmentText('Buy milk', [])).toEqual([{ text: 'Buy milk', token: false }]);
    expect(segmentText('', [])).toEqual([]);
  });
});
