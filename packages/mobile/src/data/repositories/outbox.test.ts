import { createEnv, type Env } from '@/test/repoEnv';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

describe('the write path', () => {
  it('writes the row and its outbox mutation together, and tells the hook once after commit', () => {
    const { value: task } = env.repos.tasks.create({ title: 'Buy milk' });
    expect(env.row('tasks', task.id)).toMatchObject({ title: 'Buy milk', deleted_at: null });
    const entries = env.outbox();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ table: 'tasks', rowId: task.id, op: 'insert' });
    expect(entries[0]!.data).toMatchObject({
      id: task.id,
      title: 'Buy milk',
      user_id: env.ctx.userId,
    });
    expect(env.commits).toEqual([['tasks']]);
  });

  it('rolls everything back when a later step fails (no half-written change, no stray outbox row)', () => {
    const a = env.repos.tasks.create({ title: 'A' }).value;
    env.clearOutbox();
    env.commits.length = 0;
    expect(() =>
      env.repos.tasks.bulk.complete([a.id, '00000000-0000-4000-8000-00000000ffff']),
    ).toThrow(/not found/);
    expect(env.row('tasks', a.id)).toMatchObject({ completed_at: null });
    expect(env.rows('task_completions')).toHaveLength(0);
    expect(env.outbox()).toEqual([]);
    expect(env.commits).toEqual([]);
  });

  it('rejects an invalid row before anything is written', () => {
    expect(() => env.repos.tasks.create({ title: '' })).toThrow(/Invalid task/);
    expect(env.rows('tasks')).toHaveLength(0);
    expect(env.outbox()).toEqual([]);
  });

  it('pushes only the columns that changed, plus updated_at', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    env.clearOutbox();
    env.advanceMinutes(5);
    env.repos.tasks.update(task.id, { priority: 3 });
    const [entry] = env.outbox();
    expect(entry).toMatchObject({ op: 'update', table: 'tasks', rowId: task.id });
    expect(Object.keys(entry!.data!).sort()).toEqual(['priority', 'updated_at']);
  });

  it('writes nothing when an update changes nothing', () => {
    const task = env.repos.tasks.create({ title: 'A', priority: 2 }).value;
    env.clearOutbox();
    env.commits.length = 0;
    env.repos.tasks.update(task.id, { priority: 2 });
    expect(env.outbox()).toEqual([]);
    expect(env.commits).toEqual([]);
  });
});

describe('outbox coalescing', () => {
  it('merges an edit into an unsent insert when it is the last entry', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    env.repos.tasks.update(task.id, { priority: 4 });
    const entries = env.outbox();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ op: 'insert', data: { priority: 4 } });
  });

  it('merges consecutive updates to the same row', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    env.markAttempted();
    env.repos.tasks.update(task.id, { priority: 1 });
    env.repos.tasks.update(task.id, { notes: 'x' });
    env.repos.tasks.update(task.id, { priority: 2 });
    const updates = env.outbox().filter((e) => e.op === 'update');
    expect(updates).toHaveLength(1);
    expect(updates[0]!.data).toMatchObject({ priority: 2, notes: 'x' });
  });

  it('does not merge across another row, which could send a row before the row it points at', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    const project = createProject();
    env.repos.tasks.update(task.id, { project_id: project });
    const entries = env.outbox();
    expect(entries.map((e) => `${e.table}:${e.op}`)).toEqual([
      'tasks:insert',
      'workspaces:insert',
      'projects:insert',
      'tasks:update',
    ]);
  });

  it('does not merge a guarded update', () => {
    const task = env.repos.tasks.create({
      title: 'A',
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    }).value;
    env.markAttempted();
    env.repos.tasks.complete(task.id);
    const guarded = env.outbox().filter((e) => e.op === 'update' && e.table === 'tasks');
    expect(guarded.at(-1)!.guard).toEqual({ due_date: '2026-12-01' });
  });

  it('cancels a never-attempted insert when the row is deleted', () => {
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.repos.tags.remove(tag.id);
    expect(env.outbox()).toEqual([]);
  });

  it('keeps insert and delete when the insert may already have been sent', () => {
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.markAttempted();
    env.repos.tags.remove(tag.id);
    expect(env.outbox().map((e) => e.op)).toEqual(['insert', 'delete']);
  });

  it('keeps the insert when another pending change refers to the row', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.repos.tags.attach(task.id, tag.id);
    env.repos.tags.remove(tag.id); // deletes the task_tags link (cancelled) and the tag
    const ops = env.outbox().map((e) => `${e.table}:${e.op}`);
    expect(ops).not.toContain('task_tags:insert'); // the link was cancelled with the tag
    expect(ops).not.toContain('tags:insert'); // nothing refers to the tag any more
    expect(ops).toEqual(['tasks:insert']);
  });

  it('deletes a row that was already sent with a delete mutation only', () => {
    const task = env.repos.tasks.create({ title: 'A' }).value;
    const comment = env.repos.comments.add({ task_id: task.id, body: 'hi' }).value;
    env.markAttempted();
    env.clearOutbox();
    env.repos.comments.remove(comment.id);
    expect(env.outbox()).toMatchObject([
      { table: 'task_comments', op: 'delete', rowId: comment.id },
    ]);
  });

  function createProject(): string {
    const ws = env.repos.workspaces.create({ name: 'W' }).value;
    return env.repos.projects.create({ workspace_id: ws.id, name: 'P' }).value.id;
  }
});
