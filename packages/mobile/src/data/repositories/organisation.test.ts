import { DEFAULT_CATEGORIES } from './bootstrap';
import { createEnv, type Env } from '@/test/repoEnv';

let env: Env;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(() => env.close());

const ws = (name = 'Work') => env.repos.workspaces.create({ name }).value;
const proj = (workspace_id: string, name = 'P') =>
  env.repos.projects.create({ workspace_id, name }).value;
const sec = (project_id: string, name = 'S') =>
  env.repos.sections.create({ project_id, name }).value;
const task = (title: string, extra = {}) => env.repos.tasks.create({ title, ...extra }).value;
const order = (table: string, where = '1=1') =>
  (
    env.raw.prepare(`select name from ${table} where ${where} order by position`).all() as {
      name: string;
    }[]
  ).map((r) => r.name);

describe('categories (O-06)', () => {
  it('creates with defaults, in order, and refuses duplicate names ignoring case', () => {
    const a = env.repos.categories.create({ name: 'Deep work' }).value;
    env.repos.categories.create({ name: 'Admin', color: 'amber', icon: 'clipboard' });
    expect(a).toMatchObject({ color: 'slate', icon: 'tag' });
    expect(order('categories')).toEqual(['Deep work', 'Admin']);
    expect(() => env.repos.categories.create({ name: 'ADMIN' })).toThrow(/already exists/);
    expect(env.repos.categories.get(a.id)).toBeDefined();
  });

  it('updates and reorders', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => env.repos.categories.create({ name }).value);
    env.repos.categories.update(a!.id, { name: 'A', color: 'plum' });
    expect(env.repos.categories.get(a!.id)).toMatchObject({ name: 'A', color: 'plum' });
    expect(() => env.repos.categories.update(a!.id, { name: 'B' })).toThrow(/already exists/);
    env.repos.categories.reorder(c!.id, { afterId: null, beforeId: a!.id });
    expect(order('categories')).toEqual(['c', 'A', 'b']);
    expect(b).toBeDefined();
  });

  it('counts usage and on delete clears the label from tasks, with undo', () => {
    const cat = env.repos.categories.create({ name: 'x' }).value;
    const t1 = task('1', { category_id: cat.id });
    task('2', { category_id: cat.id });
    const gone = task('3', { category_id: cat.id });
    env.repos.tasks.remove(gone.id);
    expect(env.repos.categories.usage(cat.id)).toBe(2);
    const { undo } = env.repos.categories.remove(cat.id);
    expect(env.rows('categories')).toHaveLength(0);
    expect(env.row('tasks', t1.id)).toMatchObject({ category_id: null });
    undo();
    expect(env.rows('categories')).toHaveLength(1);
    expect(env.row('tasks', t1.id)).toMatchObject({ category_id: cat.id });
  });
});

describe('workspaces (O-01)', () => {
  it('creates, renames, recolours, reorders and archives', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((n) => ws(n));
    env.repos.workspaces.update(a!.id, { name: 'Alpha', color: 'rose', icon: 'star' });
    expect(env.repos.workspaces.get(a!.id)).toMatchObject({
      name: 'Alpha',
      color: 'rose',
      icon: 'star',
    });
    env.repos.workspaces.reorder(c!.id, { afterId: null, beforeId: a!.id });
    expect(order('workspaces')).toEqual(['C', 'Alpha', 'B']);
    env.repos.workspaces.archive(b!.id);
    expect(env.repos.workspaces.get(b!.id)!.archived_at).not.toBeNull();
    env.repos.workspaces.unarchive(b!.id);
    expect(env.repos.workspaces.get(b!.id)!.archived_at).toBeNull();
  });

  it('refuses duplicate names and bad input', () => {
    ws('Work');
    expect(() => ws('work')).toThrow(/already exists/);
    const other = ws('Home');
    expect(() => env.repos.workspaces.update(other.id, { name: 'WORK' })).toThrow(/already exists/);
    expect(() => env.repos.workspaces.create({ name: '' })).toThrow(/Invalid workspace/);
    expect(() => env.repos.workspaces.update(other.id, { color: 'neon' as never })).toThrow(
      /Invalid workspace/,
    );
  });
});

