import { createEnv, T0, type Env } from '@/test/repoEnv';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const tasks = () => env.repos.tasks;
const live = (id: string) => env.row('tasks', id)!;

let projectCount = 0;
function project(): { workspace: string; project: string; section: string } {
  const workspace = env.repos.workspaces.create({ name: `Work ${++projectCount}` }).value.id;
  const proj = env.repos.projects.create({ workspace_id: workspace, name: 'P' }).value.id;
  const section = env.repos.sections.create({ project_id: proj, name: 'Doing' }).value.id;
  return { workspace, project: proj, section };
}

describe('create', () => {
  it('needs only a title (T-01) and fills sensible defaults', () => {
    const t = tasks().create({ title: '  Buy milk ' }).value;
    expect(t).toMatchObject({
      title: 'Buy milk', priority: 0, project_id: null, section_id: null, parent_task_id: null,
      due_date: null, due_at: null, rrule: null, completed_at: null, archived_at: null, deleted_at: null,
      source: 'manual', user_id: env.ctx.userId, created_at: T0,
    }); // prettier-ignore
    expect(tasks().get(t.id)).toMatchObject({ title: 'Buy milk' });
  });

  it('stores every optional field and computes due_at in the profile time zone', async () => {
    const kolkata = await createEnv({ timeZone: 'Asia/Kolkata' });
    const { project: p, section } = (() => {
      const w = kolkata.repos.workspaces.create({ name: 'W' }).value.id;
      const pr = kolkata.repos.projects.create({ workspace_id: w, name: 'P' }).value.id;
      return {
        project: pr,
        section: kolkata.repos.sections.create({ project_id: pr, name: 'S' }).value.id,
      };
    })();
    const t = kolkata.repos.tasks.create({
      title: 'Report', notes: 'n', priority: 3, project_id: p, section_id: section, due_date: '2026-12-04',
      due_time: '17:00', planned_date: '2026-12-03', duration_min: 45, source: 'quick_add',
      recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=FR', mode: 'schedule' },
    }).value; // prettier-ignore
    expect(t).toMatchObject({
      notes: 'n', priority: 3, project_id: p, section_id: section, due_date: '2026-12-04', due_time: '17:00',
      due_at: '2026-12-04T11:30:00.000Z', planned_date: '2026-12-03', duration_min: 45, source: 'quick_add',
      rrule: 'FREQ=WEEKLY;BYDAY=FR', recurrence_mode: 'schedule',
    }); // prettier-ignore
    kolkata.close();
  });

  it('appends to the end of its list', () => {
    const a = tasks().create({ title: 'A' }).value;
    const b = tasks().create({ title: 'B' }).value;
    const c = tasks().create({ title: 'C' }).value;
    expect([a.position, b.position, c.position]).toEqual(
      [...[a, b, c].map((t) => t.position)].sort(),
    );
    expect(a.position < b.position && b.position < c.position).toBe(true);
  });

  it('keeps a separate order per project', () => {
    const { project: p } = project();
    const inbox = tasks().create({ title: 'inbox' }).value;
    const inP = tasks().create({ title: 'in project', project_id: p }).value;
    expect(inP.position).toBe(inbox.position); // both are first in their own list
  });

  it('attaches tags and reminders in the same transaction', () => {
    const tag = env.repos.tags.create({ name: 'urgent' }).value;
    const t = tasks().create({
      title: 'T', due_date: '2026-12-02', due_time: '09:00', tag_ids: [tag.id, tag.id],
      reminders: [{ kind: 'relative', offset_min: 15 }, { kind: 'absolute', remind_at: '2026-12-01T12:00:00.000Z' }],
    }).value; // prettier-ignore
    expect(env.rows('task_tags')).toHaveLength(1);
    const reminders = env.repos.reminders.list(t.id);
    expect(reminders.map((r) => [r.kind, r.remind_at]).sort()).toEqual([
      ['absolute', '2026-12-01T12:00:00.000Z'],
      ['relative', '2026-12-02T08:45:00.000Z'],
    ]);
  });

  it('rejects bad input', () => {
    expect(() => tasks().create({ title: 'x', due_time: '09:00' })).toThrow(/due date/);
    expect(() => tasks().create({ title: 'x', priority: 9 as never })).toThrow(/Invalid task/);
    expect(() =>
      tasks().create({
        title: 'x',
        due_date: '2026-12-02',
        reminders: [{ kind: 'relative', offset_min: 5 }],
      }),
    ).toThrow(/due time/);
    expect(() =>
      tasks().create({ title: 'x', section_id: '00000000-0000-4000-8000-0000000000aa' }),
    ).toThrow(/needs a project/);
    expect(env.rows('tasks')).toHaveLength(0);
  });

  it('rejects a section from another project', () => {
    const a = project();
    const b = project();
    expect(() =>
      tasks().create({ title: 'x', project_id: a.project, section_id: b.section }),
    ).toThrow(/does not belong/);
  });

  it('undo removes the task and what was created with it', () => {
    const tag = env.repos.tags.create({ name: 't' }).value;
    env.markAttempted();
    const { value: t, undo } = tasks().create({ title: 'T', tag_ids: [tag.id] });
    undo();
    expect(env.row('tasks', t.id)).toBeUndefined();
    expect(env.rows('task_tags')).toHaveLength(0);
  });

  it('makes a subtask that inherits its parent placement and is only one level deep', () => {
    const { project: p, section } = project();
    const parent = tasks().create({ title: 'P', project_id: p, section_id: section }).value;
    const child = tasks().create({ title: 'C', parent_task_id: parent.id, project_id: null }).value;
    expect(child).toMatchObject({ parent_task_id: parent.id, project_id: p, section_id: section });
    expect(() => tasks().create({ title: 'G', parent_task_id: child.id })).toThrow(/one level/);
    expect(() =>
      tasks().create({ title: 'G', parent_task_id: '00000000-0000-4000-8000-0000000000aa' }),
    ).toThrow(/not found/);
  });
});

