import { sql } from 'drizzle-orm';
import { parseFilterDefinition, type FilterDefinition } from '@cadence/shared';
import type { AppDb } from '../db/types';

/** Small reference lists the pickers and forms read: workspaces, projects, sections, categories, tags. */

export interface WorkspaceItem {
  id: string;
  name: string;
  color: string;
  icon: string;
  archived_at: string | null;
}
export interface ProjectItem {
  id: string;
  name: string;
  color: string;
  icon: string;
  workspace_id: string;
  workspace_name: string;
  default_view: 'list' | 'board';
  archived_at: string | null;
  open_count: number;
  done_count: number;
  /** The earliest deadline among its open tasks, for the card's "next due" line. */
  next_due: string | null;
}
export interface SavedViewItem {
  id: string;
  name: string;
  icon: string;
  /** Parsed definition, or null when it cannot be read (written by a newer app, or damaged). */
  definition: FilterDefinition | null;
}
export interface SectionItem {
  id: string;
  project_id: string;
  name: string;
  is_done_section: number;
}
export interface CategoryItem {
  id: string;
  name: string;
  color: string;
  icon: string;
  usage: number;
}
export interface TagItem {
  id: string;
  name: string;
  color: string;
  usage: number;
}

export function listWorkspaces(db: AppDb): WorkspaceItem[] {
  return db.all(
    sql`select id, name, color, icon, archived_at from workspaces order by position, id`,
  ) as WorkspaceItem[];
}

/** Projects grouped by workspace order, with the counts the progress ring needs (non-archived tasks). */
export function listProjects(db: AppDb): ProjectItem[] {
  return db.all(sql`
    select p.id, p.name, p.color, p.icon, p.workspace_id, w.name as workspace_name, p.default_view,
           p.archived_at,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null
              and t.archived_at is null and t.completed_at is null and t.parent_task_id is null) as open_count,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null
              and t.archived_at is null and t.completed_at is not null and t.parent_task_id is null) as done_count,
           (select min(t.due_date) from tasks t where t.project_id = p.id and t.deleted_at is null
              and t.archived_at is null and t.completed_at is null and t.parent_task_id is null) as next_due
      from projects p join workspaces w on w.id = p.workspace_id
     order by w.position, w.id, p.position, p.id`) as ProjectItem[];
}

export function listSections(db: AppDb, projectId: string): SectionItem[] {
  return db.all(
    sql`select id, project_id, name, is_done_section from sections where project_id = ${projectId} order by position, id`,
  ) as SectionItem[];
}

export function listCategories(db: AppDb): CategoryItem[] {
  return db.all(sql`
    select c.id, c.name, c.color, c.icon,
           (select count(*) from tasks t where t.category_id = c.id and t.deleted_at is null) as usage
      from categories c order by c.position, c.id`) as CategoryItem[];
}

export function listTags(db: AppDb): TagItem[] {
  return db.all(sql`
    select g.id, g.name, g.color,
           (select count(*) from task_tags tt join tasks t on t.id = tt.task_id
             where tt.tag_id = g.id and t.deleted_at is null) as usage
      from tags g order by lower(g.name), g.id`) as TagItem[];
}

/** The tags on one task. */
export function tagsOfTask(db: AppDb, taskId: string): TagItem[] {
  return db.all(sql`
    select g.id, g.name, g.color, 0 as usage
      from task_tags tt join tags g on g.id = tt.tag_id
     where tt.task_id = ${taskId} order by lower(g.name), g.id`) as TagItem[];
}

export interface PreferencesItem {
  week_start: 0 | 1 | 6;
  work_start: string;
  work_end: string;
  default_reminder_offset_min: number | null;
  haptics_enabled: number;
}

/** The few preferences screens read directly (week start, working hours). Defaults apply before the row exists. */
export function getPreferences(db: AppDb): PreferencesItem {
  const row = db.get(
    sql`select week_start, work_start, work_end, default_reminder_offset_min, haptics_enabled from user_preferences limit 1`,
  ) as PreferencesItem | undefined;
  return (
    row ?? {
      week_start: 1,
      work_start: '09:00',
      work_end: '18:00',
      default_reminder_offset_min: null,
      haptics_enabled: 1,
    }
  );
}

/** Saved views in their manual order (screen 24, Browse). */
export function listSavedViews(db: AppDb): SavedViewItem[] {
  const rows = db.all(
    sql`select id, name, icon, definition from saved_filters order by position, id`,
  ) as { id: string; name: string; icon: string; definition: unknown }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    definition: parseFilterDefinition(
      typeof r.definition === 'string' ? safeJson(r.definition) : r.definition,
    ),
  }));
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
