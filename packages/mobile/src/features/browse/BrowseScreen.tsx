import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SMART_LISTS } from '@cadence/shared';
import { Fab } from '@/components/domain/Fab';
import { ProjectCard } from '@/components/domain/ProjectCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { IconButton } from '@/components/ui/IconButton';
import { ListHeader } from '@/components/ui/ListHeader';
import { Text } from '@/components/ui/Text';
import { useLocalNow } from '@/data/DataProvider';
import { useInboxCount, useProjects, useSavedViews, useWorkspaces } from '@/data/queries/hooks';
import {
  CalendarCheck,
  CalendarDays,
  CalendarX,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Flag,
  Inbox,
  ListChecks,
  Pencil,
  Search,
  Tag,
  type LucideIcon,
} from '@/design/icons/lucide';
import { projectIcon } from '@/design/icons/projectIcons';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { useActiveWorkspaceId, useWorkspaceFilterStore } from './workspaceFilter';
import { WorkspacesSheet } from './WorkspacesSheet';

interface LinkRow {
  id: string;
  title: string;
  icon: LucideIcon;
  href: string;
  count?: number;
}

const SMART_ICONS: Record<string, LucideIcon> = {
  overdue: CircleAlert,
  'high-priority': Flag,
  'no-date': CalendarX,
  'recently-completed': CircleCheck,
};

/**
 * Browse (doc 03 section 3.5): the workspace switcher, the task lists, smart lists, saved views, projects grouped
 * by workspace and the way into Categories and tags. The search icon opens Search; the FAB adds a task.
 */