describe('update', () => {
  it('changes fields, keeps the rest, and can clear with null', () => {
    const t = tasks().create({ title: 'A', notes: 'x', priority: 2 }).value;
    env.advanceMinutes(1);
    const u = tasks().update(t.id, { title: 'B', notes: null, duration_min: 30 }).value;
    expect(u).toMatchObject({ title: 'B', notes: null, priority: 2, duration_min: 30 });
    expect(u.updated_at).toBe('2026-12-01T10:01:00.000Z');
  });

  it('recomputes due_at when the date or time changes', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-02', due_time: '09:00' }).value;
    expect(t.due_at).toBe('2026-12-02T09:00:00.000Z');
    expect(tasks().update(t.id, { due_time: '10:30' }).value.due_at).toBe(
      '2026-12-02T10:30:00.000Z',
    );
    expect(tasks().update(t.id, { due_date: '2026-12-05' }).value.due_at).toBe(
      '2026-12-05T10:30:00.000Z',
    );
  });

  it('clearing the due date also clears the time and the repeat', () => {
    const t = tasks().create({
      title: 'A', due_date: '2026-12-02', due_time: '09:00', recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    }).value; // prettier-ignore
    const u = tasks().update(t.id, { due_date: null }).value;
    expect(u).toMatchObject({
      due_date: null,
      due_time: null,
      due_at: null,
      rrule: null,
      recurrence_mode: null,
    });
  });

  it('sets and clears a recurrence', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-02' }).value;
    const r = tasks().update(t.id, {
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'completion' },
    }).value;
    expect(r).toMatchObject({ rrule: 'FREQ=WEEKLY', recurrence_mode: 'completion' });
    expect(tasks().update(t.id, { recurrence: null }).value).toMatchObject({
      rrule: null,
      recurrence_mode: null,
    });
  });

  it('rejects a repeat with no due date and an unsupported rule', () => {
    const t = tasks().create({ title: 'A' }).value;
    expect(() =>
      tasks().update(t.id, { recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' } }),
    ).toThrow(/needs a due date/);
    expect(() =>
      tasks().update(t.id, { recurrence: { rrule: 'FREQ=HOURLY', mode: 'schedule' } }),
    ).toThrow(/Invalid task change/);
  });

  it('recomputes relative reminders when the due time moves and drops them when it is cleared', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-02',
      due_time: '09:00',
      reminders: [{ kind: 'relative', offset_min: 30 }],
    }).value;
    tasks().update(t.id, { due_time: '11:00' });
    expect(env.repos.reminders.list(t.id)[0]!.remind_at).toBe('2026-12-02T10:30:00.000Z');
    tasks().update(t.id, { due_time: null });
    expect(env.repos.reminders.list(t.id)).toEqual([]);
  });

  it('moves to a project and resets the section, putting the task at the end of the new list', () => {
    const a = project();
    const b = project();
    const existing = tasks().create({ title: 'E', project_id: b.project }).value;
    const t = tasks().create({ title: 'T', project_id: a.project, section_id: a.section }).value;
    const moved = tasks().update(t.id, { project_id: b.project }).value;
    expect(moved).toMatchObject({ project_id: b.project, section_id: null });
    expect(moved.position > existing.position).toBe(true);
  });

  it('moves subtasks with their parent and refuses to move a subtask alone', () => {
    const a = project();
    const parent = tasks().create({ title: 'P' }).value;
    const child = env.repos.subtasks.add(parent.id, 'C').value;
    tasks().update(parent.id, { project_id: a.project, section_id: a.section });
    expect(live(child.id)).toMatchObject({ project_id: a.project, section_id: a.section });
    expect(() => tasks().update(child.id, { project_id: null })).toThrow(/stays with its parent/);
  });

  it('is not found for a missing or deleted task', () => {
    const t = tasks().create({ title: 'A' }).value;
    tasks().remove(t.id);
    expect(() => tasks().update(t.id, { title: 'B' })).toThrow(/not found/);
    expect(() => tasks().update('00000000-0000-4000-8000-0000000000aa', { title: 'B' })).toThrow(
      /not found/,
    );
  });

  it('undo restores the old values', () => {
    const t = tasks().create({ title: 'A', priority: 1 }).value;
    const { undo } = tasks().update(t.id, { title: 'B', priority: 4 });
    undo();
    expect(live(t.id)).toMatchObject({ title: 'A', priority: 1 });
  });

  it('move() is update with a destination', () => {
    const a = project();
    const t = tasks().create({ title: 'A' }).value;
    expect(
      tasks().move(t.id, { project_id: a.project, section_id: a.section }).value,
    ).toMatchObject({ project_id: a.project, section_id: a.section });
    expect(tasks().move(t.id, { project_id: null }).value).toMatchObject({
      project_id: null,
      section_id: null,
    });
  });
});

