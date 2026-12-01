import type { TaskRow } from '@cadence/shared';
import type { FormDraft } from '@/features/quick-add/draftStore';
import {
  emptyForm,
  formFromDraft,
  formFromTask,
  isDirty,
  isValid,
  toCreateInput,
  toUpdatePatch,
  validateForm,
  EMPTY_DATE_TIME,
} from './taskForm';

const task = (over: Partial<TaskRow> = {}): TaskRow =>
  ({
    id: 't1', title: 'Submit report', notes: null, priority: 2, project_id: 'p1', section_id: 's1', parent_task_id: null,
    category_id: 'c1', goal_id: null, milestone_id: null, due_date: '2026-12-04', due_time: '17:00', planned_date: null,
    duration_min: 30, rrule: 'FREQ=WEEKLY', recurrence_mode: 'schedule', ...over,
  }) as TaskRow; // prettier-ignore

describe('form from a draft or a task', () => {
  it('starts empty', () => {
    expect(emptyForm()).toMatchObject({
      title: '',
      priority: 0,
      projectId: null,
      dateTime: EMPTY_DATE_TIME,
      tagIds: [],
    });
  });

  it('copies a quick-add draft', () => {
    const d: FormDraft = {
      title: 'Plan', notes: 'n', priority: 3, projectId: 'p', sectionId: null, dateTime: { date: '2026-12-04', time: null, recurrence: null, reminderOffsets: [] },
      tagIds: ['t'], plannedDate: '2026-12-01', goalId: null,
    }; // prettier-ignore
    expect(formFromDraft(d)).toMatchObject({
      title: 'Plan',
      notes: 'n',
      priority: 3,
      projectId: 'p',
      tagIds: ['t'],
      plannedDate: '2026-12-01',
      durationMin: null,
    });
  });

  it('reads a task, its tags and its reminders', () => {
    const f = formFromTask(task(), ['b', 'a'], [60, 15]);
    expect(f).toMatchObject({
      title: 'Submit report', notes: '', priority: 2, projectId: 'p1', categoryId: 'c1', durationMin: 30, tagIds: ['a', 'b'],
      dateTime: { date: '2026-12-04', time: '17:00', recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' }, reminderOffsets: [15, 60] },
    }); // prettier-ignore
  });
});

describe('validateForm (screen 16)', () => {
  const ok = { ...emptyForm(), title: 'Something' };

  it('needs a title of 1 to 500 characters', () => {
    expect(validateForm({ ...ok, title: '   ' }).title).toBe('Add a title');
    expect(validateForm({ ...ok, title: 'x'.repeat(501) }).title).toMatch(/500/);
    expect(isValid({ ...ok, title: 'x'.repeat(500) })).toBe(true);
  });

  it('a time needs a day, a repeat needs a day, reminders need a time', () => {
    const dt = (over: object) => ({ ...ok, dateTime: { ...EMPTY_DATE_TIME, ...over } });
    expect(validateForm(dt({ time: '09:00' })).dateTime).toBe('A time needs a day');
    expect(
      validateForm(dt({ recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' } })).dateTime,
    ).toBe('A repeat needs a day');
    expect(validateForm(dt({ date: '2026-12-04', reminderOffsets: [5] })).dateTime).toBe(
      'Reminders need a time',
    );
    expect(
      isValid(
        dt({
          date: '2026-12-04',
          time: '09:00',
          reminderOffsets: [5],
          recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
        }),
      ),
    ).toBe(true);
  });

  it('accepts a title only (T-01)', () => {
    expect(isValid(ok)).toBe(true);
  });
});

describe('toCreateInput', () => {
  it('sends the manual source and only what is set', () => {
    expect(toCreateInput({ ...emptyForm(), title: 'T' })).toMatchObject({
      title: 'T', notes: undefined, priority: 0, project_id: null, due_date: null, due_time: null, recurrence: undefined, reminders: undefined, source: 'manual',
    }); // prettier-ignore
  });

  it('turns offsets into relative reminders only when there is a time', () => {
    const f = {
      ...emptyForm(),
      title: 'T',
      dateTime: { date: '2026-12-04', time: '09:00', recurrence: null, reminderOffsets: [0, 15] },
    };
    expect(toCreateInput(f).reminders).toEqual([
      { kind: 'relative', offset_min: 0 },
      { kind: 'relative', offset_min: 15 },
    ]);
  });
});

describe('isDirty', () => {
  const base = formFromTask(task(), ['a'], [15]);
  it('is false for the same values, ignoring whitespace and tag order', () => {
    expect(isDirty(base, { ...base })).toBe(false);
    expect(isDirty(base, { ...base, title: ' Submit report ' })).toBe(false);
    expect(
      isDirty(formFromTask(task(), ['a', 'b'], []), formFromTask(task(), ['b', 'a'], [])),
    ).toBe(false);
  });
  it('is true when anything changes', () => {
    expect(isDirty(base, { ...base, title: 'Other' })).toBe(true);
    expect(isDirty(base, { ...base, tagIds: ['a', 'b'] })).toBe(true);
    expect(isDirty(base, { ...base, dateTime: { ...base.dateTime, reminderOffsets: [] } })).toBe(
      true,
    );
  });
});

describe('toUpdatePatch', () => {
  const orig = formFromTask(task(), [], []);
  it('is null when nothing changed', () => {
    expect(toUpdatePatch(orig, { ...orig }, { isSubtask: false })).toBeNull();
  });
  it('names only what changed', () => {
    expect(
      toUpdatePatch(
        orig,
        { ...orig, title: ' New ', priority: 4, notes: 'n' },
        { isSubtask: false },
      ),
    ).toEqual({ title: 'New', priority: 4, notes: 'n' });
    expect(toUpdatePatch(orig, { ...orig, notes: '' }, { isSubtask: false })).toBeNull();
  });
  it('clears optional fields with null', () => {
    const withNotes = { ...orig, notes: 'x' };
    expect(
      toUpdatePatch(
        withNotes,
        { ...withNotes, notes: '  ', categoryId: null, durationMin: null, plannedDate: null },
        { isSubtask: false },
      ),
    ).toEqual({ notes: null, category_id: null, duration_min: null });
  });
  it('moves project and section together, but never for a subtask', () => {
    const moved = { ...orig, projectId: 'p2', sectionId: null };
    expect(toUpdatePatch(orig, moved, { isSubtask: false })).toEqual({
      project_id: 'p2',
      section_id: null,
    });
    expect(toUpdatePatch(orig, moved, { isSubtask: true })).toBeNull();
  });
  it('changes the due day and time, and the repeat', () => {
    const next = { ...orig, dateTime: { ...orig.dateTime, date: '2026-12-09', time: null } };
    expect(toUpdatePatch(orig, next, { isSubtask: false })).toEqual({
      due_date: '2026-12-09',
      due_time: null,
    });
    const norepeat = { ...orig, dateTime: { ...orig.dateTime, recurrence: null } };
    expect(toUpdatePatch(orig, norepeat, { isSubtask: false })).toEqual({ recurrence: null });
  });
  it('clearing the day clears time and repeat', () => {
    const cleared = { ...orig, dateTime: EMPTY_DATE_TIME };
    expect(toUpdatePatch(orig, cleared, { isSubtask: false })).toEqual({
      due_date: null,
      due_time: null,
      recurrence: null,
    });
  });
});
