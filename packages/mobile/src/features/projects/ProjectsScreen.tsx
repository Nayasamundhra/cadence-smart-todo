import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ActionSheet, type SheetAction } from '@/components/domain/ActionSheet';
import { ProjectCard } from '@/components/domain/ProjectCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { ListHeader } from '@/components/ui/ListHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useLocalNow, useRepos } from '@/data/DataProvider';
import { useProjects } from '@/data/queries/hooks';
import type { ProjectItem } from '@/data/queries/lookups';
import { Folder, LayoutGrid, List, Plus } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { storage } from '@/services/storage';
import { useActiveWorkspaceId } from '../browse/workspaceFilter';

type Segment = 'active' | 'archived';
type Layout = 'grid' | 'list';
const LAYOUT_KEY = 'projects.layout';

/** Projects dashboard (doc 03 screen 18): cards grouped by workspace, grid or list, Active or Archived. */
export function ProjectsScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const projects = useProjects();
  const workspaceId = useActiveWorkspaceId();
  const [segment, setSegment] = useState<Segment>('active');
  const [mode, setMode] = useState<Layout>(
    storage.getString(LAYOUT_KEY) === 'list' ? 'list' : 'grid',
  );
  const [target, setTarget] = useState<ProjectItem | null>(null);

  const shown = useMemo(
    () =>
      projects.filter(
        (p) =>
          (segment === 'archived') === !!p.archived_at &&
          (workspaceId === null || p.workspace_id === workspaceId),
      ),
    [projects, segment, workspaceId],
  );
  const groups = useMemo(() => {
    const map = new Map<string, ProjectItem[]>();
    for (const p of shown) map.set(p.workspace_name, [...(map.get(p.workspace_name) ?? []), p]);
    return [...map.entries()];
  }, [shown]);

  const toggleLayout = () => {
    const next: Layout = mode === 'grid' ? 'list' : 'grid';
    storage.setString(LAYOUT_KEY, next);
    setMode(next);
  };
  const open = useCallback((id: string) => router.push(`/project/${id}`), [router]);
  const longPress = useCallback(
    (id: string) => setTarget(projects.find((p) => p.id === id) ?? null),
    [projects],
  );

  const actionsFor = (p: ProjectItem): SheetAction[] => {
    const siblings = projects.filter((x) => x.workspace_id === p.workspace_id && !x.archived_at);
    const i = siblings.findIndex((x) => x.id === p.id);
    return [
      { id: 'edit', label: 'Edit' },
      ...(p.archived_at
        ? [{ id: 'restore', label: 'Restore' }]
        : [
            { id: 'up', label: 'Move up', disabled: i <= 0 },
            { id: 'down', label: 'Move down', disabled: i < 0 || i >= siblings.length - 1 },
            { id: 'archive', label: 'Archive' },
          ]),
    ];
  };
  const onAction = (p: ProjectItem, id: string) => {
    const siblings = projects.filter((x) => x.workspace_id === p.workspace_id && !x.archived_at);
    const i = siblings.findIndex((x) => x.id === p.id);
    if (id === 'edit') router.push(`/project/${p.id}/edit`);
    else if (id === 'up')
      repos.projects.reorder(p.id, {
        afterId: siblings[i - 2]?.id ?? null,
        beforeId: siblings[i - 1]!.id,
      });
    else if (id === 'down')
      repos.projects.reorder(p.id, {
        afterId: siblings[i + 1]!.id,
        beforeId: siblings[i + 2]?.id ?? null,
      });
    else if (id === 'archive' || id === 'restore') {
      const result =
        id === 'archive' ? repos.projects.archive(p.id) : repos.projects.unarchive(p.id);
      snackbar.show({
        message: id === 'archive' ? `Archived ${p.name}` : `Restored ${p.name}`,
        actionLabel: 'Undo',
        onAction: result.undo,
      });
    }
  };

  const card = (p: ProjectItem) => (
    <ProjectCard
      key={p.id}
      project={p}
      now={now}
      layout={mode}
      onPress={open}
      onLongPress={longPress}
      testID={`project-${p.id}`}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-projects">
      <ScreenHeader
        title="Projects"
        onBack={() => router.back()}
        right={
          <>
            <IconButton
              icon={mode === 'grid' ? List : LayoutGrid}
              accessibilityLabel={mode === 'grid' ? 'Show as list' : 'Show as grid'}
              onPress={toggleLayout}
              testID="projects-layout"
            />
            <IconButton
              icon={Plus}
              accessibilityLabel="New project"
              onPress={() => router.push('/project/new')}
              testID="projects-new"
            />
          </>
        }
      />
      <View style={{ paddingHorizontal: layout.screenPadding, paddingBottom: space[2] }}>
        <SegmentedControl<Segment>
          accessibilityLabel="Projects"
          value={segment}
          onChange={setSegment}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'archived', label: 'Archived' },
          ]}
          testID="projects-segment"
        />
      </View>
      {groups.length === 0 ? (
        segment === 'active' ? (
          <EmptyState
            icon={Folder}
            title="Projects group tasks that belong together."
            message="Create one to keep related tasks, sections and progress in a single place."
            action={{ label: 'Create project', onPress: () => router.push('/project/new') }}
            testID="projects-empty"
          />
        ) : (
          <EmptyState
            icon={Folder}
            title="No archived projects."
            message="Projects you archive wait here until you restore them."
            testID="projects-empty-archived"
          />
        )
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: space[16] }}>
          {groups.map(([workspace, items]) => (
            <View key={workspace}>
              <ListHeader title={workspace} count={items.length} />
              {mode === 'grid' ? (
                <View style={{ gap: space[3], paddingHorizontal: layout.screenPadding }}>
                  {Array.from({ length: Math.ceil(items.length / 2) }, (_, row) => (
                    <View key={row} style={{ flexDirection: 'row', gap: space[3] }}>
                      {card(items[row * 2]!)}
                      {items[row * 2 + 1] ? (
                        card(items[row * 2 + 1]!)
                      ) : (
                        <View style={{ flex: 1 }} />
                      )}
                    </View>
                  ))}
                </View>
              ) : (
                <View style={{ gap: space[2], paddingHorizontal: layout.screenPadding }}>
                  {items.map(card)}
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}
      <ActionSheet
        visible={target !== null}
        title={target?.name}
        actions={target ? actionsFor(target) : []}
        onSelect={(id) => target && onAction(target, id)}
        onClose={() => setTarget(null)}
        testID="project-actions"
      />
    </View>
  );
}
