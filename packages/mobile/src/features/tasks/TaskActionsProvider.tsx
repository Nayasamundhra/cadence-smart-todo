import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { DateTimePickerSheet, type DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import { Dialog } from '@/components/ui/Dialog';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useData, useLocalNow } from '@/data/DataProvider';
import { usePreferences } from '@/data/queries/hooks';
import { haptics } from '@/services/haptics';
import type { Result } from '@/data/repositories';
import { useBulkStore } from './bulkStore';

/** The fields of a task row the actions need. */
export interface ActionTarget {
  id: string;
  title: string;
  completed_at: string | null;
  sub_total: number;
  sub_done: number;
}

export interface BulkActions {
  complete: (ids: readonly string[]) => void;
  move: (
    ids: readonly string[],
    dest: { project_id: string | null; section_id?: string | null },
  ) => void;
  setDueDate: (ids: readonly string[], date: string | null) => void;
  setPriority: (ids: readonly string[], priority: 0 | 1 | 2 | 3 | 4) => void;
  addTag: (ids: readonly string[], tagId: string) => void;
  archive: (ids: readonly string[]) => void;
  remove: (ids: readonly string[]) => void;
}

export interface TaskActions {
  /** Complete or reopen from a checkbox or swipe. Asks what to do with open subtasks first (T-09). */
  toggleComplete: (task: ActionTarget, complete: boolean) => void;
  /** Soft delete with a 5 second Undo (T-04). */
  remove: (task: Pick<ActionTarget, 'id' | 'title'>) => void;
  archive: (task: Pick<ActionTarget, 'id' | 'title'>) => void;
  /** Open the "plan for" day picker for one task (the swipe action). Sets the planned day, never the deadline. */
  schedule: (id: string) => void;
  bulk: BulkActions;
}

const Ctx = createContext<TaskActions | null>(null);

const trim = (title: string) => (title.length > 40 ? `${title.slice(0, 37)}...` : title);
const countLabel = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;

/**
 * Every task action a screen can trigger, with its feedback: a snackbar with Undo for each change (T-03,
 * T-04, T-14), the subtask question, and the schedule picker. Screens call these; nothing here touches the
 * database except through the repositories.
 */
export function TaskActionsProvider({ children }: { children: ReactNode }) {
  const { repos } = useData();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const exitBulk = useBulkStore((s) => s.exit);

  const [asking, setAsking] = useState<ActionTarget | null>(null);
  const [scheduling, setScheduling] = useState<string | null>(null);

  const withUndo = useCallback(
    (message: string, result: Result<unknown>) => {
      snackbar.show({ message, actionLabel: 'Undo', onAction: result.undo });
    },
    [snackbar],
  );

  const complete = useCallback(
    (task: ActionTarget, subtasks?: 'complete_all' | 'keep_open') => {
      withUndo(`Completed "${trim(task.title)}"`, repos.tasks.complete(task.id, { subtasks }));
    },
    [repos, withUndo],
  );

  const actions = useMemo<TaskActions>(() => {
    const bulk = <T,>(
      label: (n: number) => string,
      run: () => Result<T>,
      ids: readonly string[],
    ) => {
      const result = run();
      haptics.success();
      withUndo(label(ids.length), result);
      exitBulk();
    };
    return {
      toggleComplete: (task, done) => {
        if (!done) {
          withUndo(`Reopened "${trim(task.title)}"`, repos.tasks.reopen(task.id));
          return;
        }
        if (task.sub_total - task.sub_done > 0) setAsking(task);
        else complete(task);
      },
      remove: (task) => {
        haptics.warning();
        withUndo(`Deleted "${trim(task.title)}"`, repos.tasks.remove(task.id));
      },
      archive: (task) => withUndo(`Archived "${trim(task.title)}"`, repos.tasks.archive(task.id)),
      schedule: setScheduling,
      bulk: {
        complete: (ids) =>
          bulk(
            (n) => `Completed ${countLabel(n)}`,
            () => repos.tasks.bulk.complete(ids),
            ids,
          ),
        move: (ids, dest) =>
          bulk(
            (n) => `Moved ${countLabel(n)}`,
            () => repos.tasks.bulk.move(ids, dest),
            ids,
          ),
        setDueDate: (ids, date) =>
          bulk(
            (n) => `Updated the date on ${countLabel(n)}`,
            () => repos.tasks.bulk.setDueDate(ids, date),
            ids,
          ),
        setPriority: (ids, p) =>
          bulk(
            (n) => `Set priority on ${countLabel(n)}`,
            () => repos.tasks.bulk.setPriority(ids, p),
            ids,
          ),
        addTag: (ids, tagId) =>
          bulk(
            (n) => `Tagged ${countLabel(n)}`,
            () => repos.tasks.bulk.addTag(ids, tagId),
            ids,
          ),
        archive: (ids) =>
          bulk(
            (n) => `Archived ${countLabel(n)}`,
            () => repos.tasks.bulk.archive(ids),
            ids,
          ),
        remove: (ids) => {
          haptics.warning();
          bulk(
            (n) => `Deleted ${countLabel(n)}`,
            () => repos.tasks.bulk.remove(ids),
            ids,
          );
        },
      },
    };
  }, [repos, withUndo, complete, exitBulk]);

  const scheduled = scheduling ? repos.tasks.get(scheduling) : undefined;
  const scheduleValue: DateTimeValue = {
    date: scheduled?.planned_date ?? null,
    time: null,
    recurrence: null,
    reminderOffsets: [],
  };

  return (
    <Ctx.Provider value={actions}>
      {children}
      <Dialog
        visible={asking !== null}
        title="Complete this task?"
        message={
          asking
            ? `"${trim(asking.title)}" has ${asking.sub_total - asking.sub_done} open ${asking.sub_total - asking.sub_done === 1 ? 'subtask' : 'subtasks'}.`
            : undefined
        }
        confirmLabel="Complete all"
        cancelLabel="Keep subtasks open"
        onConfirm={() => {
          if (asking) complete(asking, 'complete_all');
          setAsking(null);
        }}
        onCancel={() => {
          if (asking) complete(asking, 'keep_open');
          setAsking(null);
        }}
      />
      <DateTimePickerSheet
        key={scheduling ?? 'closed'}
        visible={scheduling !== null}
        title="Plan for"
        dateOnly
        value={scheduleValue}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => {
          if (!scheduling) return;
          withUndo('Planned', repos.tasks.update(scheduling, { planned_date: v.date }));
        }}
        onClose={() => setScheduling(null)}
      />
    </Ctx.Provider>
  );
}

export function useTaskActions(): TaskActions {
  const actions = useContext(Ctx);
  if (!actions) throw new Error('useTaskActions must be used inside <TaskActionsProvider>');
  return actions;
}