describe('complete and reopen (T-03)', () => {
  it('completes, records a completion and is idempotent', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-02' }).value;
    const done = tasks().complete(t.id).value;
    expect(done.completed_at).toBe(T0);
    const [c] = env.repos.completions.forTask(t.id);
    expect(c).toMatchObject({
      task_id: t.id,
      occurrence_date: '2026-12-02',
      completed_at: T0,
      was_on_time: true,
      priority: 0,
    });
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)).toHaveLength(1);
  });

  it('uses the local completion day as the occurrence when there is no due date', () => {
    const t = tasks().create({ title: 'A' }).value;
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)[0]).toMatchObject({
      occurrence_date: '2026-12-01',
      was_on_time: null,
    });
  });

  it('marks a late completion', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-11-30' }).value;
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)[0]!.was_on_time).toBe(false);
  });

  it('is on time until the due time passes', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-01', due_time: '10:30' }).value;
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)[0]!.was_on_time).toBe(true);
    const u = tasks().create({ title: 'B', due_date: '2026-12-01', due_time: '09:30' }).value;
    tasks().complete(u.id);
    expect(env.repos.completions.forTask(u.id)[0]!.was_on_time).toBe(false);
  });

  it('snapshots priority, project and category on the completion', () => {
    const p = project();
    const cat = env.repos.categories.create({ name: 'Deep' }).value;
    const t = tasks().create({
      title: 'A',
      priority: 4,
      project_id: p.project,
      category_id: cat.id,
    }).value;
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)[0]).toMatchObject({
      priority: 4,
      project_id: p.project,
      category_id: cat.id,
    });
  });

  it('leaves open subtasks alone by default and completes them on request (T-09)', () => {
    const parent = tasks().create({ title: 'P' }).value;
    const a = env.repos.subtasks.add(parent.id, 'a').value;
    const b = env.repos.subtasks.add(parent.id, 'b').value;
    tasks().complete(parent.id);
    expect(live(a.id).completed_at).toBeNull();
    tasks().reopen(parent.id);
    tasks().complete(parent.id, { subtasks: 'complete_all' });
    expect(live(a.id).completed_at).toBe(T0);
    expect(live(b.id).completed_at).toBe(T0);
    expect(env.repos.completions.forTask(a.id)).toHaveLength(1);
  });

  it('undo reopens and removes the completion', () => {
    const t = tasks().create({ title: 'A' }).value;
    const { undo } = tasks().complete(t.id);
    undo();
    expect(live(t.id).completed_at).toBeNull();
    expect(env.repos.completions.forTask(t.id)).toEqual([]);
  });

  it('reopen clears completed_at and tombstones the latest completion', () => {
    const t = tasks().create({ title: 'A' }).value;
    tasks().complete(t.id);
    const { value, undo } = tasks().reopen(t.id);
    expect(value.completed_at).toBeNull();
    expect(env.repos.completions.forTask(t.id)).toEqual([]);
    undo();
    expect(live(t.id).completed_at).toBe(T0);
    expect(env.repos.completions.forTask(t.id)).toHaveLength(1);
  });

  it('reopening an open task does nothing', () => {
    const t = tasks().create({ title: 'A' }).value;
    env.clearOutbox();
    tasks().reopen(t.id);
    expect(env.outbox()).toEqual([]);
  });
});

