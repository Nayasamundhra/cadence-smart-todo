import { z } from 'zod';
import { addDays, type DateString } from '../domain/dates';
import { daySchema, iconSchema, prioritySchema, text, uuidSchema } from './common';

/**
 * The filter model shared by Search, the filter sheet, saved views and the built-in smart lists (doc 03
 * screen 24, doc 05 `saved_filters.definition`: `{ where, sort, groupBy }`).
 *
 * A saved view must stay correct tomorrow, so dates are stored as presets ("next 7 days") that are resolved
 * against the day it is opened; only `custom` holds absolute days. Unknown future fields are stripped on
 * parse, and a definition that no longer parses is reported by `parseFilterDefinition` instead of throwing.
 */

export const FILTER_STATUSES = ['open', 'completed', 'all'] as const;
export const DATE_PRESETS = ['overdue', 'today', 'next7', 'next30', 'nodate', 'custom'] as const;
export const FILTER_SORTS = ['manual', 'due', 'priority', 'created', 'title', 'completed'] as const;
export const FILTER_GROUPS = ['none', 'project', 'due', 'priority', 'category'] as const;

/** A project filter may name the Inbox, which is not a project row. */
export const INBOX_PROJECT = 'inbox';

export const filterWhereSchema = z.object({
  /** Words to find in titles, notes and comments (every word must match). */
  text: z.string().trim().max(200).optional(),
  status: z.enum(FILTER_STATUSES).default('open'),
  date: z
    .object({
      field: z.enum(['due', 'planned']).default('due'),
      preset: z.enum(DATE_PRESETS),
      from: daySchema.optional(),
      to: daySchema.optional(),
    })
    .optional(),
  priorities: z.array(prioritySchema).max(5).optional(),
  workspaceId: uuidSchema.optional(),
  projectIds: z
    .array(z.union([uuidSchema, z.literal(INBOX_PROJECT)]))
    .max(50)
    .optional(),
  categoryIds: z.array(uuidSchema).max(50).optional(),
  tagIds: z.array(uuidSchema).max(50).optional(),
  tagMode: z.enum(['any', 'all']).default('any'),
  hasReminder: z.boolean().optional(),
  recurring: z.boolean().optional(),
  hasAttachment: z.boolean().optional(),
  includeArchived: z.boolean().default(false),
});
export type FilterWhere = z.infer<typeof filterWhereSchema>;

export const filterDefinitionSchema = z.object({
  where: filterWhereSchema,
  sort: z.enum(FILTER_SORTS).default('manual'),
  groupBy: z.enum(FILTER_GROUPS).default('none'),
});
export type FilterDefinition = z.infer<typeof filterDefinitionSchema>;

/** The definition with nothing set: every open task, manual order, no grouping. */
export function emptyFilter(): FilterDefinition {
  return filterDefinitionSchema.parse({ where: {} });
}

/** Parse a stored definition. A row written by a newer app, or damaged, gives `null` rather than an exception. */
export function parseFilterDefinition(value: unknown): FilterDefinition | null {
  const result = filterDefinitionSchema.safeParse(value);
  return result.success ? result.data : null;
}

/** Name and icon for a saved view (screen 24 "Save as view"). */
export const savedViewMeta = z.object({ name: text(1, 60), icon: iconSchema.optional() });

export const createSavedFilterInput = savedViewMeta.extend({ definition: filterDefinitionSchema });
export const updateSavedFilterInput = z.object({
  name: text(1, 60).optional(),
  icon: iconSchema.optional(),
  definition: filterDefinitionSchema.optional(),
});
export type CreateSavedFilterInput = z.input<typeof createSavedFilterInput>;

/** True when no condition is set (the sheet's "Reset" is then disabled). */
export function isFilterEmpty(where: FilterWhere): boolean {
  return (
    !where.text &&
    where.status === 'open' &&
    !where.date &&
    !where.priorities?.length &&
    !where.workspaceId &&
    !where.projectIds?.length &&
    !where.categoryIds?.length &&
    !where.tagIds?.length &&
    where.hasReminder === undefined &&
    where.recurring === undefined &&
    where.hasAttachment === undefined &&
    !where.includeArchived
  );
}

export interface DayRange {
  /** Inclusive bounds; `null` is open-ended. */
  from: DateString | null;
  to: DateString | null;
}

/**
 * Resolve a date condition to days. `overdue`, `nodate` have no range (the query treats them specially);
 * `today` is one day; `next7` covers today to six days ahead (7 days including today); `next30` likewise.
 */
export function resolveDateRange(
  date: NonNullable<FilterWhere['date']>,
  today: DateString,
): DayRange | null {
  switch (date.preset) {
    case 'today':
      return { from: today, to: today };
    case 'next7':
      return { from: today, to: addDays(today, 6) };
    case 'next30':
      return { from: today, to: addDays(today, 29) };
    case 'custom':
      return { from: date.from ?? null, to: date.to ?? null };
    default:
      return null;
  }
}

/** The built-in smart lists of doc 01 (O-08). Today, Upcoming and Completed have their own screens. */
export const SMART_LISTS = [
  { id: 'overdue', title: 'Overdue', icon: 'triangle-alert' },
  { id: 'high-priority', title: 'High priority', icon: 'flag' },
  { id: 'no-date', title: 'No date', icon: 'calendar-x' },
  { id: 'recently-completed', title: 'Recently completed', icon: 'circle-check' },
] as const;
export type SmartListId = (typeof SMART_LISTS)[number]['id'];

export function smartListDefinition(id: SmartListId): FilterDefinition {
  switch (id) {
    case 'overdue':
      return filterDefinitionSchema.parse({
        where: { date: { field: 'due', preset: 'overdue' } },
        sort: 'due',
      });
    case 'high-priority':
      return filterDefinitionSchema.parse({ where: { priorities: [3, 4] }, sort: 'priority' });
    case 'no-date':
      return filterDefinitionSchema.parse({ where: { date: { field: 'due', preset: 'nodate' } } });
    case 'recently-completed':
      return filterDefinitionSchema.parse({ where: { status: 'completed' }, sort: 'completed' });
  }
}

export function isSmartListId(id: string): id is SmartListId {
  return SMART_LISTS.some((s) => s.id === id);
}
