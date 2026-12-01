import { createEnv, T0, type Env } from '@/test/repoEnv';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const newTask = (title = 'T', extra = {}) => env.repos.tasks.create({ title, ...extra }).value;
const row = (table: string, id: string) => env.row(table, id);

describe('subtasks', () => {
  it('adds subtasks in order and lists them', () => {
    const p = newTask('P');
    env.repos.subtasks.add(p.id, 'one');
    env.repos.subtasks.add(p.id, 'two');
    expect(env.repos.subtasks.list(p.id).map((s) => s.title)).toEqual(['one', 'two']);
  });

  it('creates one subtask per non-empty line when text is pasted', () => {
    const p = newTask('P');
    const { value } = env.repos.subtasks.addMany(p.id, 'a\r\n\n  b  \nc\n');
    expect(value.map((s) => s.title)).toEqual(['a', 'b', 'c']);
    expect(env.repos.subtasks.list(p.id)).toHaveLength(3);
  });

  it('addMany is atomic and undoable', () => {
    const p = newTask('P');
    const { undo } = env.repos.subtasks.addMany(p.id, 'a\nb');
    undo();
    expect(env.repos.subtasks.list(p.id)).toEqual([]);
    expect(() => env.repos.subtasks.addMany(p.id, `ok\n${'x'.repeat(501)}`)).toThrow();
    expect(env.repos.subtasks.list(p.id)).toEqual([]);
  });

  it('reorders subtasks', () => {
    const p = newTask('P');
    const [a, b, c] = ['a', 'b', 'c'].map((t) => env.repos.subtasks.add(p.id, t).value);
    env.repos.subtasks.reorder(c!.id, { afterId: null, beforeId: a!.id });
    expect(env.repos.subtasks.list(p.id).map((s) => s.title)).toEqual(['c', 'a', 'b']);
    expect(b).toBeDefined();
  });

  it('promotes a subtask to a task at the end of its project list', () => {
    const p = newTask('P');
    const other = newTask('Other');
    const s = env.repos.subtasks.add(p.id, 's').value;
    const promoted = env.repos.subtasks.promote(s.id).value;
    expect(promoted.parent_task_id).toBeNull();
    expect(promoted.position > other.position).toBe(true);
    expect(() => env.repos.subtasks.promote(p.id)).toThrow(/not a subtask/);
  });

  it('converts a task into a subtask, taking the parent placement', () => {
    const ws = env.repos.workspaces.create({ name: 'W' }).value;
    const proj = env.repos.projects.create({ workspace_id: ws.id, name: 'P' }).value;
    const parent = newTask('parent', { project_id: proj.id });
    const t = newTask('t');
    const converted = env.repos.subtasks.convert(t.id, parent.id).value;
    expect(converted).toMatchObject({ parent_task_id: parent.id, project_id: proj.id });
    expect(env.repos.subtasks.list(parent.id)).toHaveLength(1);
  });

  it('refuses to nest more than one level or convert a parent', () => {
    const a = newTask('a');
    const b = newTask('b');
    const sub = env.repos.subtasks.add(a.id, 'sub').value;
    expect(() => env.repos.subtasks.convert(b.id, sub.id)).toThrow(/one level/);
    expect(() => env.repos.subtasks.convert(a.id, b.id)).toThrow(/has subtasks/);
    expect(() => env.repos.subtasks.convert(a.id, a.id)).toThrow(/own subtask/);
  });

  it('only lists live subtasks', () => {
    const p = newTask('P');
    const s = env.repos.subtasks.add(p.id, 's').value;
    env.repos.tasks.remove(s.id);
    expect(env.repos.subtasks.list(p.id)).toEqual([]);
  });
});