describe('recurring tasks (T-08)', () => {
  const daily = { rrule: 'FREQ=DAILY', mode: 'schedule' } as const;

  it('records the completion and advances the same task, with a guard on the occurrence', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-01',
      due_time: '17:00',
      recurrence: daily,
    }).value;
    env.markAttempted();
    env.clearOutbox();
    const next = tasks().complete(t.id).value;
    expect(next).toMatchObject({
      completed_at: null,
      due_date: '2026-12-02',
      due_time: '17:00',
      due_at: '2026-12-02T17:00:00.000Z',
    });
    expect(env.repos.completions.forTask(t.id)[0]).toMatchObject({ occurrence_date: '2026-12-01' });
    const update = env.outbox().find((e) => e.table === 'tasks')!;
    expect(update.guard).toEqual({ due_date: '2026-12-01' });
    expect(update.data).toMatchObject({ due_date: '2026-12-02' });
  });

  it('completes the same occurrence once even if run twice (deterministic completion id)', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-01', recurrence: daily }).value;
    tasks().complete(t.id);
    tasks().update(t.id, { due_date: '2026-12-01' }); // put it back, as a second device's state might
    tasks().complete(t.id);
    expect(env.repos.completions.forTask(t.id)).toHaveLength(1);
  });

  it('advances to the first occurrence after today when the task is days overdue', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-11-26', recurrence: daily }).value;
    expect(tasks().complete(t.id).value.due_date).toBe('2026-12-02');
  });

  it('shifts the planned day by the same distance', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-01',
      planned_date: '2026-11-30',
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' },
    }).value;
    expect(tasks().complete(t.id).value).toMatchObject({
      due_date: '2026-12-08',
      planned_date: '2026-12-07',
    });
  });

  it('counts down and finishes on the last occurrence', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-02',
      recurrence: { rrule: 'FREQ=DAILY;COUNT=2', mode: 'schedule' },
    }).value;
    const first = tasks().complete(t.id).value;
    expect(first).toMatchObject({
      due_date: '2026-12-03',
      rrule: 'FREQ=DAILY;COUNT=1',
      completed_at: null,
    });
    const last = tasks().complete(t.id).value;
    expect(last.completed_at).toBe(T0);
    expect(env.repos.completions.forTask(t.id)).toHaveLength(2);
  });

  it('counts from the completion day in after-completion mode', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-11-20',
      recurrence: { rrule: 'FREQ=DAILY;INTERVAL=3', mode: 'completion' },
    }).value;
    expect(tasks().complete(t.id).value.due_date).toBe('2026-12-04');
  });

  it('pins a plain monthly rule to its day', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-31',
      recurrence: { rrule: 'FREQ=MONTHLY', mode: 'schedule' },
    }).value;
    env.setNow('2026-12-31T10:00:00.000Z');
    expect(tasks().complete(t.id).value).toMatchObject({
      due_date: '2027-01-31',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=31',
    });
  });

  it('recomputes relative reminders, drops absolute ones and reopens completed subtasks', () => {
    const t = tasks().create({
      title: 'A', due_date: '2026-12-01', due_time: '17:00', recurrence: daily,
      reminders: [{ kind: 'relative', offset_min: 60 }, { kind: 'absolute', remind_at: '2026-12-01T12:00:00.000Z' }],
    }).value; // prettier-ignore
    const sub = env.repos.subtasks.add(t.id, 's').value;
    tasks().complete(sub.id);
    tasks().complete(t.id);
    const reminders = env.repos.reminders.list(t.id);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ kind: 'relative', remind_at: '2026-12-02T16:00:00.000Z' });
    expect(live(sub.id).completed_at).toBeNull();
  });

  it('undo puts the previous occurrence back', () => {
    const t = tasks().create({ title: 'A', due_date: '2026-12-01', recurrence: daily }).value;
    const { undo } = tasks().complete(t.id);
    undo();
    expect(live(t.id)).toMatchObject({ due_date: '2026-12-01', completed_at: null });
    expect(env.repos.completions.forTask(t.id)).toEqual([]);
  });
});

