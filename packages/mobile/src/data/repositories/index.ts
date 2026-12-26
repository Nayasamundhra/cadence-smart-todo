import { createBootstrap } from './bootstrap';
import { createOnboardingRepo } from './onboarding';
import { createCategoriesRepo } from './categories';
import { createCommentsRepo } from './comments';
import { createCompletionsRepo } from './completions';
import { clearSeed, seedTasks } from './devSeed';
import type { RepoContext } from './context';
import { createProjectsRepo, createSectionsRepo, createWorkspacesRepo } from './projects';
import { createRemindersRepo } from './reminders';
import { createSavedFiltersRepo } from './savedFilters';
import { createSubtasksRepo } from './subtasks';
import { createTagsRepo } from './tags';
import { createTasksRepo } from './tasks';

export * from './context';
export type { Undo } from './recorder';
export type { Result } from './tasks';

/**
 * All repositories for one database and user. They are the only code that mutates SQLite (CLAUDE.md
 * rule 1): screens call these, never the database.
 */
export function createRepositories(ctx: RepoContext) {
  return {
    tasks: createTasksRepo(ctx),
    subtasks: createSubtasksRepo(ctx),
    tags: createTagsRepo(ctx),
    categories: createCategoriesRepo(ctx),
    workspaces: createWorkspacesRepo(ctx),
    projects: createProjectsRepo(ctx),
    sections: createSectionsRepo(ctx),
    savedFilters: createSavedFiltersRepo(ctx),
    reminders: createRemindersRepo(ctx),
    comments: createCommentsRepo(ctx),
    completions: createCompletionsRepo(ctx),
    bootstrap: createBootstrap(ctx),
    onboarding: createOnboardingRepo(ctx),
    /** Development tools only (the /_dev/seed screen). Never called by product code. */
    dev: {
      seedTasks: (count?: number) => seedTasks(ctx, count),
      clearSeed: () => clearSeed(ctx),
    },
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
