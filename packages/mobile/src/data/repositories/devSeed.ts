import { sql } from 'drizzle-orm';
import {
  ROW_SCHEMAS,
  addDays,
  dueAtFor,
  localNowAt,
  positionsBetween,
  taskTagId,
} from '@cadence/shared';
import { projects, sections, tags, taskComments, taskTags, tasks, workspaces } from '../db/schema';
import type { RepoContext } from './context';

/**
 * Development seed (doc 08 8.1 "Performance: scripted seed of 5,000 tasks", doc 09 Phase 2 DoD). It fills
 * the local database with a realistic spread of tasks so list performance can be judged by hand and measured
 * in tests. It is a development tool only: rows are written in bulk, in one transaction, WITHOUT outbox
 * entries, so they never sync, and they carry `source = 'import'`. Use it only on the dev database.
 */

const CHUNK = 400;

/** A small deterministic generator (mulberry32) so a seed is reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = [
  'Review',
  'Write',
  'Call',
  'Plan',
  'Fix',
  'Send',
  'Book',
  'Draft',
  'Update',
  'Check',
  'Prepare',
  'Order',
  'Clean',
  'Read',
  'Pay',
];
const THINGS = [
  'report',
  'budget',
  'invoice',
  'roadmap',
  'contract',
  'slides',
  'tickets',
  'inbox',
  'backlog',
  'proposal',
  'schedule',
  'notes',
  'garden',
  'taxes',
  'trip',
];
const COLORS = [
  'moss',
  'teal',
  'sky',
  'indigo',
  'plum',
  'rose',
  'brick',
  'amber',
  'olive',
  'slate',
] as const;

export interface SeedResult {
  tasks: number;
  subtasks: number;
  projects: number;
}

export function seedTasks(ctx: RepoContext, count = 5000, seed = 42): SeedResult {
  const random = rng(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const now = ctx.now();
  const nowIso = now.toISOString();
  const today = localNowAt(now, ctx.timeZone()).date;
  const base = (id: string) => ({
    id,
    user_id: ctx.userId,
    created_at: nowIso,
    updated_at: nowIso,
    server_updated_at: nowIso,
    deleted_at: null,
  });

  let subtaskCount = 0;
  const projectIds: string[] = [];
  const sectionIdsByProject = new Map<string, string[]>();

  ctx.db.transaction((tx) => {
    // Two workspaces, ten projects with three sections each, twelve tags.
    const wsIds = ['Work', 'Home'].map((name, i) => {
      const id = ctx.newId();
      const row = ROW_SCHEMAS.workspaces.parse({
        ...base(id),
        name: `Seed ${name}`,
        color: COLORS[i]!,
        icon: 'layers',
        position: positionsBetween(null, null, 2)[i]!,
        archived_at: null,
      });
      tx.insert(workspaces)
        .values(row as never)
        .run();
      return id;
    });
    const projectPositions = positionsBetween(null, null, 10);
    for (let i = 0; i < 10; i++) {
      const id = ctx.newId();
      projectIds.push(id);
      tx.insert(projects)
        .values(
          ROW_SCHEMAS.projects.parse({
            ...base(id),
            workspace_id: wsIds[i % 2]!,
            name: `Seed project ${i + 1}`,
            description: null,
            color: COLORS[i % COLORS.length]!,
            icon: 'folder',
            default_view: 'list',
            target_date: null,
            position: projectPositions[i]!,
            archived_at: null,
          }) as never,
        )
        .run();
      const secPositions = positionsBetween(null, null, 3);
      sectionIdsByProject.set(id, []);
      ['To do', 'Doing', 'Done'].forEach((name, s) => {
        const sectionId = ctx.newId();
        sectionIdsByProject.get(id)!.push(sectionId);
        tx.insert(sections)
          .values(
            ROW_SCHEMAS.sections.parse({
              ...base(sectionId),
              project_id: id,
              name,
              position: secPositions[s]!,
              is_done_section: s === 2,
            }) as never,
          )
          .run();
      });
    }
    const tagIds = Array.from({ length: 12 }, (_, i) => {
      const id = ctx.newId();
      tx.insert(tags)
        .values(
          ROW_SCHEMAS.tags.parse({
            ...base(id),
            name: `seed-${i + 1}`,
            color: COLORS[i % COLORS.length]!,
          }) as never,
        )
        .run();
      return id;
    });

    // Tasks: about 30% in the Inbox, the rest spread over the projects; dates from 30 days back to 60 ahead.
    const positions = positionsBetween(null, null, count);
    const taskRows: Record<string, unknown>[] = [];
    const links: Record<string, unknown>[] = [];
    const commentRows: Record<string, unknown>[] = [];
    for (let i = 0; i < count; i++) {
      const id = ctx.newId();
      const inbox = random() < 0.3;
      const hasDate = random() < 0.6;
      const due = hasDate ? addDays(today, Math.floor(random() * 90) - 30) : null;
      const recurring = due !== null && random() < 0.05;
      const completed = random() < 0.15;
      const projectId = inbox ? null : pick(projectIds);
      // Projects have three sections (the last is the done section): spread their tasks over them.
      const sectionId = projectId ? pick(sectionIdsByProject.get(projectId)!) : null;
      const row = ROW_SCHEMAS.tasks.parse({
        ...base(id),
        title: `${pick(WORDS)} ${pick(THINGS)} ${i + 1}`,
        notes: random() < 0.2 ? 'Seeded note for scrolling realism.' : null,
        priority: Math.floor(random() * 5),
        project_id: projectId,
        section_id: sectionId,
        parent_task_id: null,
        category_id: null,
        goal_id: null,
        milestone_id: null,
        position: positions[i]!,
        due_date: due,
        due_time: due && random() < 0.3 ? '17:00' : null,
        due_at: due ? dueAtFor(due, null, ctx.timeZone()) : null,
        planned_date: random() < 0.15 ? addDays(today, Math.floor(random() * 5) - 1) : null,
        duration_min: random() < 0.3 ? 30 : null,
        rrule: recurring ? 'FREQ=WEEKLY' : null,
        recurrence_mode: recurring ? 'schedule' : null,
        completed_at: completed ? nowIso : null,
        archived_at: null,
        source: 'import',
      });
      taskRows.push(row);
      // About one task in seven has a comment, so search over comments is measured too.
      if (random() < 0.15) {
        commentRows.push(
          ROW_SCHEMAS.task_comments.parse({
            ...base(ctx.newId()),
            task_id: id,
            body: `${pick(WORDS)} the ${pick(THINGS)} before ${pick(THINGS)} (seed comment)`,
          }),
        );
      }
      if (random() < 0.2) {
        const tagId = pick(tagIds);
        links.push(
          ROW_SCHEMAS.task_tags.parse({
            ...base(taskTagId(id, tagId)),
            task_id: id,
            tag_id: tagId,
          }),
        );
      }
      // About one task in ten gets two to four subtasks.
      if (random() < 0.1) {
        const n = 2 + Math.floor(random() * 3);
        const subPositions = positionsBetween(null, null, n);
        for (let s = 0; s < n; s++) {
          subtaskCount++;
          taskRows.push(
            ROW_SCHEMAS.tasks.parse({
              ...row,
              ...base(ctx.newId()),
              title: `Step ${s + 1} of ${row.title}`,
              parent_task_id: id,
              position: subPositions[s]!,
              due_date: null,
              due_time: null,
              due_at: null,
              planned_date: null,
              rrule: null,
              recurrence_mode: null,
              completed_at: random() < 0.3 ? nowIso : null,
              notes: null,
            }),
          );
        }
      }
    }
    for (let i = 0; i < taskRows.length; i += CHUNK)
      tx.insert(tasks)
        .values(taskRows.slice(i, i + CHUNK) as never)
        .run();
    for (let i = 0; i < commentRows.length; i += CHUNK)
      tx.insert(taskComments)
        .values(commentRows.slice(i, i + CHUNK) as never)
        .run();
    for (let i = 0; i < links.length; i += CHUNK)
      tx.insert(taskTags)
        .values(links.slice(i, i + CHUNK) as never)
        .run();
  });

  // Tell live queries once.
  ctx.onCommitted?.(
    new Set(['tasks', 'projects', 'sections', 'tags', 'task_tags', 'task_comments', 'workspaces']),
  );
  return { tasks: count, subtasks: subtaskCount, projects: projectIds.length };
}

/** Remove everything `seedTasks` created (rows with source "import" and the "Seed ..." containers). */
export function clearSeed(ctx: RepoContext): void {
  for (const statement of [
    sql`delete from task_tags where task_id in (select id from tasks where source = 'import')`,
    sql`delete from task_comments where task_id in (select id from tasks where source = 'import')`,
    sql`delete from tasks where source = 'import'`,
    sql`delete from sections where project_id in (select id from projects where name like 'Seed project %')`,
    sql`delete from projects where name like 'Seed project %'`,
    sql`delete from workspaces where name like 'Seed %'`,
    sql`delete from tags where name like 'seed-%'`,
  ]) {
    ctx.db.run(statement);
  }
  ctx.onCommitted?.(
    new Set(['tasks', 'projects', 'sections', 'tags', 'task_tags', 'task_comments', 'workspaces']),
  );
}