describe('duplicate (T-05)', () => {
  it('copies fields, tags and subtasks but not comments, reminders or completion state', () => {
    const tag = env.repos.tags.create({ name: 't' }).value;
    const t = tasks().create({
      title: 'A',
      notes: 'n',
      priority: 2,
      due_date: '2026-12-02',
      due_time: '09:00',
      tag_ids: [tag.id],
      reminders: [{ kind: 'relative', offset_min: 5 }],
    }).value;
    const s1 = env.repos.subtasks.add(t.id, 's1').value;
    env.repos.subtasks.add(t.id, 's2');
    tasks().complete(s1.id);
    env.repos.comments.add({ task_id: t.id, body: 'c' });
    const copy = tasks().duplicate(t.id).value;
    expect(copy.id).not.toBe(t.id);
    expect(copy).toMatchObject({
      title: 'A',
      notes: 'n',
      priority: 2,
      due_date: '2026-12-02',
      due_time: '09:00',
      completed_at: null,
    });
    expect(env.repos.subtasks.list(copy.id).map((s) => [s.title, s.completed_at])).toEqual([
      ['s1', null],
      ['s2', null],
    ]);
    expect(env.repos.reminders.list(copy.id)).toEqual([]);
    expect(env.repos.comments.list(copy.id)).toEqual([]);
    expect(env.rows('task_tags').filter((r) => r.task_id === copy.id)).toHaveLength(1);
  });

  it('places the copy directly after the original', () => {
    const a = tasks().create({ title: 'A' }).value;
    const b = tasks().create({ title: 'B' }).value;
    const copy = tasks().duplicate(a.id).value;
    expect(a.position < copy.position && copy.position < b.position).toBe(true);
  });

  it('does not copy completion state of a completed task and undo removes the copy', () => {
    const a = tasks().create({ title: 'A' }).value;
    tasks().complete(a.id);
    const { value: copy, undo } = tasks().duplicate(a.id);
    expect(copy.completed_at).toBeNull();
    undo();
    expect(env.row('tasks', copy.id)).toBeUndefined();
  });
});

