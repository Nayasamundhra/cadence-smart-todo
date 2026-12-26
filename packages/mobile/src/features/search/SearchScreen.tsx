import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { emptyFilter, isFilterEmpty, type FilterDefinition } from '@cadence/shared';
import { ProjectIconView } from '@/components/domain/ProjectIconView';
import { TaskList, type ListEntry } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { ListHeader } from '@/components/ui/ListHeader';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useLocalNow, useRepos } from '@/data/DataProvider';
import { useSearchResults } from '@/data/queries/hooks';
import { SEARCH_TASK_LIMIT } from '@/data/queries/search';
import { BookmarkPlus, Search, SlidersHorizontal, X } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { fontFamily, typography } from '@/design/tokens';
import { errorMessage } from '@/lib/errorMessage';
import { storage } from '@/services/storage';
import { BulkBar } from '../tasks/BulkBar';
import { useTaskRowHandlers } from '../tasks/useTaskRowHandlers';
import { useActiveWorkspaceId } from '../browse/workspaceFilter';
import { filterChips } from './filterChips';
import { filterEntries } from './filterEntries';
import { FilterSheet } from './FilterSheet';
import { SaveViewSheet } from './SaveViewSheet';
import { useFilterNames } from './useFilterNames';

const RECENT_KEY = 'search.recent';
const MAX_RECENT = 8;

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(storage.getString(RECENT_KEY) ?? '[]');
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** Search and filters (doc 03 screen 24): titles, notes and comments; projects and tags by name; a filter sheet; saved views. */
export function SearchScreen() {
  const { colors, space, layout, radius, controls, hairline } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const names = useFilterNames();
  const params = useLocalSearchParams<{ tag?: string; category?: string; q?: string }>();
  const workspaceId = useActiveWorkspaceId();

  const [def, setDef] = useState<FilterDefinition>(() => {
    const base = emptyFilter();
    return {
      ...base,
      where: {
        ...base.where,
        text: params.q,
        tagIds: params.tag ? [String(params.tag)] : undefined,
        categoryIds: params.category ? [String(params.category)] : undefined,
        // Starts in the workspace chosen in Browse, as a chip that can be removed. Not when coming from a tag or
        // category count, which counts every workspace.
        workspaceId: params.tag || params.category ? undefined : (workspaceId ?? undefined),
        status: params.tag || params.category ? 'all' : 'open',
      },
    };
  });
  const [text, setText] = useState(params.q ?? '');
  const [filtering, setFiltering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();
  const [recent, setRecent] = useState(readRecent);

  // The query follows the box a moment after typing stops, so a long word is not searched letter by letter.
  useEffect(() => {
    const t = setTimeout(
      () =>
        setDef((d) =>
          d.where.text === text.trim()
            ? d
            : { ...d, where: { ...d.where, text: text.trim() || undefined } },
        ),
      150,
    );
    return () => clearTimeout(t);
  }, [text]);

  const results = useSearchResults(def, now);
  const handlers = useTaskRowHandlers(results.tasks);
  const chips = filterChips(def, names);
  // The starting workspace alone is not a search yet: keep showing the recent searches.
  const hasQuery = !isFilterEmpty({
    ...def.where,
    workspaceId: def.where.workspaceId === workspaceId ? undefined : def.where.workspaceId,
  });

  const remember = () => {
    const q = text.trim();
    if (!q) return;
    const next = [q, ...recent.filter((r) => r !== q)].slice(0, MAX_RECENT);
    storage.setString(RECENT_KEY, JSON.stringify(next));
    setRecent(next);
  };
  const clearRecent = () => {
    storage.remove(RECENT_KEY);
    setRecent([]);
  };

  const entries = useMemo<ListEntry[]>(() => {
    const out: ListEntry[] = [];
    if (results.projects.length > 0) {
      out.push({
        kind: 'header',
        key: 'h:projects',
        title: 'Projects',
        count: results.projects.length,
      });
      for (const p of results.projects) {
        out.push({
          kind: 'custom',
          key: `p:${p.id}`,
          element: (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Project ${p.name}`}
              onPress={() => router.push(`/project/${p.id}`)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[3],
                minHeight: layout.rowMinHeight,
                paddingHorizontal: layout.screenPadding,
              }}
              testID={`search-project-${p.id}`}
            >
              <ProjectIconView
                name={p.icon}
                size={controls.iconSize.row}
                color={colors.textSecondary}
              />
              <Text>{p.name}</Text>
            </Pressable>
          ),
        });
      }
    }
    if (results.tags.length > 0) {
      out.push({ kind: 'header', key: 'h:tags', title: 'Tags', count: results.tags.length });
      out.push({
        kind: 'custom',
        key: 'tags',
        element: (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: space[2],
              paddingHorizontal: layout.screenPadding,
              paddingBottom: space[2],
            }}
          >
            {results.tags.map((t) => (
              <Chip
                key={t.id}
                label={`#${t.name}`}
                onPress={() =>
                  setDef((d) => ({
                    ...d,
                    where: { ...d.where, text: undefined, tagIds: [t.id], status: 'all' },
                  }))
                }
                testID={`search-tag-${t.id}`}
              />
            ))}
          </View>
        ),
      });
    }
    out.push(...filterEntries(results.tasks, def.groupBy, now, names.categories, 'Tasks'));
    if (results.tasks.length === SEARCH_TASK_LIMIT) {
      out.push({
        kind: 'custom',
        key: 'limit',
        element: (
          <Text
            variant="caption"
            color="textSecondary"
            style={{ padding: layout.screenPadding }}
            testID="search-limit"
          >
            {`Showing the first ${SEARCH_TASK_LIMIT} tasks. Add a word or a filter to narrow it down.`}
          </Text>
        ),
      });
    }
    return out;
  }, [results, router, space, layout, controls, colors, def.groupBy, now, names]);

  const save = (name: string, icon: string) => {
    try {
      repos.savedFilters.create({ name, icon, definition: def });
      setSaving(false);
      setSaveError(undefined);
      snackbar.show({ message: `Saved view ${name}` });
    } catch (e) {
      setSaveError(errorMessage(e));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-search">
      <ScreenHeader
        title="Search"
        onBack={() => router.back()}
        right={
          <>
            <IconButton
              icon={SlidersHorizontal}
              accessibilityLabel="Filters"
              onPress={() => setFiltering(true)}
              testID="search-filter"
            />
            <IconButton
              icon={BookmarkPlus}
              accessibilityLabel="Save as view"
              onPress={() => setSaving(true)}
              disabled={!hasQuery}
              testID="search-save"
            />
          </>
        }
      />
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
          marginHorizontal: layout.screenPadding,
          paddingHorizontal: space[3],
          minHeight: controls.buttonHeight.md,
          borderRadius: radius.md,
          borderWidth: hairline,
          borderColor: colors.borderStrong,
          backgroundColor: colors.surface,
        }}
      >
        <Search size={controls.iconSize.row} color={colors.textSecondary} />
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={remember}
          autoFocus
          returnKeyType="search"
          placeholder="Search tasks, projects and tags"
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel="Search"
          style={{
            flex: 1,
            color: colors.text,
            fontFamily: fontFamily.regular,
            fontSize: typography.body.size,
          }}
          testID="search-input"
        />
        {text ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setText('')}
            hitSlop={space[2]}
            testID="search-clear"
          >
            <X size={controls.iconSize.row} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {chips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{
            gap: space[2],
            padding: layout.screenPadding,
            paddingBottom: space[2],
          }}
        >
          {chips.map((c) => (
            <Chip
              key={c.id}
              label={c.label}
              selected
              onRemove={() => setDef(c.remove(def))}
              testID={`chip-${c.id}`}
            />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: space[2] }} />
      )}
      {!hasQuery ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: space[16] }}
          keyboardShouldPersistTaps="handled"
        >
          {recent.length > 0 ? (
            <>
              <ListHeader
                title="Recent searches"
                action={{ label: 'Clear', onPress: clearRecent }}
              />
              {recent.map((r) => (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  accessibilityLabel={`Search for ${r}`}
                  onPress={() => setText(r)}
                  style={{
                    minHeight: layout.rowMinHeight,
                    justifyContent: 'center',
                    paddingHorizontal: layout.screenPadding,
                  }}
                  testID={`recent-${r}`}
                >
                  <Text>{r}</Text>
                </Pressable>
              ))}
            </>
          ) : (
            <EmptyState
              icon={Search}
              title="Find anything."
              message="Type to search the titles, notes and comments of your tasks, and the names of projects and tags."
              testID="search-hint"
            />
          )}
        </ScrollView>
      ) : results.tasks.length === 0 &&
        results.projects.length === 0 &&
        results.tags.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matches."
          message="Try fewer words, or remove a filter."
          testID="search-empty"
        />
      ) : (
        <TaskList testID="search-results" entries={entries} now={now} {...handlers} />
      )}
      <FilterSheet
        visible={filtering}
        value={def}
        onApply={setDef}
        onClose={() => setFiltering(false)}
      />
      <SaveViewSheet
        visible={saving}
        error={saveError}
        onSave={save}
        onClose={() => setSaving(false)}
      />
      <BulkBar />
    </View>
  );
}
