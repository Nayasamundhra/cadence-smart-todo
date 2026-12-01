import { createEnv, type Env } from '@/test/repoEnv';
import { listProjects, listTags } from '../queries/lookups';
import {
  archivedTasks,
  completedTasks,
  getTaskItem,
  inboxTasks,
  openTasks,
  projectTasks,
  todayCandidates,
  upcomingCandidates,
} from '../queries/tasks';
import { buildUpcoming, groupTasks, groupToday, sortTasks } from '../queries/views';
import { clearSeed, seedTasks } from './devSeed';

jest.setTimeout(60_000);

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const NOW = { date: '2026-12-01', time: '10:00' };

function timed<T>(label: string, fn: () => T, log: string[]): T {
  const start = performance.now();
  const result = fn();
  log.push(`${label}: ${(performance.now() - start).toFixed(1)} ms`);
  return result;
}

describe('dev seed (5,000 tasks)', () => {
  it('creates the requested number of valid top-level tasks, with subtasks, projects and tags', () => {
    const r = seedTasks(env.ctx, 5000);
    expect(r).toMatchObject({ tasks: 5000, projects: 10 });
    expect(r.subtasks).toBeGreaterThan(500);
    const count = (sql: string) => (env.raw.prepare(sql).get() as { n: number }).n;
    expect(count('select count(*) as n from tasks where parent_task_id is null')).toBe(5000);
    expect(count('select count(*) as n from tasks where parent_task_id is not null')).toBe(
      r.subtasks,
    );
    expect(count("select count(*) as n from tasks where source != 'import'")).toBe(0);
    expect(count('select count(*) as n from projects')).toBe(10);
    expect(count('select count(*) as n from sections')).toBe(30);
    expect(count('select count(*) as n from tags')).toBe(12);
  });

  it('does not queue anything for sync', () => {
    seedTasks(env.ctx, 200);
    expect(env.outbox()).toEqual([]);
  });

  it('is reproducible from its seed and differs between seeds', () => {
    const a = seedTasks(env.ctx, 50, 1);
    const titlesA = (
      env.raw
        .prepare('select title from tasks where parent_task_id is null order by position')
        .all() as { title: string }[]
    ).map((t) => t.title.replace(/ \d+$/, ''));
    clearSeed(env.ctx);
    const b = seedTasks(env.ctx, 50, 1);
    const titlesB = (
      env.raw
        .prepare('select title from tasks where parent_task_id is null order by position')
        .all() as { title: string }[]
    ).map((t) => t.title.replace(/ \d+$/, ''));
    expect(a).toEqual(b);
    expect(titlesA).toEqual(titlesB);
    clearSeed(env.ctx);
    seedTasks(env.ctx, 50, 2);
    const titlesC = (
      env.raw
        .prepare('select title from tasks where parent_task_id is null order by position')
        .all() as { title: string }[]
    ).map((t) => t.title.replace(/ \d+$/, ''));
    expect(titlesC).not.toEqual(titlesA);
  });

  it('can be cleared completely and leaves real data alone', () => {
    const real = env.repos.tasks.create({ title: 'Mine' }).value;
    seedTasks(env.ctx, 300);
    clearSeed(env.ctx);
    for (const table of ['tasks', 'projects', 'sections', 'tags', 'task_tags', 'workspaces']) {
      const n = (env.raw.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
      expect(n).toBe(table === 'tasks' ? 1 : 0);
    }
    expect(env.row('tasks', real.id)).toBeDefined();
  });

  it('keeps every list query fast with 5,000 tasks', () => {
    seedTasks(env.ctx, 5000);
    const db = env.ctx.db;
    const log: string[] = [];
    const firstProject = listProjects(db)[0]!.id;

    const inbox = timed('inbox', () => inboxTasks(db), log);
    const open = timed('all open', () => openTasks(db), log);
    timed(
      'all open, grouped by project + sorted',
      () => groupTasks(sortTasks(open, 'due'), 'project', NOW),
      log,
    );
    const today = timed(
      'today candidates + grouping',
      () => groupToday(todayCandidates(db, NOW.date), NOW),
      log,
    );
    timed(
      'upcoming (with recurring expansion)',
      () => buildUpcoming(upcomingCandidates(db, NOW.date), NOW),
      log,
    );
    timed('completed, first page of 50', () => completedTasks(db, { limit: 50, offset: 0 }), log);
    timed(
      'completed, page at offset 500',
      () => completedTasks(db, { limit: 50, offset: 500 }),
      log,
    );
    timed('archived page', () => archivedTasks(db, { limit: 50, offset: 0 }), log);
    timed('one project', () => projectTasks(db, firstProject), log);
    timed('one task item', () => getTaskItem(db, inbox[0]!.id), log);
    timed('project list with counts', () => listProjects(db), log);
    timed('tag list with usage', () => listTags(db), log);

    expect(inbox.length).toBeGreaterThan(500);
    expect(open.length).toBeGreaterThan(3000);
    expect(today.overdue.length + today.today.length).toBeGreaterThan(0);
    // Not a frame-rate test (that needs a device): it guards against a query that scans per row.
    console.log(`Query timings on 5,000 tasks (Node SQLite):\n  ${log.join('\n  ')}`);
    for (const line of log) expect(Number(line.match(/: ([\d.]+) ms/)![1])).toBeLessThan(750);
  });

  it('keeps a single write fast on a large database', () => {
    seedTasks(env.ctx, 5000);
    const start = performance.now();
    const created = env.repos.tasks.create({ title: 'New one', due_date: '2026-12-02' }).value;
    env.repos.tasks.complete(created.id);
    env.repos.tasks.update(created.id, { priority: 3 });
    expect(performance.now() - start).toBeLessThan(500);
  });
});
