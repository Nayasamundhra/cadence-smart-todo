import { emptyFilter, filterDefinitionSchema } from '@cadence/shared';
import { createEnv, type Env } from '@/test/repoEnv';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const ws = () => env.repos.workspaces.create({ name: 'W' }).value;
const proj = () => env.repos.projects.create({ workspace_id: ws().id, name: 'P' }).value;
const sec = (project_id: string, name: string, is_done_section = false) =>
  env.repos.sections.create({ project_id, name, is_done_section }).value;
const task = (title: string, extra = {}) => env.repos.tasks.create({ title, ...extra }).value;
const titles = (project_id: string, section_id: string | null) =>
  (
    env.raw
      .prepare(
        `select title from tasks where project_id = ? and ${section_id ? 'section_id = ?' : 'section_id is null'} and deleted_at is null order by position, id`,
      )
      .all(...(section_id ? [project_id, section_id] : [project_id])) as { title: string }[]
  ).map((r) => r.title);

describe('saved views (O-08)', () => {
  const def = () =>
    filterDefinitionSchema.parse({
      where: { priorities: [3, 4], text: 'report' },
      sort: 'due',
      groupBy: 'project',
    });

  it('creates with defaults, in order, and stores the definition', () => {
    const a = env.repos.savedFilters.create({ name: 'Urgent', definition: def() }).value;
    env.repos.savedFilters.create({ name: 'Work', icon: 'briefcase', definition: emptyFilter() });
    expect(a).toMatchObject({ name: 'Urgent', icon: 'filter' });
    expect(a.definition).toMatchObject({ sort: 'due', groupBy: 'project' });
    expect(env.repos.savedFilters.get(a.id)!.definition).toEqual(def());
    const names = (
      env.raw.prepare('select name from saved_filters order by position').all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(names).toEqual(['Urgent', 'Work']);
  });

  it('queues one insert mutation carrying the whole definition, so it syncs', () => {
    const a = env.repos.savedFilters.create({ name: 'Urgent', definition: def() }).value;
    const entry = env.outbox().find((o) => o.rowId === a.id)!;
    expect(entry).toMatchObject({ table: 'saved_filters', op: 'insert' });
    expect(entry.data).toMatchObject({ name: 'Urgent', definition: def() });
  });

  it('renames, changes icon and definition, reorders, deletes with undo', () => {
    const a = env.repos.savedFilters.create({ name: 'A', definition: emptyFilter() }).value;
    const b = env.repos.savedFilters.create({ name: 'B', definition: emptyFilter() }).value;
    env.repos.savedFilters.update(a.id, { name: 'A2', icon: 'star', definition: def() });
    expect(env.repos.savedFilters.get(a.id)).toMatchObject({ name: 'A2', icon: 'star' });
    env.repos.savedFilters.reorder(b.id, { afterId: null, beforeId: a.id });
    const order = (
      env.raw.prepare('select name from saved_filters order by position').all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    expect(order).toEqual(['B', 'A2']);
    const { undo } = env.repos.savedFilters.remove(a.id);
    expect(env.repos.savedFilters.get(a.id)).toBeUndefined();
    undo();
    expect(env.repos.savedFilters.get(a.id)).toMatchObject({ name: 'A2' });
  });

  it('rejects bad input at the boundary', () => {
    expect(() => env.repos.savedFilters.create({ name: '', definition: emptyFilter() })).toThrow(
      /Invalid saved view/,
    );
    expect(() =>
      env.repos.savedFilters.create({
        name: 'x',
        definition: { where: { status: 'bogus' } } as never,
      }),
    ).toThrow(/Invalid saved view/);
    expect(() =>
      env.repos.savedFilters.update('00000000-0000-4000-8000-0000000000aa', { name: 'x' }),
    ).toThrow(/not found/);
  });
});

describe('placing a task in a section (list view and board)', () => {
  it('moves across sections between two neighbours in one transaction', () => {
    const p = proj();
    const todo = sec(p.id, 'To do');
    const doing = sec(p.id, 'Doing');
    const a = task('a', { project_id: p.id, section_id: todo.id });
    const b = task('b', { project_id: p.id, section_id: todo.id });
    const x = task('x', { project_id: p.id, section_id: doing.id });
    const y = task('y', { project_id: p.id, section_id: doing.id });
    env.commits.length = 0;
    env.repos.tasks.place(a.id, {
      project_id: p.id,
      section_id: doing.id,
      afterId: x.id,
      beforeId: y.id,
    });
    expect(titles(p.id, todo.id)).toEqual(['b']);
    expect(titles(p.id, doing.id)).toEqual(['x', 'a', 'y']);
    expect(env.commits).toHaveLength(1); // one transaction, one commit
    expect(b).toBeDefined();
  });

  it('reorders inside a section, to the top and to the bottom', () => {
    const p = proj();
    const s = sec(p.id, 'S');
    const [a, b, c] = ['a', 'b', 'c'].map((t) => task(t, { project_id: p.id, section_id: s.id }));
    const at = (id: string, afterId: string | null, beforeId: string | null) =>
      env.repos.tasks.place(id, { project_id: p.id, section_id: s.id, afterId, beforeId });
    at(c!.id, null, a!.id);
    expect(titles(p.id, s.id)).toEqual(['c', 'a', 'b']);
    at(c!.id, b!.id, null);
    expect(titles(p.id, s.id)).toEqual(['a', 'b', 'c']);
  });

  it('places into an empty section and into "No section"', () => {
    const p = proj();
    const s = sec(p.id, 'S');
    const a = task('a', { project_id: p.id, section_id: s.id });
    env.repos.tasks.place(a.id, {
      project_id: p.id,
      section_id: null,
      afterId: null,
      beforeId: null,
    });
    expect(titles(p.id, null)).toEqual(['a']);
    expect(titles(p.id, s.id)).toEqual([]);
  });

  it('moves the subtasks with their parent and refuses to place a subtask', () => {
    const p = proj();
    const s = sec(p.id, 'S');
    const parent = task('parent', { project_id: p.id });
    const child = env.repos.subtasks.add(parent.id, 'child').value;
    env.repos.tasks.place(parent.id, {
      project_id: p.id,
      section_id: s.id,
      afterId: null,
      beforeId: null,
    });
    expect(env.row('tasks', child.id)!).toMatchObject({ project_id: p.id, section_id: s.id });
    expect(() =>
      env.repos.tasks.place(child.id, {
        project_id: p.id,
        section_id: s.id,
        afterId: null,
        beforeId: null,
      }),
    ).toThrow(/stays with its parent/);
  });

  it('refuses a neighbour from another list, a missing section and a deleted task', () => {
    const p = proj();
    const s1 = sec(p.id, 'S1');
    const s2 = sec(p.id, 'S2');
    const a = task('a', { project_id: p.id, section_id: s1.id });
    const other = task('other', { project_id: p.id, section_id: s2.id });
    expect(() =>
      env.repos.tasks.place(a.id, {
        project_id: p.id,
        section_id: s1.id,
        afterId: other.id,
        beforeId: null,
      }),
    ).toThrow(/not in the destination list/);
    expect(() =>
      env.repos.tasks.place(a.id, {
        project_id: p.id,
        section_id: '00000000-0000-4000-8000-0000000000aa',
        afterId: null,
        beforeId: null,
      }),
    ).toThrow();
    env.repos.tasks.remove(other.id);
    expect(() =>
      env.repos.tasks.place(a.id, {
        project_id: p.id,
        section_id: s2.id,
        afterId: other.id,
        beforeId: null,
      }),
    ).toThrow(/not found/);
  });

  it('undoes the whole move', () => {
    const p = proj();
    const s1 = sec(p.id, 'S1');
    const s2 = sec(p.id, 'S2');
    const a = task('a', { project_id: p.id, section_id: s1.id });
    const { undo } = env.repos.tasks.place(a.id, {
      project_id: p.id,
      section_id: s2.id,
      afterId: null,
      beforeId: null,
    });
    undo();
    expect(titles(p.id, s1.id)).toEqual(['a']);
    expect(titles(p.id, s2.id)).toEqual([]);
  });
});

describe('the board drop and the done section (screen 22)', () => {
  const setup = () => {
    const p = proj();
    const todo = sec(p.id, 'To do');
    const done = sec(p.id, 'Done', true);
    return { p, todo, done };
  };
  const drop = (id: string, p: { id: string }, section_id: string | null) =>
    env.repos.tasks.placeOnBoard(id, {
      project_id: p.id,
      section_id,
      afterId: null,
      beforeId: null,
    });

  it('completes a task dropped into a done section', () => {
    const { p, done } = setup();
    const a = task('a', { project_id: p.id });
    drop(a.id, p, done.id);
    expect(env.row('tasks', a.id)!).toMatchObject({ section_id: done.id });
    expect(env.row('tasks', a.id)!.completed_at).not.toBeNull();
    expect(env.rows('task_completions')).toHaveLength(1);
  });

  it('reopens a task dragged out of a done section, and leaves other completed tasks alone', () => {
    const { p, todo, done } = setup();
    const a = task('a', { project_id: p.id });
    drop(a.id, p, done.id);
    drop(a.id, p, todo.id);
    expect(env.row('tasks', a.id)!).toMatchObject({ section_id: todo.id, completed_at: null });

    const finished = task('finished', { project_id: p.id, section_id: todo.id });
    env.repos.tasks.complete(finished.id);
    const doing = sec(p.id, 'Doing');
    drop(finished.id, p, doing.id);
    expect(env.row('tasks', finished.id)!.completed_at).not.toBeNull();
  });

  it('undo reverses both the move and the completion', () => {
    const { p, done } = setup();
    const a = task('a', { project_id: p.id });
    const { undo } = drop(a.id, p, done.id);
    undo();
    expect(env.row('tasks', a.id)!).toMatchObject({ section_id: null, completed_at: null });
    expect(env.rows('task_completions').filter((c) => c.deleted_at === null)).toHaveLength(0);
  });

  it('a recurring task dropped on a done section advances instead of finishing (documented)', () => {
    const { p, done } = setup();
    const r = task('weekly', {
      project_id: p.id,
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' },
    });
    drop(r.id, p, done.id);
    const row = env.row('tasks', r.id)!;
    expect(row.section_id).toBe(done.id);
    expect(row.completed_at).toBeNull();
    expect(row.due_date).toBe('2026-12-08');
  });
});
