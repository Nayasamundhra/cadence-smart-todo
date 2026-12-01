import { createEnv, type Env } from '@/test/repoEnv';
import {
  archivedTasks,
  completedBetween,
  completedTasks,
  getTaskItem,
  inboxCount,
  inboxTasks,
  openTasks,
  projectTasks,
  subtaskItems,
  todayCandidates,
  upcomingCandidates,
} from './tasks';
import {
  listCategories,
  listProjects,
  listSections,
  listTags,
  listWorkspaces,
  tagsOfTask,
} from './lookups';
import { buildUpcoming, groupTasks, groupToday, sortTasks } from './views';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const NOW = { date: '2026-12-01', time: '10:00' };
const task = (title: string, extra = {}) => env.repos.tasks.create({ title, ...extra }).value;
const titles = (items: { title: string }[]) => items.map((t) => t.title);
const db = () => env.ctx.db;

function setup() {
  const ws = env.repos.workspaces.create({ name: 'Work' }).value;
  const p = env.repos.projects.create({ workspace_id: ws.id, name: 'Alpha', color: 'plum' }).value;
  return { ws, p };
}

describe('task item queries', () => {
  it('returns the row data with counts, first tag and project in one pass', () => {
    const { p } = setup();
    const t = task('Parent', { project_id: p.id });
    const a = env.repos.subtasks.add(t.id, 'a').value;
    env.repos.subtasks.add(t.id, 'b');
    env.repos.tasks.complete(a.id);
    const tagB = env.repos.tags.create({ name: 'bravo' }).value;
    const tagA = env.repos.tags.create({ name: 'alpha' }).value;
    env.repos.tags.attach(t.id, tagB.id);
    env.repos.tags.attach(t.id, tagA.id);
    env.repos.comments.add({ task_id: t.id, body: 'c' });
    const item = getTaskItem(db(), t.id)!;
    expect(item).toMatchObject({
      title: 'Parent', project_name: 'Alpha', project_color: 'plum', sub_total: 2, sub_done: 1,
      first_tag: 'alpha', comment_count: 1, attachment_count: 0,
    }); // prettier-ignore
    expect(getTaskItem(db(), 'missing')).toBeUndefined();
  });

  it('inbox lists open top-level tasks with no project, in manual order, and counts them', () => {
    const { p } = setup();
    const a = task('A');
    task('B');
    task('In project', { project_id: p.id });
    const done = task('Done');
    env.repos.tasks.complete(done.id);
    const arch = task('Archived');
    env.repos.tasks.archive(arch.id);
    const gone = task('Gone');
    env.repos.tasks.remove(gone.id);
    env.repos.subtasks.add(a.id, 'sub');
    expect(titles(inboxTasks(db()))).toEqual(['A', 'B']);
    expect(inboxCount(db())).toBe(2);
  });

  it('open tasks can be limited to a workspace', () => {
    const { ws, p } = setup();
    task('Inbox task');
    task('Work task', { project_id: p.id });
    expect(titles(openTasks(db())).sort()).toEqual(['Inbox task', 'Work task']);
    expect(titles(openTasks(db(), { workspaceId: ws.id }))).toEqual(['Work task']);
  });

  it('project tasks can include completed ones', () => {
    const { p } = setup();
    const a = task('A', { project_id: p.id });
    task('B', { project_id: p.id });
    env.repos.tasks.complete(a.id);
    expect(titles(projectTasks(db(), p.id))).toEqual(['B']);
    expect(titles(projectTasks(db(), p.id, { includeCompleted: true }))).toEqual(['A', 'B']);
  });

  it('today candidates are open tasks planned or due on or before today', () => {
    task('Past due', { due_date: '2026-11-20' });
    task('Due today', { due_date: '2026-12-01' });
    task('Planned today', { planned_date: '2026-12-01' });
    task('Planned yesterday', { planned_date: '2026-11-30' });
    task('Tomorrow', { due_date: '2026-12-02' });
    task('No date');
    expect(titles(todayCandidates(db(), '2026-12-01')).sort()).toEqual([
      'Due today',
      'Past due',
      'Planned today',
      'Planned yesterday',
    ]);
  });

  it('upcoming candidates include later tasks and every recurring task', () => {
    task('Tomorrow', { due_date: '2026-12-02' });
    task('Planned later', { planned_date: '2026-12-09' });
    task('Past recurring', {
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    });
    task('Today only', { due_date: '2026-12-01' });
    expect(titles(upcomingCandidates(db(), '2026-12-01'))).toEqual([
      'Past recurring',
      'Tomorrow',
      'Planned later',
    ]);
  });

  it('completed tasks are newest first and paged; archived have their own list', () => {
    const ts = ['A', 'B', 'C'].map((n) => task(n));
    for (const t of ts) {
      env.repos.tasks.complete(t.id);
      env.advanceMinutes(1);
    }
    expect(titles(completedTasks(db(), { limit: 2, offset: 0 }))).toEqual(['C', 'B']);
    expect(titles(completedTasks(db(), { limit: 2, offset: 2 }))).toEqual(['A']);
    const x = task('X');
    env.repos.tasks.archive(x.id);
    expect(titles(archivedTasks(db(), { limit: 10, offset: 0 }))).toEqual(['X']);
    expect(titles(completedTasks(db(), { limit: 10, offset: 0 }))).not.toContain('X');
  });

  it('done-in-range uses completion time', () => {
    const a = task('A');
    env.repos.tasks.complete(a.id);
    expect(
      titles(completedBetween(db(), '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z')),
    ).toEqual(['A']);
    expect(completedBetween(db(), '2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z')).toEqual(
      [],
    );
  });

  it('subtasks of a task come back in manual order, open and done', () => {
    const p = task('P');
    const a = env.repos.subtasks.add(p.id, 'a').value;
    env.repos.subtasks.add(p.id, 'b');
    env.repos.tasks.complete(a.id);
    expect(titles(subtaskItems(db(), p.id))).toEqual(['a', 'b']);
  });
});

