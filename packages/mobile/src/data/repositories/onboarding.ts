import type { RepoContext } from './context';
import { DEFAULT_CATEGORIES, defaultPreferences } from './bootstrap';
import { createCategoriesRepo } from './categories';
import { createProjectsRepo, createWorkspacesRepo } from './projects';
import { write } from './recorder';
import { createTasksRepo } from './tasks';

/** The areas offered by the onboarding question "What do you want to organise?" (doc 03 screen 7). */
export const ONBOARDING_AREAS = [
  'Personal',
  'Work',
  'Study',
  'Side projects',
  'Health',
  'Home',
] as const;
export type OnboardingArea = (typeof ONBOARDING_AREAS)[number];

const AREA_LOOK: Record<OnboardingArea, { color: string; icon: string }> = {
  Personal: { color: 'teal', icon: 'user' },
  Work: { color: 'indigo', icon: 'briefcase' },
  Study: { color: 'plum', icon: 'book-open' },
  'Side projects': { color: 'amber', icon: 'lightbulb' },
  Health: { color: 'moss', icon: 'heart' },
  Home: { color: 'sky', icon: 'house' },
};

/** At most this many selected areas become workspaces; the rest become projects (doc 03 screen 7). */
export const MAX_ONBOARDING_WORKSPACES = 3;

export const SAMPLE_TASK_TITLES = [
  'Tap + to add your first task',
  'Swipe a task to complete or reschedule it',
  'Delete these sample tasks whenever you like',
] as const;

export interface OnboardingInput {
  areas: readonly OnboardingArea[];
  workStart: string;
  workEnd: string;
  workDays: readonly number[];
  energyPeak: 'morning' | 'afternoon' | 'evening';
  aiEnabled: boolean;
}

/**
 * Applies the answers of onboarding screen 7 through the same repositories as any edit: preferences, the
 * workspaces (and overflow projects), the six categories and three sample tasks in the Inbox. Safe to run
 * again after an interruption: anything that already exists is kept, nothing is duplicated.
 */
export function createOnboardingRepo(ctx: RepoContext) {
  const workspaces = createWorkspacesRepo(ctx);
  const projects = createProjectsRepo(ctx);
  const categories = createCategoriesRepo(ctx);
  const tasks = createTasksRepo(ctx);
  const same = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();

  return {
    apply(input: OnboardingInput): void {
      // 1. Preferences. The server creates the row for a new account and it arrives with the first pull; if
      // it has not arrived yet the row is created here and the server keeps the first one (a refetch).
      write(ctx, (r) => {
        const patch = {
          work_start: input.workStart,
          work_end: input.workEnd,
          work_days: [...input.workDays],
          energy_peak: input.energyPeak,
          ai_enabled: input.aiEnabled,
        };
        if (r.find('user_preferences', ctx.userId)) r.update('user_preferences', ctx.userId, patch);
        else
          r.insert('user_preferences', {
            ...r.base(ctx.userId),
            ...defaultPreferences(),
            ...patch,
          });
      });

      // 2. Categories (O-06), only if the account has none.
      const hasCategories = write(ctx, (r) => r.where('categories', {}).length > 0).value;
      if (!hasCategories) for (const c of DEFAULT_CATEGORIES) categories.create(c as never);

      // 3. Workspaces and overflow projects. Nothing chosen still gives the user a Personal workspace.
      const chosen: OnboardingArea[] = input.areas.length > 0 ? [...input.areas] : ['Personal'];
      const asWorkspaces = chosen.slice(0, MAX_ONBOARDING_WORKSPACES);
      const asProjects = chosen.slice(MAX_ONBOARDING_WORKSPACES);
      const existing = write(ctx, (r) => r.where('workspaces', {})).value;
      const idByName = new Map<string, string>();
      for (const name of asWorkspaces) {
        const found = existing.find((w) => same(w.name, name));
        idByName.set(
          name,
          found
            ? String(found.id)
            : workspaces.create({ name, ...AREA_LOOK[name] } as never).value.id,
        );
      }
      // Overflow areas go into Personal when it is one of the workspaces, otherwise into the first one.
      const home = idByName.get('Personal') ?? idByName.get(asWorkspaces[0]!)!;
      const existingProjects = write(ctx, (r) => r.where('projects', {})).value;
      for (const name of asProjects) {
        if (existingProjects.some((p) => p.workspace_id === home && same(p.name, name))) continue;
        projects.create({ workspace_id: home, name, ...AREA_LOOK[name] } as never);
      }

      // 4. Sample tasks, only for an account with no tasks at all.
      const hasTasks = write(ctx, (r) => r.where('tasks', {}).length > 0).value;
      if (!hasTasks) for (const title of SAMPLE_TASK_TITLES) tasks.create({ title });
    },
  };
}
