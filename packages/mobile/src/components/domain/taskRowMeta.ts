import { dueLabel, dueLabelSpoken, type LocalNow } from '@cadence/shared';
import type { TaskItem } from '@/data/queries/tasks';

/**
 * What a TaskRow shows under its title (doc 02 2.6): at most three items, in this priority order: due
 * label (danger when overdue), repeat icon, subtask count, project, first tag. Pure, so it is tested without
 * rendering.
 */

export type MetaItem =
  | { kind: 'due'; text: string; overdue: boolean }
  | { kind: 'repeat' }
  | { kind: 'subtasks'; text: string }
  | { kind: 'project'; text: string; color: string | null }
  | { kind: 'tag'; text: string };

export const MAX_META_ITEMS = 3;

export function taskMetaItems(
  task: TaskItem,
  now: LocalNow,
  opts: { hideProject?: boolean } = {},
): MetaItem[] {
  const items: MetaItem[] = [];
  const due = dueLabel(
    {
      due_date: task.due_date,
      due_time: task.due_time,
      planned_date: task.planned_date,
      completed_at: task.completed_at,
      archived_at: task.archived_at,
      deleted_at: null,
    },
    now,
  );
  if (due) items.push({ kind: 'due', text: due.text, overdue: due.overdue });
  if (task.rrule) items.push({ kind: 'repeat' });
  if (task.sub_total > 0) {
    items.push({ kind: 'subtasks', text: `${task.sub_done}/${task.sub_total}` });
  }
  if (!opts.hideProject && task.project_name) {
    items.push({ kind: 'project', text: task.project_name, color: task.project_color });
  }
  if (task.first_tag) items.push({ kind: 'tag', text: task.first_tag });
  return items.slice(0, MAX_META_ITEMS);
}

const PRIORITY_WORD = ['', 'low', 'medium', 'high', 'urgent'];

/**
 * One sentence for a screen reader (doc 02 2.9): "Submit report, due Friday 5 PM, high priority,
 * 2 of 5 subtasks." Overdue is said in words, never conveyed by colour alone.
 */
export function taskAccessibilityLabel(
  task: TaskItem,
  now: LocalNow,
  opts: { hideProject?: boolean } = {},
): string {
  const parts = [task.title];
  if (task.completed_at) parts.push('completed');
  const due = dueLabelSpoken(
    {
      due_date: task.due_date,
      due_time: task.due_time,
      planned_date: task.planned_date,
      completed_at: task.completed_at,
      archived_at: task.archived_at,
      deleted_at: null,
    },
    now,
  );
  if (due) parts.push(due);
  if (task.priority > 0) parts.push(`${PRIORITY_WORD[task.priority]} priority`);
  if (task.rrule) parts.push('repeats');
  if (task.sub_total > 0) parts.push(`${task.sub_done} of ${task.sub_total} subtasks`);
  if (!opts.hideProject && task.project_name) parts.push(`in ${task.project_name}`);
  if (task.first_tag) parts.push(`tagged ${task.first_tag}`);
  if (task.comment_count > 0)
    parts.push(`${task.comment_count} ${task.comment_count === 1 ? 'comment' : 'comments'}`);
  if (task.attachment_count > 0)
    parts.push(
      `${task.attachment_count} ${task.attachment_count === 1 ? 'attachment' : 'attachments'}`,
    );
  return `${parts.join(', ')}.`;
}