describe('projects (O-02)', () => {
  it('creates with defaults inside a workspace, in order', () => {
    const w = ws();
    const a = proj(w.id, 'A');
    proj(w.id, 'B');
    expect(a).toMatchObject({
      color: 'teal',
      icon: 'folder',
      default_view: 'list',
      description: null,
      target_date: null,
      workspace_id: w.id,
    });
    expect(order('projects')).toEqual(['A', 'B']);
    expect(env.repos.projects.get(a.id)).toBeDefined();
  });

  it('needs an existing workspace and a valid name', () => {
    expect(() =>
      env.repos.projects.create({
        workspace_id: '00000000-0000-4000-8000-0000000000aa',
        name: 'P',
      }),
    ).toThrow(/not found/);
    expect(() => env.repos.projects.create({ workspace_id: ws().id, name: '' })).toThrow(
      /Invalid project/,
    );
  });

  it('updates fields and moves between workspaces', () => {
    const w1 = ws('W1');
    const w2 = ws('W2');
    const p = proj(w1.id);
    const u = env.repos.projects.update(p.id, {
      name: 'New',
      description: 'd',
      default_view: 'board',
      target_date: '2027-01-01',
      workspace_id: w2.id,
    }).value;
    expect(u).toMatchObject({
      name: 'New',
      description: 'd',
      default_view: 'board',
      target_date: '2027-01-01',
      workspace_id: w2.id,
    });
    expect(() =>
      env.repos.projects.update(p.id, { workspace_id: '00000000-0000-4000-8000-0000000000aa' }),
    ).toThrow(/not found/);
  });

  it('reorders within its workspace and archives', () => {
    const w = ws();
    const [a, b, c] = ['A', 'B', 'C'].map((n) => proj(w.id, n));
    env.repos.projects.reorder(c!.id, { afterId: a!.id, beforeId: b!.id });
    expect(order('projects')).toEqual(['A', 'C', 'B']);
    env.repos.projects.archive(a!.id);
    expect(env.repos.projects.get(a!.id)!.archived_at).not.toBeNull();
    env.repos.projects.unarchive(a!.id);
    expect(env.repos.projects.get(a!.id)!.archived_at).toBeNull();
  });

  it('deleting can move the tasks to the Inbox, and one undo restores everything', () => {
    const p = proj(ws().id);
    const s = sec(p.id);
    const t = task('T', { project_id: p.id, section_id: s.id });
    const sub = env.repos.subtasks.add(t.id, 'sub').value;
    const { undo } = env.repos.projects.remove(p.id, 'move_to_inbox');
    expect(env.rows('projects')).toHaveLength(0);
    expect(env.rows('sections')).toHaveLength(0);
    expect(env.row('tasks', t.id)).toMatchObject({
      project_id: null,
      section_id: null,
      deleted_at: null,
    });
    expect(env.row('tasks', sub.id)).toMatchObject({ project_id: null, section_id: null });
    undo();
    expect(env.rows('projects')).toHaveLength(1);
    expect(env.rows('sections')).toHaveLength(1);
    expect(env.row('tasks', t.id)).toMatchObject({ project_id: p.id, section_id: s.id });
    expect(env.row('tasks', sub.id)).toMatchObject({ project_id: p.id });
  });

  it('deleting can delete the tasks too (soft), subtasks included', () => {
    const p = proj(ws().id);
    const t = task('T', { project_id: p.id });
    const sub = env.repos.subtasks.add(t.id, 'sub').value;
    const outside = task('Outside');
    env.repos.projects.remove(p.id, 'delete_tasks');
    expect(env.row('tasks', t.id)!.deleted_at).not.toBeNull();
    expect(env.row('tasks', sub.id)!.deleted_at).not.toBeNull();
    expect(env.row('tasks', outside.id)!.deleted_at).toBeNull();
  });

  it('is not found for a missing project', () => {
    expect(() =>
      env.repos.projects.remove('00000000-0000-4000-8000-0000000000aa', 'move_to_inbox'),
    ).toThrow(/not found/);
  });
});