describe('lookup queries', () => {
  it('lists workspaces, projects with counts, sections, categories and tags with usage', () => {
    const { ws, p } = setup();
    const s = env.repos.sections.create({ project_id: p.id, name: 'Doing' }).value;
    const t1 = task('1', { project_id: p.id });
    const t2 = task('2', { project_id: p.id });
    env.repos.tasks.complete(t2.id);
    const cat = env.repos.categories.create({ name: 'Deep' }).value;
    env.repos.tasks.update(t1.id, { category_id: cat.id });
    const tag = env.repos.tags.create({ name: 'x' }).value;
    env.repos.tags.attach(t1.id, tag.id);
    expect(listWorkspaces(db())).toMatchObject([{ id: ws.id, name: 'Work' }]);
    expect(listProjects(db())).toMatchObject([
      { id: p.id, workspace_name: 'Work', open_count: 1, done_count: 1 },
    ]);
    expect(listSections(db(), p.id)).toMatchObject([
      { id: s.id, name: 'Doing', is_done_section: 0 },
    ]);
    expect(listCategories(db())).toMatchObject([{ id: cat.id, usage: 1 }]);
    expect(listTags(db())).toMatchObject([{ id: tag.id, usage: 1 }]);
    expect(tagsOfTask(db(), t1.id)).toMatchObject([{ id: tag.id }]);
    expect(tagsOfTask(db(), t2.id)).toEqual([]);
  });
});

describe('Today grouping', () => {
  it('splits overdue and today, oldest deadline first, and ignores the rest', () => {
    task('Today B', { due_date: '2026-12-01', due_time: '17:00' });
    task('Overdue newer', { due_date: '2026-11-30' });
    task('Overdue older', { due_date: '2026-11-20' });
    task('Today A', { planned_date: '2026-12-01' });
    task('Slipped plan', { planned_date: '2026-11-29' });
    task('Due earlier today', { due_date: '2026-12-01', due_time: '09:00' });
    const g = groupToday(todayCandidates(db(), NOW.date), NOW);
    expect(titles(g.overdue)).toEqual([
      'Overdue older',
      'Slipped plan',
      'Overdue newer',
      'Due earlier today',
    ]);
    expect(titles(g.today)).toEqual(['Today B', 'Today A']);
  });
});