describe('tags', () => {
  it('creates a tag and returns the existing one for the same name in any case', () => {
    const a = env.repos.tags.create({ name: 'Urgent' }).value;
    const b = env.repos.tags.create({ name: 'urgent' }).value;
    expect(b.id).toBe(a.id);
    expect(env.rows('tags')).toHaveLength(1);
    expect(env.repos.tags.get(a.id)).toMatchObject({ name: 'Urgent', color: 'slate' });
  });

  it('validates names and colours', () => {
    expect(() => env.repos.tags.create({ name: '' })).toThrow(/Invalid tag/);
    expect(() => env.repos.tags.create({ name: 'x', color: 'neon' as never })).toThrow(
      /Invalid tag/,
    );
  });

  it('renames and recolours, refusing a name already in use', () => {
    const a = env.repos.tags.create({ name: 'a' }).value;
    env.repos.tags.create({ name: 'b' });
    expect(env.repos.tags.update(a.id, { name: 'A2', color: 'rose' }).value).toMatchObject({
      name: 'A2',
      color: 'rose',
    });
    expect(() => env.repos.tags.update(a.id, { name: 'B' })).toThrow(/already exists/);
    expect(env.repos.tags.update(a.id, { name: 'a2' }).value.name).toBe('a2'); // same tag, new case
  });

  it('attaches and detaches with a deterministic link id, and repeated attach is a no-op', () => {
    const t = newTask();
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.repos.tags.attach(t.id, tag.id);
    env.repos.tags.attach(t.id, tag.id);
    expect(env.rows('task_tags')).toHaveLength(1);
    env.repos.tags.detach(t.id, tag.id);
    expect(env.rows('task_tags')).toHaveLength(0);
    env.repos.tags.detach(t.id, tag.id); // already gone: fine
  });

  it('refuses to attach to a missing task or tag', () => {
    const t = newTask();
    expect(() => env.repos.tags.attach(t.id, '00000000-0000-4000-8000-0000000000aa')).toThrow(
      /not found/,
    );
    expect(() => env.repos.tags.attach('00000000-0000-4000-8000-0000000000aa', t.id)).toThrow(
      /not found/,
    );
  });

  it('sets a task’s tags to exactly the list', () => {
    const t = newTask();
    const [a, b, c] = ['a', 'b', 'c'].map((n) => env.repos.tags.create({ name: n }).value);
    env.repos.tags.setForTask(t.id, [a!.id, b!.id]);
    env.repos.tags.setForTask(t.id, [b!.id, c!.id]);
    expect(
      env
        .rows('task_tags')
        .map((r) => r.tag_id)
        .sort(),
    ).toEqual([b!.id, c!.id].sort());
  });

  it('lists the tags on a task', () => {
    const t = newTask();
    const [a, b] = ['a', 'b'].map((n) => env.repos.tags.create({ name: n }).value);
    env.repos.tags.setForTask(t.id, [a!.id, b!.id]);
    expect(env.repos.tags.forTask(t.id).sort()).toEqual([a!.id, b!.id].sort());
    expect(env.repos.tags.forTask(newTask('other').id)).toEqual([]);
  });

  it('counts usage and removes the tag from its tasks without touching the tasks', () => {
    const t1 = newTask('1');
    const t2 = newTask('2');
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.repos.tags.attach(t1.id, tag.id);
    env.repos.tags.attach(t2.id, tag.id);
    expect(env.repos.tags.usage(tag.id)).toBe(2);
    const { undo } = env.repos.tags.remove(tag.id);
    expect(env.rows('tags')).toHaveLength(0);
    expect(env.rows('task_tags')).toHaveLength(0);
    expect(env.rows('tasks')).toHaveLength(2);
    undo();
    expect(env.rows('tags')).toHaveLength(1);
    expect(env.rows('task_tags')).toHaveLength(2);
  });

  it('removing a missing tag is not found', () => {
    expect(() => env.repos.tags.remove('00000000-0000-4000-8000-0000000000aa')).toThrow(
      /not found/,
    );
  });
});