export function BrowseScreen() {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const router = useRouter();
  const quickAdd = useQuickAdd();
  const now = useLocalNow();
  const inbox = useInboxCount();
  const workspaces = useWorkspaces();
  const projects = useProjects();
  const savedViews = useSavedViews();
  const activeId = useActiveWorkspaceId();
  const select = useWorkspaceFilterStore((s) => s.select);
  const [editing, setEditing] = useState(false);

  const activeWorkspaces = workspaces.filter((w) => !w.archived_at);
  const shown = useMemo(
    () =>
      projects.filter((p) => !p.archived_at && (activeId === null || p.workspace_id === activeId)),
    [projects, activeId],
  );
  const groups = useMemo(() => {
    const byWs = new Map<string, typeof shown>();
    for (const p of shown) byWs.set(p.workspace_name, [...(byWs.get(p.workspace_name) ?? []), p]);
    return [...byWs.entries()];
  }, [shown]);

  const lists: LinkRow[] = [
    { id: 'inbox', title: 'Inbox', icon: Inbox, href: '/inbox', count: inbox },
    { id: 'today', title: 'Today', icon: CalendarCheck, href: '/today' },
    { id: 'upcoming', title: 'Upcoming', icon: CalendarDays, href: '/tasks/upcoming' },
    { id: 'all', title: 'All tasks', icon: ListChecks, href: '/tasks/all' },
    { id: 'completed', title: 'Completed', icon: CircleCheck, href: '/tasks/completed' },
  ];
  const smart: LinkRow[] = SMART_LISTS.map((s) => ({
    id: `smart-${s.id}`,
    title: s.title,
    icon: SMART_ICONS[s.id]!,
    href: `/view/${s.id}`,
  }));

  const linkRow = (r: LinkRow) => (
    <Pressable
      key={r.id}
      testID={`browse-${r.id}`}
      accessibilityRole="button"
      accessibilityLabel={
        r.count !== undefined
          ? `${r.title}, ${r.count} ${r.count === 1 ? 'task' : 'tasks'}`
          : r.title
      }
      onPress={() => router.push(r.href)}
      style={({ pressed }) => ({
        minHeight: layout.rowMinHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingHorizontal: layout.screenPadding,
        backgroundColor: pressed ? colors.surfaceAlt : colors.bg,
      })}
    >
      <r.icon
        size={theme.controls.iconSize.row}
        color={colors.textSecondary}
        strokeWidth={theme.controls.iconStroke}
      />
      <Text variant="body" style={{ flex: 1 }}>
        {r.title}
      </Text>
      {r.count !== undefined && r.count > 0 && (
        <Text variant="callout" color="textSecondary">
          {r.count}
        </Text>
      )}
      <ChevronRight
        size={theme.controls.iconSize.row}
        color={colors.textTertiary}
        strokeWidth={theme.controls.iconStroke}
      />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-browse">
      <ScreenHeader
        title="Browse"
        right={
          <IconButton
            icon={Search}
            accessibilityLabel="Search"
            onPress={() => router.push('/search')}
            testID="browse-search"
          />
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: space[16] + layout.fabSize }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{
            gap: space[2],
            paddingHorizontal: layout.screenPadding,
            paddingBottom: space[2],
            alignItems: 'center',
          }}
          testID="workspace-switcher"
        >
          <Chip
            label="All"
            selected={activeId === null}
            onPress={() => select(null)}
            testID="ws-all"
          />
          {activeWorkspaces.map((w) => (
            <Chip
              key={w.id}
              label={w.name}
              selected={activeId === w.id}
              dotColor={theme.swatch(w.color as SwatchKey)}
              onPress={() => select(w.id)}
              testID={`ws-${w.id}`}
            />
          ))}
          <IconButton
            icon={Pencil}
            accessibilityLabel="Edit workspaces"
            onPress={() => setEditing(true)}
            testID="ws-manage"
          />
        </ScrollView>

        {lists.map(linkRow)}

        <ListHeader title="Smart lists" />
        {smart.map(linkRow)}

        {savedViews.length > 0 && (
          <>
            <ListHeader title="Saved views" count={savedViews.length} />
            {savedViews.map((v) => {
              const Icon = projectIcon(v.icon);
              return (
                <Pressable
                  key={v.id}
                  testID={`saved-view-${v.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${v.name}, saved view`}
                  onPress={() => router.push(`/view/${v.id}`)}
                  style={({ pressed }) => ({
                    minHeight: layout.rowMinHeight,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[3],
                    paddingHorizontal: layout.screenPadding,
                    backgroundColor: pressed ? colors.surfaceAlt : colors.bg,
                  })}
                >
                  <Icon
                    size={theme.controls.iconSize.row}
                    color={colors.textSecondary}
                    strokeWidth={theme.controls.iconStroke}
                  />
                  <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                    {v.name}
                  </Text>
                  <ChevronRight
                    size={theme.controls.iconSize.row}
                    color={colors.textTertiary}
                    strokeWidth={theme.controls.iconStroke}
                  />
                </Pressable>
              );
            })}
          </>
        )}

        <ListHeader
          title="Projects"
          count={shown.length}
          action={{ label: 'See all', onPress: () => router.push('/projects') }}
        />
        {groups.length === 0 ? (
          <View
            style={{
              paddingHorizontal: layout.screenPadding,
              gap: space[2],
              alignItems: 'flex-start',
            }}
          >
            <Text variant="callout" color="textSecondary" testID="browse-no-projects">
              {activeId
                ? 'No projects in this workspace yet.'
                : 'Projects group tasks that belong together.'}
            </Text>
            <Button
              label="Create project"
              variant="secondary"
              size="sm"
              onPress={() => router.push('/project/new')}
              testID="browse-create-project"
            />
          </View>
        ) : (
          groups.map(([workspace, items]) => (
            <View key={workspace} style={{ gap: space[2] }}>
              {activeId === null && groups.length > 1 && (
                <Text
                  variant="caption"
                  color="textSecondary"
                  style={{ paddingHorizontal: layout.screenPadding }}
                >
                  {workspace}
                </Text>
              )}
              <View style={{ gap: space[2], paddingHorizontal: layout.screenPadding }}>
                {items.map((p) => (
                  <ProjectCard
                    key={p.id}
                    project={p}
                    now={now}
                    layout="list"
                    onPress={(id) => router.push(`/project/${id}`)}
                    testID={`project-${p.id}`}
                  />
                ))}
              </View>
            </View>
          ))
        )}

        <View style={{ height: space[4] }} />
        {linkRow({ id: 'organize', title: 'Categories & tags', icon: Tag, href: '/organize' })}
      </ScrollView>
      <Fab aboveTabBar onPress={() => quickAdd.open({ projectId: null })} />
      <WorkspacesSheet visible={editing} onClose={() => setEditing(false)} />
    </View>
  );
}
