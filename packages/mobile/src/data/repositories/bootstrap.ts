import { createCategoriesRepo } from './categories';
import type { RepoContext } from './context';
import { write } from './recorder';
import { createWorkspacesRepo } from './projects';

/**
 * First-run data for an empty local database: a Personal workspace, the six seeded categories (O-06) and a
 * default `user_preferences` row (doc 05). Safe to call every start: it only fills what is missing. Used by
 * the Phase 2 dev bypass; Phase 3 onboarding seeds the workspaces the user chose instead.
 */

export const DEFAULT_CATEGORIES: readonly { name: string; color: string; icon: string }[] = [
  { name: 'Deep work', color: 'indigo', icon: 'brain' },
  { name: 'Admin', color: 'slate', icon: 'clipboard-list' },
  { name: 'Errand', color: 'amber', icon: 'shopping-bag' },
  { name: 'Call/Meeting', color: 'sky', icon: 'phone' },
  { name: 'Learning', color: 'plum', icon: 'book-open' },
  { name: 'Personal', color: 'moss', icon: 'heart' },
];

export function createBootstrap(ctx: RepoContext) {
  return {
    seedDefaults(): { workspace: boolean; categories: boolean; preferences: boolean } {
      const workspaces = createWorkspacesRepo(ctx);
      const categories = createCategoriesRepo(ctx);
      const needs = write(ctx, (r) => ({
        workspace: r.where('workspaces', {}).length === 0,
        categories: r.where('categories', {}).length === 0,
        preferences: r.find('user_preferences', ctx.userId) === undefined,
      })).value;

      if (needs.workspace) workspaces.create({ name: 'Personal', color: 'teal', icon: 'user' });
      if (needs.categories) {
        for (const c of DEFAULT_CATEGORIES) categories.create(c as never);
      }
      if (needs.preferences) {
        write(ctx, (r) =>
          r.insert('user_preferences', {
            ...r.base(ctx.userId),
            theme: 'system',
            reduce_motion: false,
            haptics_enabled: true,
            week_start: 1,
            work_start: '09:00',
            work_end: '18:00',
            work_days: [1, 2, 3, 4, 5],
            energy_peak: 'morning',
            default_reminder_offset_min: null,
            default_project_id: null,
            daily_plan_time: '08:00',
            evening_review_time: '20:00',
            weekly_report_dow: 1,
            quiet_start: null,
            quiet_end: null,
            notif: {
              task_reminder: true,
              habit_reminder: true,
              daily_plan: true,
              weekly_report: true,
              due_soon: false,
              overdue_digest: false,
              evening_review: false,
              ai_suggestion: false,
            },
            ai_enabled: true,
            ai_context_level: 'full',
            ai_memory_enabled: true,
            ai_model_tier: 'auto',
            ai_muted_suggestions: [],
            voice_enabled: true,
            voice_locale: 'en-US',
          }),
        );
      }
      return needs;
    },
  };
}