describe('reminders (T-10)', () => {
  const due = () => newTask('T', { due_date: '2026-12-02', due_time: '09:00' });

  it('adds relative and absolute reminders and lists them', () => {
    const t = due();
    const rel = env.repos.reminders.add(t.id, { kind: 'relative', offset_min: 60 }).value;
    const abs = env.repos.reminders.add(t.id, {
      kind: 'absolute',
      remind_at: '2026-12-01T18:00:00.000Z',
    }).value;
    expect(rel).toMatchObject({
      kind: 'relative',
      offset_min: 60,
      remind_at: '2026-12-02T08:00:00.000Z',
    });
    expect(abs).toMatchObject({ kind: 'absolute', offset_min: null });
    expect(env.repos.reminders.list(t.id)).toHaveLength(2);
  });

  it('supports the preset offsets: at time, 5 m, 15 m, 30 m, 1 h, 1 day', () => {
    const t = due();
    const offsets = [0, 5, 15, 30, 60, 1440];
    for (const o of offsets) env.repos.reminders.add(t.id, { kind: 'relative', offset_min: o });
    expect(
      env.repos.reminders
        .list(t.id)
        .map((r) => r.offset_min)
        .sort((a, b) => a! - b!),
    ).toEqual(offsets);
    expect(env.repos.reminders.list(t.id).find((r) => r.offset_min === 1440)!.remind_at).toBe(
      '2026-12-01T09:00:00.000Z',
    );
  });

  it('needs a due time for a relative reminder', () => {
    const t = newTask('T', { due_date: '2026-12-02' });
    expect(() => env.repos.reminders.add(t.id, { kind: 'relative', offset_min: 5 })).toThrow(
      /due time/,
    );
    expect(() =>
      env.repos.reminders.add(t.id, { kind: 'relative', offset_min: -1 } as never),
    ).toThrow(/Invalid reminder/);
  });

  it('removes a reminder, with undo', () => {
    const t = due();
    const r = env.repos.reminders.add(t.id, { kind: 'relative', offset_min: 5 }).value;
    const { undo } = env.repos.reminders.remove(r.id);
    expect(env.repos.reminders.list(t.id)).toEqual([]);
    undo();
    expect(env.repos.reminders.list(t.id)).toHaveLength(1);
    expect(() => env.repos.reminders.remove('00000000-0000-4000-8000-0000000000aa')).toThrow(
      /not found/,
    );
  });

  it('refuses a deleted task', () => {
    const t = due();
    env.repos.tasks.remove(t.id);
    expect(() => env.repos.reminders.add(t.id, { kind: 'absolute', remind_at: T0 })).toThrow(
      /not found/,
    );
  });
});

describe('comments (T-12)', () => {
  it('adds, lists oldest first, edits and removes', () => {
    const t = newTask();
    const a = env.repos.comments.add({ task_id: t.id, body: 'first' }).value;
    env.advanceMinutes(1);
    const b = env.repos.comments.add({ task_id: t.id, body: 'second' }).value;
    expect(env.repos.comments.list(t.id).map((c) => c.body)).toEqual(['first', 'second']);
    env.advanceMinutes(1);
    const edited = env.repos.comments.edit(a.id, 'first (edited)').value;
    expect(edited.body).toBe('first (edited)');
    expect(edited.updated_at > edited.created_at).toBe(true);
    const { undo } = env.repos.comments.remove(b.id);
    expect(env.repos.comments.list(t.id)).toHaveLength(1);
    undo();
    expect(env.repos.comments.list(t.id)).toHaveLength(2);
  });

  it('validates and needs a live task', () => {
    const t = newTask();
    expect(() => env.repos.comments.add({ task_id: t.id, body: '  ' })).toThrow(/Invalid comment/);
    expect(() => env.repos.comments.edit('00000000-0000-4000-8000-0000000000aa', 'x')).toThrow(
      /not found/,
    );
    expect(() => env.repos.comments.edit(t.id, '')).toThrow(/Invalid comment/);
    expect(() => env.repos.comments.remove('00000000-0000-4000-8000-0000000000aa')).toThrow(
      /not found/,
    );
    env.repos.tasks.remove(t.id);
    expect(() => env.repos.comments.add({ task_id: t.id, body: 'x' })).toThrow(/not found/);
  });
});

describe('completions', () => {
  it('lists a task’s completions newest first and filters by time', () => {
    const t = newTask('T', {
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    });
    env.repos.tasks.complete(t.id);
    env.advanceMinutes(24 * 60);
    env.repos.tasks.complete(t.id);
    const all = env.repos.completions.forTask(t.id);
    expect(all.map((c) => c.occurrence_date)).toEqual(['2026-12-02', '2026-12-01']);
    expect(
      env.repos.completions.between('2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
    ).toHaveLength(1);
    expect(
      env.repos.completions.between('2026-12-01T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
    ).toHaveLength(2);
    expect(
      env.repos.completions.between('2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'),
    ).toEqual([]);
  });

  it('has nothing for a task that was never completed', () => {
    expect(env.repos.completions.forTask(newTask().id)).toEqual([]);
  });

  it('is read-only: rows are unchanged by reading', () => {
    const t = newTask();
    env.repos.tasks.complete(t.id);
    env.clearOutbox();
    env.repos.completions.forTask(t.id);
    env.repos.completions.between('2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z');
    expect(env.outbox()).toEqual([]);
    expect(row('task_completions', env.repos.completions.forTask(t.id)[0]!.id)).toBeDefined();
  });
});
