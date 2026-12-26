import { emptyFilter, filterDefinitionSchema, smartListDefinition } from '@cadence/shared';
import { createEnv, type Env } from '@/test/repoEnv';
import { listProjects, listSavedViews, listSections } from './lookups';
import { filterTasks, likePattern, searchEverything, searchWords } from './search';
import { buildProjectColumns, dropNeighbours } from './views';
import { projectTasks } from './tasks';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

// The test clock is Tuesday 1 December 2026, 10:00 UTC.
const NOW = { date: '2026-12-01', time: '10:00' };
const db = () => env.ctx.db;
const task = (title: string, extra = {}) => env.repos.tasks.create({ title, ...extra }).value;
const def = (where: object = {}, rest: object = {}) =>
  filterDefinitionSchema.parse({ where, ...rest });
const find = (where: object = {}, rest: object = {}) =>
  filterTasks(db(), def(where, rest), NOW).map((t) => t.title);

describe('search words and patterns', () => {
  it('splits on whitespace and caps the word count', () => {
    expect(searchWords('  buy   milk ')).toEqual(['buy', 'milk']);
    expect(searchWords(undefined)).toEqual([]);
    expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
  });

  it('escapes LIKE wildcards so a typed % or _ is just a character', () => {
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});

describe('text search over titles, notes and comments (T-15)', () => {
  it('finds a word in the title, the notes or a comment, ignoring case', () => {
    task('Quarterly REPORT');
    task('Plan trip', { notes: 'include the report from May' });
    const c = task('Unrelated');
    env.repos.comments.add({ task_id: c.id, body: 'remember the report' });
    task('Something else entirely');
    expect(find({ text: 'report' }).sort()).toEqual(['Plan trip', 'Quarterly REPORT', 'Unrelated']);
  });

  it('needs every word, in any order and in any of the three fields', () => {
    const a = task('Budget review');
    env.repos.comments.add({ task_id: a.id, body: 'send to Dana' });
    task('Budget only');
    task('Dana only');
    expect(find({ text: 'dana budget' })).toEqual(['Budget review']);
  });

  it('ranks a title match above a match in notes or comments', () => {
    task('Alpha', { notes: 'mentions invoice' });
    task('Invoice for March');
    expect(find({ text: 'invoice' })).toEqual(['Invoice for March', 'Alpha']);
  });

  it('treats % and _ literally', () => {
    task('Save 50% now');
    task('Save 50 now');
    task('snake_case name');
    task('snakeXcase name');
    expect(find({ text: '50%' })).toEqual(['Save 50% now']);
    expect(find({ text: 'snake_case' })).toEqual(['snake_case name']);
  });

  it('does not find deleted tasks or subtasks, and keeps archived ones behind the filter', () => {
    const gone = task('report gone');
    env.repos.tasks.remove(gone.id);
    const parent = task('Parent');
    env.repos.subtasks.add(parent.id, 'report step');
    const archived = task('report archived');
    env.repos.tasks.archive(archived.id);
    task('report open');
    expect(find({ text: 'report' })).toEqual(['report open']);
    expect(find({ text: 'report', includeArchived: true }).sort()).toEqual([
      'report archived',
      'report open',
    ]);
  });
});

describe('filter conditions (screen 24)', () => {
  it('status: open, completed, all', () => {
    task('open');
    const done = task('done');
    env.repos.tasks.complete(done.id);
    expect(find({})).toEqual(['open']);
    expect(find({ status: 'completed' })).toEqual(['done']);
    expect(find({ status: 'all' }).sort()).toEqual(['done', 'open']);
  });

  it('priority is any-of', () => {
    task('p0');
    task('p2', { priority: 2 });
    task('p4', { priority: 4 });
    expect(find({ priorities: [2, 4] }).sort()).toEqual(['p2', 'p4']);
  });

  it('date ranges resolve against today, for due or planned', () => {
    task('today', { due_date: '2026-12-01' });
    task('in6', { due_date: '2026-12-07' });
    task('in7', { due_date: '2026-12-08' });
    task('planned', { planned_date: '2026-12-03' });
    task('nodate');
    expect(find({ date: { field: 'due', preset: 'today' } })).toEqual(['today']);
    expect(find({ date: { field: 'due', preset: 'next7' } }).sort()).toEqual(['in6', 'today']);
    expect(find({ date: { field: 'planned', preset: 'next7' } })).toEqual(['planned']);
    expect(find({ date: { field: 'due', preset: 'nodate' } }).sort()).toEqual([
      'nodate',
      'planned',
    ]);
    expect(
      find({
        date: { field: 'due', preset: 'custom', from: '2026-12-07', to: '2026-12-08' },
      }).sort(),
    ).toEqual(['in6', 'in7']);
    expect(find({ date: { field: 'due', preset: 'custom', to: '2026-12-01' } })).toEqual(['today']);
  });

  it('overdue follows the Today rules: past deadline, passed time today, slipped plan; open only', () => {
    task('yesterday', { due_date: '2026-11-30' });
    task('earlier today', { due_date: '2026-12-01', due_time: '09:00' });
    task('later today', { due_date: '2026-12-01', due_time: '17:00' });
    task('all day today', { due_date: '2026-12-01' });
    task('slipped plan', { planned_date: '2026-11-29' });
    task('tomorrow', { due_date: '2026-12-02' });
    const done = task('finished late', { due_date: '2026-11-20' });
    env.repos.tasks.complete(done.id);
    const overdue = find({ date: { field: 'due', preset: 'overdue' } });
    expect(overdue.sort()).toEqual(['earlier today', 'slipped plan', 'yesterday']);
    expect(find({ status: 'all', date: { field: 'due', preset: 'overdue' } })).not.toContain(
      'finished late',
    );
  });

  it('workspace, project (including the Inbox) and category', () => {
    const w1 = env.repos.workspaces.create({ name: 'W1' }).value;
    const w2 = env.repos.workspaces.create({ name: 'W2' }).value;
    const p1 = env.repos.projects.create({ workspace_id: w1.id, name: 'P1' }).value;
    const p2 = env.repos.projects.create({ workspace_id: w2.id, name: 'P2' }).value;
    const cat = env.repos.categories.create({ name: 'Admin' }).value;
    task('in p1', { project_id: p1.id });
    task('in p2', { project_id: p2.id, category_id: cat.id });
    task('inbox');
    expect(find({ workspaceId: w1.id })).toEqual(['in p1']);
    expect(find({ projectIds: [p2.id] })).toEqual(['in p2']);
    expect(find({ projectIds: [p1.id, 'inbox'] }).sort()).toEqual(['in p1', 'inbox']);
    expect(find({ categoryIds: [cat.id] })).toEqual(['in p2']);
  });

  it('tags: any and all', () => {
    const a = env.repos.tags.create({ name: 'a' }).value;
    const b = env.repos.tags.create({ name: 'b' }).value;
    task('both', { tag_ids: [a.id, b.id] });
    task('only a', { tag_ids: [a.id] });
    task('none');
    expect(find({ tagIds: [a.id, b.id], tagMode: 'any' }).sort()).toEqual(['both', 'only a']);
    expect(find({ tagIds: [a.id, b.id], tagMode: 'all' })).toEqual(['both']);
  });

  it('has reminder, recurring, has attachment (true and false)', () => {
    task('rem', {
      due_date: '2026-12-05',
      due_time: '09:00',
      reminders: [{ kind: 'relative', offset_min: 10 }],
    });
    task('rec', { due_date: '2026-12-05', recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' } });
    const att = task('att');
    env.raw
      .prepare(
        `insert into attachments (id, user_id, created_at, updated_at, server_updated_at, task_id, storage_path, file_name, mime_type, size_bytes)
         values ('att-1', ?, '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z', ?, 'p', 'f.png', 'image/png', 10)`,
      )
      .run(env.ctx.userId, att.id);
    task('plain');
    expect(find({ hasReminder: true })).toEqual(['rem']);
    expect(find({ hasReminder: false }).sort()).toEqual(['att', 'plain', 'rec']);
    expect(find({ recurring: true })).toEqual(['rec']);
    expect(find({ recurring: false }).sort()).toEqual(['att', 'plain', 'rem']);
    expect(find({ hasAttachment: true })).toEqual(['att']);
  });

  it('combines conditions with AND, and sorts', () => {
    task('b high', { priority: 3, due_date: '2026-12-05' });
    task('a high', { priority: 3, due_date: '2026-12-02' });
    task('low', { priority: 1, due_date: '2026-12-02' });
    expect(find({ priorities: [3] }, { sort: 'due' })).toEqual(['a high', 'b high']);
    expect(find({ priorities: [3] }, { sort: 'title' })).toEqual(['a high', 'b high']);
    expect(find({}, { sort: 'priority' })[2]).toBe('low');
    expect(
      find({ priorities: [3], date: { field: 'due', preset: 'custom', to: '2026-12-02' } }),
    ).toEqual(['a high']);
  });

  it('every smart list runs and returns what its name says', () => {
    task('late', { due_date: '2026-11-30', priority: 4 });
    task('someday');
    const done = task('done');
    env.repos.tasks.complete(done.id);
    const names = (id: Parameters<typeof smartListDefinition>[0]) =>
      filterTasks(db(), smartListDefinition(id), NOW).map((t) => t.title);
    expect(names('overdue')).toEqual(['late']);
    expect(names('high-priority')).toEqual(['late']);
    expect(names('no-date')).toEqual(['someday']);
    expect(names('recently-completed')).toEqual(['done']);
  });

  it('limit caps the rows', () => {
    for (let i = 0; i < 5; i++) task(`t${i}`);
    expect(filterTasks(db(), emptyFilter(), NOW, { limit: 3 })).toHaveLength(3);
  });
});

describe('search across tasks, projects and tags', () => {
  it('finds projects and tags by name as well as tasks', () => {
    const w = env.repos.workspaces.create({ name: 'W' }).value;
    env.repos.projects.create({ workspace_id: w.id, name: 'Website redesign' });
    const old = env.repos.projects.create({ workspace_id: w.id, name: 'Old website' }).value;
    env.repos.projects.archive(old.id);
    env.repos.tags.create({ name: 'web' });
    env.repos.tags.create({ name: 'home' });
    task('Fix website footer');
    const r = searchEverything(db(), def({ text: 'web' }), NOW);
    expect(r.tasks.map((t) => t.title)).toEqual(['Fix website footer']);
    expect(r.projects.map((p) => p.name)).toEqual(['Website redesign']);
    expect(r.tags.map((t) => t.name)).toEqual(['web']);
    const withArchived = searchEverything(db(), def({ text: 'web', includeArchived: true }), NOW);
    expect(withArchived.projects.map((p) => p.name).sort()).toEqual([
      'Old website',
      'Website redesign',
    ]);
  });

  it('returns no projects or tags when there is no text', () => {
    task('x');
    const r = searchEverything(db(), def({}), NOW);
    expect(r.projects).toEqual([]);
    expect(r.tags).toEqual([]);
    expect(r.tasks).toHaveLength(1);
  });
});

describe('saved views (read side)', () => {
  it('lists them in order with parsed definitions; a damaged one reads as null', () => {
    env.repos.savedFilters.create({ name: 'Urgent', definition: def({ priorities: [4] }) });
    const v = env.repos.savedFilters.create({ name: 'Broken', definition: emptyFilter() }).value;
    env.raw
      .prepare('update saved_filters set definition = ? where id = ?')
      .run('{"where":{"status":"nope"}}', v.id);
    const views = listSavedViews(db());
    expect(views.map((x) => x.name)).toEqual(['Urgent', 'Broken']);
    expect(views[0]!.definition!.where.priorities).toEqual([4]);
    expect(views[1]!.definition).toBeNull();
  });
});

describe('project progress and columns (O-05, screen 19)', () => {
  function project() {
    const w = env.repos.workspaces.create({ name: 'W' }).value;
    const p = env.repos.projects.create({ workspace_id: w.id, name: 'P' }).value;
    return p;
  }

  it('progress counts completed over all non-archived top-level tasks, and the next deadline', () => {
    const p = project();
    const mk = (title: string, extra = {}) => task(title, { project_id: p.id, ...extra });
    const a = mk('a', { due_date: '2026-12-09' });
    mk('b', { due_date: '2026-12-04' });
    mk('c');
    const d = mk('d');
    const sub = env.repos.subtasks.add(a.id, 'subtask (not counted)').value;
    env.repos.tasks.complete(d.id);
    env.repos.tasks.complete(sub.id);
    const gone = mk('deleted');
    env.repos.tasks.remove(gone.id);
    const archived = mk('archived');
    env.repos.tasks.archive(archived.id);
    task('elsewhere');
    const item = listProjects(db()).find((x) => x.id === p.id)!;
    expect(item).toMatchObject({ open_count: 3, done_count: 1, next_due: '2026-12-04' });
  });

  it('a project with no tasks has zero counts and no next deadline', () => {
    const p = project();
    expect(listProjects(db()).find((x) => x.id === p.id)).toMatchObject({
      open_count: 0,
      done_count: 0,
      next_due: null,
    });
  });

  it('builds one column per section; "No section" first and only when needed', () => {
    const p = project();
    const todo = env.repos.sections.create({ project_id: p.id, name: 'To do' }).value;
    const done = env.repos.sections.create({
      project_id: p.id,
      name: 'Done',
      is_done_section: true,
    }).value;
    task('loose', { project_id: p.id });
    task('a', { project_id: p.id, section_id: todo.id });
    const b = task('b', { project_id: p.id, section_id: done.id });
    env.repos.tasks.complete(b.id);
    const cols = buildProjectColumns(
      listSections(db(), p.id),
      projectTasks(db(), p.id, { includeCompleted: true }),
    );
    expect(cols.map((c) => [c.name, c.isDone, c.tasks.map((t) => t.title)])).toEqual([
      ['No section', false, ['loose']],
      ['To do', false, ['a']],
      ['Done', true, ['b']],
    ]);
    env.repos.tasks.remove(env.rows('tasks').find((t) => t.title === 'loose')!.id as string);
    const without = buildProjectColumns(
      listSections(db(), p.id),
      projectTasks(db(), p.id, { includeCompleted: true }),
    );
    expect(without.map((c) => c.name)).toEqual(['To do', 'Done']);
  });

  it('a project with no sections shows its tasks in a single "No section" column', () => {
    const p = project();
    task('x', { project_id: p.id });
    const cols = buildProjectColumns([], projectTasks(db(), p.id));
    expect(cols).toHaveLength(1);
    expect(cols[0]!.tasks).toHaveLength(1);
    expect(buildProjectColumns([], [])).toHaveLength(1); // an empty project still has somewhere to drop
  });

  it('a task whose section is unknown is shown under "No section"', () => {
    const p = project();
    const s = env.repos.sections.create({ project_id: p.id, name: 'S' }).value;
    task('t', { project_id: p.id, section_id: s.id });
    const tasks = projectTasks(db(), p.id);
    expect(buildProjectColumns([], tasks)[0]!.tasks).toHaveLength(1);
  });

  it('turns a drop index into the neighbours it lands between, ignoring the dragged card', () => {
    const col = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(dropNeighbours(col, 0, 'x')).toEqual({ afterId: null, beforeId: 'a' });
    expect(dropNeighbours(col, 2, 'x')).toEqual({ afterId: 'b', beforeId: 'c' });
    expect(dropNeighbours(col, 3, 'x')).toEqual({ afterId: 'c', beforeId: null });
    expect(dropNeighbours(col, 99, 'x')).toEqual({ afterId: 'c', beforeId: null });
    expect(dropNeighbours(col, -4, 'x')).toEqual({ afterId: null, beforeId: 'a' });
    // The dragged card is already in this column: index counts the others only.
    expect(dropNeighbours(col, 1, 'a')).toEqual({ afterId: 'b', beforeId: 'c' });
    expect(dropNeighbours([], 0, 'x')).toEqual({ afterId: null, beforeId: null });
  });
});

describe('speed on the 5,000-task seed (target: under 100 ms)', () => {
  it('searches titles, notes and comments, and runs filters, within the budget', () => {
    env.repos.dev.seedTasks(5000);
    const time = (label: string, fn: () => unknown) => {
      fn(); // warm the statement cache
      const runs = Array.from({ length: 7 }, () => {
        const t = performance.now();
        fn();
        return performance.now() - t;
      }).sort((a, b) => a - b);
      // The median, not the worst run: the whole suite runs in parallel and one run can lose its CPU slice.
      const median = runs[3]!;
      console.log(`${label}: median of 7 = ${median.toFixed(1)} ms (worst ${runs[6]!.toFixed(1)})`);
      return median;
    };
    const results = [
      time('search "report" (title, notes, comments)', () =>
        searchEverything(db(), def({ text: 'report' }), NOW),
      ),
      time('search "seed comment" (comment-only match)', () =>
        searchEverything(db(), def({ text: 'seed comment' }), NOW),
      ),
      time('search "zzzz" (no match: full scan)', () =>
        searchEverything(db(), def({ text: 'zzzz' }), NOW),
      ),
      time('search two words + priority + date filter', () =>
        searchEverything(
          db(),
          def({
            text: 'review report',
            priorities: [3, 4],
            date: { field: 'due', preset: 'next30' },
          }),
          NOW,
        ),
      ),
      time('filter only (overdue)', () => filterTasks(db(), smartListDefinition('overdue'), NOW)),
      time('saved view: all open tasks, sorted by due', () =>
        filterTasks(db(), def({}, { sort: 'due' }), NOW),
      ),
    ];
    // Node's SQLite on a desktop CPU. The phone is slower, so this proves the query shape, not the on-device time.
    for (const ms of results) expect(ms).toBeLessThan(100);
  });
});
