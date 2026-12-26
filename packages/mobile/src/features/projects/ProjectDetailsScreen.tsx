import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChoiceSheet } from '@/components/domain/ChoiceSheet';
import { Fab } from '@/components/domain/Fab';
import type { ListEntry } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useLocalNow, useRepos } from '@/data/DataProvider';
import { useProject, useProjectBoardTasks, useSections } from '@/data/queries/hooks';
import { buildProjectColumns, sortTasks, type SortBy } from '@/data/queries/views';
import { ChevronDown, ChevronRight, Ellipsis, Folder } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { BulkBar } from '../tasks/BulkBar';
import { useBulkStore } from '../tasks/bulkStore';
import { useTaskRowHandlers } from '../tasks/useTaskRowHandlers';
import { KanbanBoard } from './KanbanBoard';
import type { ListRowMeta } from './listDrag';
import { ProjectDeleteDialog } from './ProjectDeleteDialog';
import { ProjectTaskList } from './ProjectTaskList';
import { useSectionActions } from './useSectionActions';
import type { BoardDropEvent } from './useBoardDrag';

type View_ = 'list' | 'board';

const SORTS: { id: SortBy; label: string }[] = [
  { id: 'manual', label: 'Manual order' },
  { id: 'due', label: 'Due date' },
  { id: 'priority', label: 'Priority' },
  { id: 'created', label: 'Newest first' },
  { id: 'title', label: 'Title' },
];

