import { createEnv, type Env } from '@/test/repoEnv';
import { SAMPLE_TASK_TITLES, type OnboardingInput } from './onboarding';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const answers = (over: Partial<OnboardingInput> = {}): OnboardingInput => ({
  areas: ['Personal', 'Work'],
  workStart: '08:30',
  workEnd: '17:00',
  workDays: [1, 2, 3, 4],
  energyPeak: 'afternoon',
  aiEnabled: false,
  ...over,
});

const names = (table: string) =>
  env
    .rows(table)
    .map((r) => String(r.name))
    .sort();

describe('onboarding repository', () => {
  it('creates a workspace per chosen area, the six categories and three sample Inbox tasks', () => {
    env.repos.onboarding.apply(answers());
    expect(names('workspaces')).toEqual(['Personal', 'Work']);
    expect(env.rows('categories')).toHaveLength(6);
    const tasks = env.rows('tasks');
    expect(tasks.map((t) => t.title).sort()).toEqual([...SAMPLE_TASK_TITLES].sort());
    expect(tasks.every((t) => t.project_id === null)).toBe(true);
  });

  it('turns areas beyond three into projects in Personal', () => {
    env.repos.onboarding.apply(answers({ areas: ['Personal', 'Work', 'Study', 'Health', 'Home'] }));
    expect(names('workspaces')).toEqual(['Personal', 'Study', 'Work']);
    const personal = env.rows('workspaces').find((w) => w.name === 'Personal')!;
    const projects = env.rows('projects');
    expect(projects.map((p) => p.name).sort()).toEqual(['Health', 'Home']);
    expect(projects.every((p) => p.workspace_id === personal.id)).toBe(true);
  });

  it('puts overflow projects in the first workspace when Personal was not chosen', () => {
    env.repos.onboarding.apply(answers({ areas: ['Work', 'Study', 'Health', 'Home'] }));
    const work = env.rows('workspaces').find((w) => w.name === 'Work')!;
    expect(env.rows('projects').every((p) => p.workspace_id === work.id)).toBe(true);
  });

  it('gives a Personal workspace when nothing was chosen', () => {
    env.repos.onboarding.apply(answers({ areas: [] }));
    expect(names('workspaces')).toEqual(['Personal']);
  });

  it('writes the answers to preferences (creating the row if the first pull has not brought it)', () => {
    env.repos.onboarding.apply(answers());
    const prefs = env.rows('user_preferences');
    expect(prefs).toHaveLength(1);
    expect(prefs[0]).toMatchObject({
      work_start: '08:30',
      work_end: '17:00',
      energy_peak: 'afternoon',
      ai_enabled: 0,
    });
    expect(JSON.parse(String(prefs[0]!.work_days))).toEqual([1, 2, 3, 4]);
  });

  it('updates the preferences row that already exists instead of adding another', () => {
    env.repos.bootstrap.seedDefaults();
    env.clearOutbox();
    env.repos.onboarding.apply(answers());
    expect(env.rows('user_preferences')).toHaveLength(1);
    const prefOps = env.outbox().filter((o) => o.table === 'user_preferences');
    expect(prefOps.map((o) => o.op)).toEqual(['update']);
  });

  it('is safe to run twice: nothing is duplicated', () => {
    env.repos.onboarding.apply(answers({ areas: ['Personal', 'Work', 'Study', 'Health'] }));
    env.repos.onboarding.apply(answers({ areas: ['Personal', 'Work', 'Study', 'Health'] }));
    expect(env.rows('workspaces')).toHaveLength(3);
    expect(env.rows('projects')).toHaveLength(1);
    expect(env.rows('categories')).toHaveLength(6);
    expect(env.rows('tasks')).toHaveLength(3);
  });

  it('adds no sample tasks or categories to an account that already has data', () => {
    env.repos.bootstrap.seedDefaults();
    env.repos.tasks.create({ title: 'Mine' });
    env.repos.onboarding.apply(answers());
    expect(env.rows('tasks')).toHaveLength(1);
    expect(env.rows('categories')).toHaveLength(6);
  });

  it('queues everything it writes in the outbox (one write path)', () => {
    env.repos.onboarding.apply(answers());
    const tables = new Set(env.outbox().map((o) => o.table));
    expect([...tables].sort()).toEqual(['categories', 'tasks', 'user_preferences', 'workspaces']);
  });
});