describe('sections (O-03)', () => {
  it('creates in order and refuses duplicate names within a project', () => {
    const p = proj(ws().id);
    const a = sec(p.id, 'Todo');
    sec(p.id, 'Doing');
    expect(a).toMatchObject({ is_done_section: false, project_id: p.id });
    expect(order('sections')).toEqual(['Todo', 'Doing']);
    expect(() => sec(p.id, 'todo')).toThrow(/already has a section/);
    expect(sec(proj(ws('W2').id, 'P2').id, 'Todo')).toBeDefined(); // another project: fine
    expect(env.repos.sections.get(a.id)).toBeDefined();
  });

  it('renames, flags a done section and reorders', () => {
    const p = proj(ws().id);
    const [a, b, c] = ['A', 'B', 'C'].map((n) => sec(p.id, n));
    env.repos.sections.update(a!.id, { name: 'Alpha', is_done_section: true });
    expect(env.repos.sections.get(a!.id)).toMatchObject({ name: 'Alpha', is_done_section: true });
    expect(() => env.repos.sections.update(a!.id, { name: 'b' })).toThrow(/already has a section/);
    env.repos.sections.reorder(c!.id, { afterId: null, beforeId: a!.id });
    expect(order('sections')).toEqual(['C', 'Alpha', 'B']);
    expect(b).toBeDefined();
  });

  it('needs an existing project', () => {
    expect(() =>
      env.repos.sections.create({ project_id: '00000000-0000-4000-8000-0000000000aa', name: 'x' }),
    ).toThrow(/not found/);
  });

  it('deleting moves its tasks to "No section", with undo', () => {
    const p = proj(ws().id);
    const s = sec(p.id);
    const t = task('T', { project_id: p.id, section_id: s.id });
    const { undo } = env.repos.sections.remove(s.id);
    expect(env.row('tasks', t.id)).toMatchObject({ project_id: p.id, section_id: null });
    undo();
    expect(env.row('tasks', t.id)).toMatchObject({ section_id: s.id });
  });
});

describe('bootstrap (first run, dev bypass)', () => {
  it('seeds a workspace, the six categories and preferences once', () => {
    const first = env.repos.bootstrap.seedDefaults();
    expect(first).toEqual({ workspace: true, categories: true, preferences: true });
    expect(order('workspaces')).toEqual(['Personal']);
    expect(order('categories')).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
    expect(DEFAULT_CATEGORIES.map((c) => c.name)).toEqual([
      'Deep work',
      'Admin',
      'Errand',
      'Call/Meeting',
      'Learning',
      'Personal',
    ]);
    const prefs = env.row('user_preferences', env.ctx.userId)!;
    expect(prefs).toMatchObject({
      theme: 'system',
      week_start: 1,
      work_start: '09:00',
      work_end: '18:00',
      ai_enabled: 1,
    });
    expect(JSON.parse(prefs.notif as string)).toMatchObject({
      task_reminder: true,
      due_soon: false,
    });

    const second = env.repos.bootstrap.seedDefaults();
    expect(second).toEqual({ workspace: false, categories: false, preferences: false });
    expect(env.rows('workspaces')).toHaveLength(1);
    expect(env.rows('categories')).toHaveLength(6);
  });

  it('fills only what is missing', () => {
    ws('Mine');
    expect(env.repos.bootstrap.seedDefaults()).toEqual({
      workspace: false,
      categories: true,
      preferences: true,
    });
    expect(order('workspaces')).toEqual(['Mine']);
  });
});