/** One project (doc 03 screens 19 and 22): the same tasks as a list with sections, or as a Kanban board. */
export function ProjectDetailsScreen() {
  const { colors, space, layout, swatch } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const quickAdd = useQuickAdd();
  const params = useLocalSearchParams<{ id: string; view?: string }>();
  const id = String(params.id);
  const project = useProject(id);
  const sections = useSections(id);
  const allTasks = useProjectBoardTasks(id);

  const [view, setView] = useState<View_ | null>(
    params.view === 'board' ? 'board' : params.view === 'list' ? 'list' : null,
  );
  const exitBulk = useBulkStore((s) => s.exit);
  const [sortBy, setSortBy] = useState<SortBy>('manual');
  const [showDone, setShowDone] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [sorting, setSorting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [moveTask, setMoveTask] = useState<string | null>(null);

  const sectionActions = useSectionActions(id, sections);
  const current: View_ = view ?? project?.default_view ?? 'list';

  const manual = sortBy === 'manual';
  const done = allTasks.filter((t) => t.completed_at !== null).length;
  const total = allTasks.length;
  const fraction = total === 0 ? 0 : done / total;

  const columns = useMemo(() => {
    const visible =
      current === 'board' || showDone ? allTasks : allTasks.filter((t) => !t.completed_at);
    return buildProjectColumns(sections, sortTasks(visible, sortBy));
  }, [allTasks, sections, sortBy, showDone, current]);
  const shown = useMemo(() => columns.flatMap((c) => c.tasks), [columns]);
  const handlers = useTaskRowHandlers(shown);

  const place = useCallback(
    (e: BoardDropEvent) => {
      if (!project) return;
      let { afterId, beforeId } = e;
      if (!manual) {
        // The neighbours on screen are not neighbours in the stored order, so a place among them means nothing:
        // changing section still works (the task goes to its end), arranging within one does not.
        const task = allTasks.find((t) => t.id === e.taskId);
        if (!task || task.section_id === e.sectionId) {
          snackbar.show({ message: 'Sort by manual order to arrange tasks.' });
          return;
        }
        const last = allTasks.filter((t) => t.section_id === e.sectionId).at(-1);
        afterId = last?.id ?? null;
        beforeId = null;
      }
      try {
        const result = repos.tasks.placeOnBoard(e.taskId, {
          project_id: project.id,
          section_id: e.sectionId,
          afterId,
          beforeId,
        });
        snackbar.show({ message: 'Moved task', actionLabel: 'Undo', onAction: result.undo });
      } catch {
        snackbar.show({ message: 'Could not move that task. Try again.' });
      }
    },
    [project, repos, snackbar, manual, allTasks],
  );

  const moveWithin = useCallback(
    (taskId: string, direction: 'up' | 'down') => {
      const col = columns.find((c) => c.tasks.some((t) => t.id === taskId));
      if (!col) return;
      const i = col.tasks.findIndex((t) => t.id === taskId);
      if (direction === 'up' && i > 0)
        place({
          taskId,
          sectionId: col.id,
          afterId: col.tasks[i - 2]?.id ?? null,
          beforeId: col.tasks[i - 1]!.id,
        });
      if (direction === 'down' && i < col.tasks.length - 1)
        place({
          taskId,
          sectionId: col.id,
          afterId: col.tasks[i + 1]!.id,
          beforeId: col.tasks[i + 2]?.id ?? null,
        });
    },
    [columns, place],
  );

  const { entries, rows } = useMemo(() => {
    const out: ListEntry[] = [];
    // What each entry is, for the drag geometry: pushed together with `out`, so the indexes match.
    const meta: ListRowMeta[] = [];
    for (const c of columns) {
      const k = c.id ?? 'none';
      const section = sections.find((s) => s.id === c.id);
      const isCollapsed = collapsed.has(k);
      meta.push({ kind: 'section', sectionId: c.id });
      out.push({
        kind: 'custom',
        key: `sec:${k}`,
        element: (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingLeft: layout.screenPadding,
              paddingRight: space[2],
              minHeight: layout.touchMin,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, ${c.tasks.length} ${c.tasks.length === 1 ? 'task' : 'tasks'}`}
              accessibilityState={{ expanded: !isCollapsed }}
              onPress={() =>
                setCollapsed((prev) => {
                  const next = new Set(prev);
                  if (next.has(k)) next.delete(k);
                  else next.add(k);
                  return next;
                })
              }
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[2],
                minHeight: layout.touchMin,
              }}
              testID={`list-section-${k}`}
            >
              {isCollapsed ? (
                <ChevronRight size={16} color={colors.textSecondary} />
              ) : (
                <ChevronDown size={16} color={colors.textSecondary} />
              )}
              <Text variant="overline" color="textSecondary">
                {c.name}
              </Text>
              <Text variant="caption" color="textSecondary">
                {c.tasks.length}
              </Text>
            </Pressable>
            {section ? (
              <Menu
                items={sectionActions.items(section, 'vertical')}
                onSelect={(a) => sectionActions.run(section, a, c.tasks.length)}
                testID={`list-menu-${k}`}
              >
                <IconButton icon={Ellipsis} accessibilityLabel={`${c.name} section actions`} />
              </Menu>
            ) : null}
          </View>
        ),
      });
      if (!isCollapsed)
        for (const t of c.tasks) {
          meta.push({ kind: 'task', sectionId: c.id, taskId: t.id });
          out.push({ kind: 'task', key: `t:${k}:${t.id}`, task: t });
        }
    }
    meta.push({ kind: 'other' });
    out.push({
      kind: 'custom',
      key: 'add-section',
      element: (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add section"
          onPress={sectionActions.add}
          style={{
            minHeight: layout.rowMinHeight,
            justifyContent: 'center',
            paddingHorizontal: layout.screenPadding,
          }}
          testID="list-add-section"
        >
          <Text color="accent">Add section</Text>
        </Pressable>
      ),
    });
    return { entries: out, rows: meta };
  }, [columns, sections, collapsed, sectionActions, colors, space, layout]);

  if (!project) {
    // Deleted here or on another device: leave instead of showing an empty shell.
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-project-missing">
        <ScreenHeader title="Project" onBack={() => router.back()} />
        <EmptyState
          icon={Folder}
          title="This project no longer exists."
          message="It was deleted, here or on another device."
          testID="project-missing"
        />
      </View>
    );
  }

  const ringColor = swatch(project.color);
  const menuItems = [
    { id: 'edit', title: 'Edit project' },
    { id: 'section', title: 'Add section' },
    { id: 'sort', title: 'Sort…' },
    { id: 'done', title: showDone ? 'Hide completed' : 'Show completed' },
    project.archived_at
      ? { id: 'restore', title: 'Restore project' }
      : { id: 'archive', title: 'Archive project' },
    { id: 'delete', title: 'Delete project', destructive: true },
  ];
  const onMenu = (action: string) => {
    if (action === 'edit') router.push(`/project/${project.id}/edit?from=project`);
    else if (action === 'section') sectionActions.add();
    else if (action === 'sort') setSorting(true);
    else if (action === 'done') setShowDone((v) => !v);
    else if (action === 'archive') {
      const result = repos.projects.archive(project.id);
      snackbar.show({
        message: `Archived ${project.name}`,
        actionLabel: 'Undo',
        onAction: result.undo,
      });
      router.back();
    } else if (action === 'restore') {
      const result = repos.projects.unarchive(project.id);
      snackbar.show({
        message: `Restored ${project.name}`,
        actionLabel: 'Undo',
        onAction: result.undo,
      });
    } else if (action === 'delete') setDeleting(true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-project">
      <ScreenHeader
        title={project.name}
        subtitle={total === 0 ? undefined : `${done} of ${total} done`}
        onBack={() => router.back()}
        right={
          <>
            <ProgressRing
              size={20}
              progress={fraction}
              color={ringColor}
              accessibilityLabel={`${Math.round(fraction * 100)}% complete`}
              testID="project-progress"
            />
            <Menu items={menuItems} onSelect={onMenu} testID="project-menu">
              <IconButton
                icon={Ellipsis}
                accessibilityLabel="Project actions"
                testID="project-more"
              />
            </Menu>
          </>
        }
      />
      <View style={{ paddingHorizontal: layout.screenPadding, paddingBottom: space[2] }}>
        <SegmentedControl<View_>
          accessibilityLabel="Project view"
          value={current}
          onChange={(v) => {
            setView(v);
            exitBulk(); // cards cannot show a selection
            if (v !== project.default_view) repos.projects.update(project.id, { default_view: v });
          }}
          options={[
            { value: 'list', label: 'List' },
            { value: 'board', label: 'Board' },
          ]}
          testID="project-view"
        />
      </View>
      {current === 'list' && total === 0 && sections.length === 0 ? (
        <EmptyState
          icon={Folder}
          title="No tasks in this project yet."
          message="Add the first one, then group tasks into sections."
          action={{ label: 'Add task', onPress: () => quickAdd.open({ projectId: project.id }) }}
          testID="project-empty"
        />
      ) : current === 'board' ? (
        <KanbanBoard
          columns={columns}
          sections={sections}
          now={now}
          sectionActions={sectionActions}
          reorderable={manual}
          onPlace={place}
          onOpenTask={(taskId) => router.push(`/task/${taskId}`)}
          onAddTask={(sectionId) => quickAdd.open({ projectId: project.id, sectionId })}
        />
      ) : (
        <ProjectTaskList
          testID="project-list"
          entries={entries}
          rows={rows}
          columns={columns}
          collapsed={collapsed}
          draggable={manual}
          onPlace={place}
          now={now}
          hideProject
          {...handlers}
          onMove={manual ? moveWithin : undefined}
          onMoveToSection={setMoveTask}
          bottomInset={layout.fabSize + space[6]}
        />
      )}
      {current === 'list' ? <Fab onPress={() => quickAdd.open({ projectId: project.id })} /> : null}
      <BulkBar />
      {sectionActions.element}
      <ChoiceSheet
        visible={sorting}
        title="Sort by"
        choices={SORTS.map((s) => ({ id: s.id, label: s.label }))}
        selectedId={sortBy}
        onSelect={(s) => s && setSortBy(s as SortBy)}
        onClose={() => setSorting(false)}
        testID="project-sort"
      />
      <ChoiceSheet
        visible={moveTask !== null}
        title="Move to section"
        choices={[
          { id: 'none', label: 'No section' },
          ...sections.map((s) => ({ id: s.id, label: s.name })),
        ]}
        selectedId={moveTask ? (shown.find((t) => t.id === moveTask)?.section_id ?? 'none') : null}
        onSelect={(s) => {
          if (!moveTask) return;
          const sectionId = s === null || s === 'none' ? null : s;
          const col = columns.find((c) => c.id === sectionId);
          const last = [...(col?.tasks ?? [])].reverse().find((t) => t.id !== moveTask);
          place({ taskId: moveTask, sectionId, afterId: last?.id ?? null, beforeId: null });
        }}
        onClose={() => setMoveTask(null)}
        testID="project-move-sheet"
      />
      <ProjectDeleteDialog
        visible={deleting}
        onCancel={() => setDeleting(false)}
        onChoose={(mode) => {
          setDeleting(false);
          const result = repos.projects.remove(project.id, mode);
          snackbar.show({
            message: `Deleted ${project.name}`,
            actionLabel: 'Undo',
            onAction: result.undo,
          });
          router.back();
        }}
      />
    </View>
  );
}