describe('archive (T-06) and delete (T-04)', () => {
  it('archives a task with its subtasks and unarchives them', () => {
    const t = tasks().create({ title: 'A' }).value;
    const s = env.repos.subtasks.add(t.id, 's').value;
    tasks().archive(t.id);
    expect(live(t.id).archived_at).toBe(T0);
    expect(live(s.id).archived_at).toBe(T0);
    tasks().unarchive(t.id);
    expect(live(t.id).archived_at).toBeNull();
    expect(live(s.id).archived_at).toBeNull();
  });

  it('archive undo', () => {
    const t = tasks().create({ title: 'A' }).value;
    tasks().archive(t.id).undo();
    expect(live(t.id).archived_at).toBeNull();
  });

  it('soft deletes with its subtasks, keeps the row, and restores', () => {
    const t = tasks().create({ title: 'A' }).value;
    const s = env.repos.subtasks.add(t.id, 's').value;
    tasks().remove(t.id);
    expect(live(t.id).deleted_at).toBe(T0);
    expect(live(s.id).deleted_at).toBe(T0);
    expect(tasks().get(t.id)).toBeUndefined();
    tasks().restore(t.id);
    expect(tasks().get(t.id)).toBeDefined();
    expect(live(s.id).deleted_at).toBeNull();
  });

  it('delete undo brings the task back (5 s snackbar)', () => {
    const t = tasks().create({ title: 'A' }).value;
    tasks().remove(t.id).undo();
    expect(tasks().get(t.id)).toBeDefined();
  });

  it('keeps reminders of a deleted task, so restoring does not lose them', () => {
    const t = tasks().create({
      title: 'A',
      due_date: '2026-12-02',
      due_time: '09:00',
      reminders: [{ kind: 'relative', offset_min: 5 }],
    }).value;
    tasks().remove(t.id);
    expect(env.repos.reminders.list(t.id)).toHaveLength(1);
  });

  it('restoring a live task changes nothing', () => {
    const t = tasks().create({ title: 'A' }).value;
    env.clearOutbox();
    tasks().restore(t.id);
    expect(env.outbox()).toEqual([]);
  });
});