describe('Upcoming', () => {
  it('groups by day for 30 days then by month, with the day titles', () => {
    task('Tomorrow', { due_date: '2026-12-02' });
    task('Also tomorrow', { planned_date: '2026-12-02' });
    task('Friday', { due_date: '2026-12-04', due_time: '09:00' });
    task('Far away', { due_date: '2027-03-15' });
    task('Far away 2', { due_date: '2027-03-20' });
    const s = buildUpcoming(upcomingCandidates(db(), NOW.date), NOW);
    expect(s.map((x) => [x.key, x.title, x.entries.length])).toEqual([
      ['2026-12-02', 'Tomorrow · Wed 2 Dec', 2],
      ['2026-12-04', 'Fri 4 Dec', 1],
      ['2027-03', 'March 2027', 2],
    ]);
    expect(s[2]!.date).toBe('2027-03-01');
  });

  it('shows later occurrences of a recurring task as virtual entries, without creating rows', () => {
    const t = task('Weekly', {
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' },
    });
    const before = env.rows('tasks').length;
    const s = buildUpcoming(upcomingCandidates(db(), NOW.date), NOW);
    const dates = s.flatMap((x) =>
      x.entries.filter((e) => e.task.id === t.id).map((e) => [e.date, e.virtual]),
    );
    expect(dates.slice(0, 3)).toEqual([
      ['2026-12-08', true],
      ['2026-12-15', true],
      ['2026-12-22', true],
    ]);
    expect(env.rows('tasks')).toHaveLength(before);
  });

  it('lists a future recurring task once for its real date and then virtually', () => {
    task('Future', {
      due_date: '2026-12-03',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    });
    const entries = buildUpcoming(upcomingCandidates(db(), NOW.date), NOW).flatMap(
      (s) => s.entries,
    );
    expect(entries.slice(0, 3).map((e) => [e.date, e.virtual])).toEqual([
      ['2026-12-03', false],
      ['2026-12-04', true],
      ['2026-12-05', true],
    ]);
  });

  it('is empty when nothing is coming up', () => {
    expect(buildUpcoming(upcomingCandidates(db(), NOW.date), NOW)).toEqual([]);
  });
});

describe('All tasks grouping and sorting', () => {
  it('sorts by manual order, due date, priority, creation and title', () => {
    const a = task('b task', { priority: 1, due_date: '2026-12-09' });
    env.advanceMinutes(1);
    const b = task('A task', { priority: 4 });
    env.advanceMinutes(1);
    const c = task('c task', { priority: 2, due_date: '2026-12-03' });
    const items = openTasks(db());
    expect(titles(sortTasks(items, 'manual'))).toEqual(['b task', 'A task', 'c task']);
    expect(titles(sortTasks(items, 'due'))).toEqual(['c task', 'b task', 'A task']);
    expect(titles(sortTasks(items, 'priority'))).toEqual(['A task', 'c task', 'b task']);
    expect(titles(sortTasks(items, 'created'))).toEqual(['c task', 'A task', 'b task']);
    expect(titles(sortTasks(items, 'title'))).toEqual(['A task', 'b task', 'c task']);
    expect([a, b, c]).toHaveLength(3);
  });

  it('groups by project (Inbox first), priority (urgent first), category and due date', () => {
    const { p } = setup();
    const cat = env.repos.categories.create({ name: 'Deep' }).value;
    task('Inbox', { priority: 0 });
    task('Proj', { project_id: p.id, priority: 4, category_id: cat.id, due_date: '2026-11-30' });
    task('Today', { due_date: '2026-12-01', priority: 4 });
    task('Tomorrow', { due_date: '2026-12-02' });
    task('Later', { due_date: '2026-12-18' });
    const items = openTasks(db());
    const names = new Map([[cat.id, 'Deep']]);
    expect(groupTasks(items, 'project', NOW).map((g) => g.title)).toEqual(['Inbox', 'Alpha']);
    expect(groupTasks(items, 'priority', NOW).map((g) => g.title)).toEqual([
      'Urgent',
      'No priority',
    ]);
    expect(groupTasks(items, 'category', NOW, names).map((g) => g.title)).toEqual([
      'No category',
      'Deep',
    ]);
    expect(groupTasks(items, 'due', NOW).map((g) => g.title)).toEqual([
      'Overdue',
      'Today',
      'Tomorrow',
      'Fri 18 Dec',
      'No date',
    ]);
  });
});