describe('reorder (T-17)', () => {
  const titles = () =>
    env
      .rows('tasks')
      .filter((t) => t.deleted_at === null)
      .sort((a, b) => ((a.position as string) < (b.position as string) ? -1 : 1))
      .map((t) => t.title);

  it('moves a task between two neighbours with one changed row', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((title) => tasks().create({ title }).value);
    env.markAttempted();
    env.clearOutbox();
    tasks().reorder(c!.id, { afterId: a!.id, beforeId: b!.id });
    expect(titles()).toEqual(['A', 'C', 'B']);
    expect(env.outbox()).toHaveLength(1);
    expect(Object.keys(env.outbox()[0]!.data!).sort()).toEqual(['position', 'updated_at']);
  });

  it('moves to the top and the bottom', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((title) => tasks().create({ title }).value);
    tasks().reorder(c!.id, { afterId: null, beforeId: a!.id });
    expect(titles()).toEqual(['C', 'A', 'B']);
    tasks().reorder(c!.id, { afterId: b!.id, beforeId: null });
    expect(titles()).toEqual(['A', 'B', 'C']);
  });

  it('renumbers the list when neighbours share a key, keeping the requested order', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((title) => tasks().create({ title }).value);
    env.raw.prepare('update tasks set position = ? where id in (?, ?)').run('a5', a!.id, b!.id); // a collision, as two devices could create
    tasks().reorder(c!.id, { afterId: a!.id, beforeId: b!.id });
    const order = env
      .rows('tasks')
      .sort((x, y) => ((x.position as string) < (y.position as string) ? -1 : 1))
      .map((t) => t.title);
    expect(order.indexOf('A')).toBeLessThan(order.indexOf('C'));
    expect(order.indexOf('C')).toBeLessThan(order.indexOf('B'));
    expect(new Set(env.rows('tasks').map((t) => t.position)).size).toBe(3);
  });

  it('refuses to move a task relative to itself and undoes cleanly', () => {
    const [a, b] = ['A', 'B'].map((title) => tasks().create({ title }).value);
    expect(() => tasks().reorder(a!.id, { afterId: a!.id, beforeId: null })).toThrow(/itself/);
    const { undo } = tasks().reorder(b!.id, { afterId: null, beforeId: a!.id });
    expect(titles()).toEqual(['B', 'A']);
    undo();
    expect(titles()).toEqual(['A', 'B']);
  });
});

describe('bulk mode (T-14)', () => {
  const three = () => ['A', 'B', 'C'].map((title) => tasks().create({ title }).value);

  it('completes many in one transaction with one undo', () => {
    const ts = three();
    env.commits.length = 0;
    const { value, undo } = tasks().bulk.complete(ts.map((t) => t.id));
    expect(value).toBe(3);
    expect(env.commits).toHaveLength(1);
    expect(ts.every((t) => live(t.id).completed_at === T0)).toBe(true);
    undo();
    expect(ts.every((t) => live(t.id).completed_at === null)).toBe(true);
  });

  it('moves many to a project', () => {
    const p = project();
    const ts = three();
    const { undo } = tasks().bulk.move(
      ts.map((t) => t.id),
      { project_id: p.project, section_id: p.section },
    );
    expect(
      ts.every((t) => live(t.id).project_id === p.project && live(t.id).section_id === p.section),
    ).toBe(true);
    undo();
    expect(ts.every((t) => live(t.id).project_id === null)).toBe(true);
  });

  it('sets a date, a priority and adds a tag', () => {
    const ts = three();
    const tag = env.repos.tags.create({ name: 'x' }).value;
    tasks().bulk.setDueDate(
      ts.map((t) => t.id),
      '2026-12-05',
    );
    tasks().bulk.setPriority(
      ts.map((t) => t.id),
      4,
    );
    tasks().bulk.addTag(
      ts.map((t) => t.id),
      tag.id,
    );
    expect(ts.every((t) => live(t.id).due_date === '2026-12-05' && live(t.id).priority === 4)).toBe(
      true,
    );
    expect(env.rows('task_tags')).toHaveLength(3);
    tasks().bulk.setDueDate(
      ts.map((t) => t.id),
      null,
    );
    expect(live(ts[0]!.id).due_date).toBeNull();
  });

  it('archives and deletes many with one undo each', () => {
    const ts = three();
    const ids = ts.map((t) => t.id);
    tasks().bulk.archive(ids).undo();
    expect(ids.every((id) => live(id).archived_at === null)).toBe(true);
    const { undo } = tasks().bulk.remove(ids);
    expect(ids.every((id) => live(id).deleted_at !== null)).toBe(true);
    undo();
    expect(ids.every((id) => live(id).deleted_at === null)).toBe(true);
  });
});
