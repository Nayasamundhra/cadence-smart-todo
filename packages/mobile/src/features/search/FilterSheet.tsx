import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import {
  FILTER_GROUPS,
  FILTER_SORTS,
  INBOX_PROJECT,
  emptyFilter,
  formatDayShort,
  isFilterEmpty,
  type DateString,
  type FilterDefinition,
  type FilterWhere,
} from '@cadence/shared';
import { MonthGrid } from '@/components/domain/MonthGrid';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';
import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { useLocalNow } from '@/data/DataProvider';
import {
  useCategories,
  usePreferences,
  useProjects,
  useTags,
  useWorkspaces,
} from '@/data/queries/hooks';
import { useTheme } from '@/design/ThemeProvider';
import { PRIORITY_LABEL } from './filterChips';

const SORT_LABEL: Record<(typeof FILTER_SORTS)[number], string> = {
  manual: 'Manual',
  due: 'Due date',
  priority: 'Priority',
  created: 'Newest',
  title: 'Title',
  completed: 'Completed',
};
const GROUP_LABEL: Record<(typeof FILTER_GROUPS)[number], string> = {
  none: 'None',
  project: 'Project',
  due: 'Due date',
  priority: 'Priority',
  category: 'Category',
};
const DATES: { id: NonNullable<FilterWhere['date']>['preset']; label: string }[] = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'next7', label: 'Next 7 days' },
  { id: 'next30', label: 'Next 30 days' },
  { id: 'nodate', label: 'No date' },
  { id: 'custom', label: 'Between…' },
];

export interface FilterSheetProps {
  visible: boolean;
  value: FilterDefinition;
  onApply: (def: FilterDefinition) => void;
  onClose: () => void;
}

/** Toggle `id` in a list; an empty list becomes undefined (no condition). */
const toggle = <T,>(list: readonly T[] | undefined, id: T): T[] | undefined => {
  const next = list?.includes(id) ? list.filter((x) => x !== id) : [...(list ?? []), id];
  return next.length ? next : undefined;
};

/**
 * The filter sheet of screen 24: status, dates, priority, workspace, project, category, tags (any or all), reminder,
 * repeat and attachment tests, archived, and the sort and grouping. Edits a draft; "Apply" hands it back, "Reset" clears it.
 */
export function FilterSheet({ visible, value, onApply, onClose }: FilterSheetProps) {
  const { controls } = useTheme();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filters"
      snapPoints={[controls.sheetSnap.tall]}
      scrollable
      testID="filter-sheet"
    >
      {visible ? <FilterForm value={value} onApply={onApply} onClose={onClose} /> : null}
    </Sheet>
  );
}

function FilterForm({ value, onApply, onClose }: Omit<FilterSheetProps, 'visible'>) {
  const { space, layout, swatch } = useTheme();
  const projects = useProjects();
  const categories = useCategories();
  const tags = useTags();
  const workspaces = useWorkspaces();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const [bound, setBound] = useState<'from' | 'to' | null>(null);
  const [draft, setDraft] = useState(value);
  const w = draft.where;
  const set = (patch: Partial<FilterWhere>) => setDraft({ ...draft, where: { ...w, ...patch } });

  /** Set one end of the custom range. Ends given the wrong way round are swapped. */
  const setDay = (which: 'from' | 'to', day: DateString) => {
    if (!w.date) return;
    const next = { ...w.date, [which]: day };
    const swap = next.from && next.to && next.from > next.to;
    set({ date: swap ? { ...next, from: next.to, to: next.from } : next });
    setBound(null);
  };

  const group = (title: string, children: ReactNode) => (
    <View style={{ gap: space[2] }}>
      <Text variant="overline" color="textSecondary">
        {title}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>{children}</View>
    </View>
  );
  const triState = (label: string, key: 'hasReminder' | 'recurring' | 'hasAttachment') =>
    group(
      label,
      <>
        <Chip
          label="Any"
          selected={w[key] === undefined}
          onPress={() => set({ [key]: undefined })}
          testID={`f-${key}-any`}
        />
        <Chip
          label="Yes"
          selected={w[key] === true}
          onPress={() => set({ [key]: true })}
          testID={`f-${key}-yes`}
        />
        <Chip
          label="No"
          selected={w[key] === false}
          onPress={() => set({ [key]: false })}
          testID={`f-${key}-no`}
        />
      </>,
    );

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: layout.screenPadding, gap: space[4] }}>
        {group(
          'Status',
          (['open', 'completed', 'all'] as const).map((s) => (
            <Chip
              key={s}
              label={s === 'open' ? 'Open' : s === 'completed' ? 'Completed' : 'All'}
              selected={w.status === s}
              onPress={() => set({ status: s })}
              testID={`f-status-${s}`}
            />
          )),
        )}
        {group(
          'Date',
          <>
            <Chip
              label="Any"
              selected={!w.date}
              onPress={() => set({ date: undefined })}
              testID="f-date-any"
            />
            {DATES.map((d) => (
              <Chip
                key={d.id}
                label={d.label}
                selected={w.date?.preset === d.id}
                onPress={() => {
                  set({ date: { field: w.date?.field ?? 'due', preset: d.id } });
                  setBound(d.id === 'custom' ? 'from' : null);
                }}
                testID={`f-date-${d.id}`}
              />
            ))}
          </>,
        )}
        {w.date?.preset === 'custom'
          ? group(
              'Between',
              (['from', 'to'] as const).map((b) => {
                const day = w.date?.[b];
                return (
                  <Chip
                    key={b}
                    label={`${b === 'from' ? 'From' : 'To'}: ${day ? formatDayShort(day, now) : 'any day'}`}
                    selected={bound === b}
                    onPress={() => setBound(bound === b ? null : b)}
                    testID={`f-date-${b}`}
                  />
                );
              }),
            )
          : null}
        {w.date?.preset === 'custom' && bound ? (
          <MonthGrid
            key={bound}
            value={w.date[bound] ?? null}
            today={now.date}
            weekStart={weekStart}
            onSelect={(day) => setDay(bound, day)}
            testID="f-date-grid"
          />
        ) : null}
        {w.date && w.date.preset !== 'overdue'
          ? group(
              'Date applies to',
              (['due', 'planned'] as const).map((f) => (
                <Chip
                  key={f}
                  label={f === 'due' ? 'Deadline' : 'Planned day'}
                  selected={w.date?.field === f}
                  onPress={() => set({ date: { ...w.date!, field: f } })}
                  testID={`f-field-${f}`}
                />
              )),
            )
          : null}
        {group(
          'Priority',
          [4, 3, 2, 1, 0].map((p) => (
            <Chip
              key={p}
              label={PRIORITY_LABEL[p]!}
              selected={w.priorities?.includes(p as 0) ?? false}
              onPress={() => set({ priorities: toggle(w.priorities, p as 0) })}
              testID={`f-priority-${p}`}
            />
          )),
        )}
        {workspaces.length > 1
          ? group(
              'Workspace',
              <>
                <Chip
                  label="Any"
                  selected={!w.workspaceId}
                  onPress={() => set({ workspaceId: undefined })}
                  testID="f-workspace-any"
                />
                {workspaces
                  .filter((x) => !x.archived_at || x.id === w.workspaceId)
                  .map((x) => (
                    <Chip
                      key={x.id}
                      label={x.name}
                      dotColor={swatch(x.color as never)}
                      selected={w.workspaceId === x.id}
                      onPress={() => set({ workspaceId: x.id })}
                      testID={`f-workspace-${x.id}`}
                    />
                  ))}
              </>,
            )
          : null}
        {group(
          'Project',
          <>
            <Chip
              label="Inbox"
              selected={w.projectIds?.includes(INBOX_PROJECT) ?? false}
              onPress={() => set({ projectIds: toggle(w.projectIds, INBOX_PROJECT) })}
              testID="f-project-inbox"
            />
            {projects
              .filter((p) => !p.archived_at)
              .map((p) => (
                <Chip
                  key={p.id}
                  label={p.name}
                  dotColor={swatch(p.color as never)}
                  selected={w.projectIds?.includes(p.id) ?? false}
                  onPress={() => set({ projectIds: toggle(w.projectIds, p.id) })}
                  testID={`f-project-${p.id}`}
                />
              ))}
          </>,
        )}
        {categories.length > 0
          ? group(
              'Category',
              categories.map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  dotColor={swatch(c.color as never)}
                  selected={w.categoryIds?.includes(c.id) ?? false}
                  onPress={() => set({ categoryIds: toggle(w.categoryIds, c.id) })}
                  testID={`f-category-${c.id}`}
                />
              )),
            )
          : null}
        {tags.length > 0
          ? group(
              'Tags',
              <>
                {tags.map((t) => (
                  <Chip
                    key={t.id}
                    label={t.name}
                    selected={w.tagIds?.includes(t.id) ?? false}
                    onPress={() => set({ tagIds: toggle(w.tagIds, t.id) })}
                    testID={`f-tag-${t.id}`}
                  />
                ))}
              </>,
            )
          : null}
        {(w.tagIds?.length ?? 0) > 1
          ? group(
              'Match tags',
              (['any', 'all'] as const).map((m) => (
                <Chip
                  key={m}
                  label={m === 'any' ? 'Any of them' : 'All of them'}
                  selected={w.tagMode === m}
                  onPress={() => set({ tagMode: m })}
                  testID={`f-tagmode-${m}`}
                />
              )),
            )
          : null}
        {triState('Reminder', 'hasReminder')}
        {triState('Repeats', 'recurring')}
        {triState('Attachment', 'hasAttachment')}
        {group(
          'Sort by',
          FILTER_SORTS.map((s) => (
            <Chip
              key={s}
              label={SORT_LABEL[s]}
              selected={draft.sort === s}
              onPress={() => setDraft({ ...draft, sort: s })}
              testID={`f-sort-${s}`}
            />
          )),
        )}
        {group(
          'Group by',
          FILTER_GROUPS.map((g) => (
            <Chip
              key={g}
              label={GROUP_LABEL[g]}
              selected={draft.groupBy === g}
              onPress={() => setDraft({ ...draft, groupBy: g })}
              testID={`f-group-${g}`}
            />
          )),
        )}
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text>Include archived</Text>
          <Switch
            value={w.includeArchived}
            onValueChange={(v) => set({ includeArchived: v })}
            accessibilityLabel="Include archived"
            testID="f-archived"
          />
        </View>
      </ScrollView>
      {/* Outside the scroll area, so Apply is always in reach. */}
      <View
        style={{ flexDirection: 'row', gap: space[3], paddingHorizontal: layout.screenPadding }}
      >
        <View style={{ flex: 1 }}>
          <Button
            label="Reset"
            variant="secondary"
            disabled={
              isFilterEmpty({ ...w, text: undefined }) &&
              draft.sort === 'manual' &&
              draft.groupBy === 'none'
            }
            onPress={() =>
              setDraft({ ...emptyFilter(), where: { ...emptyFilter().where, text: w.text } })
            }
            testID="filter-reset"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            label="Apply"
            onPress={() => {
              onApply(draft);
              onClose();
            }}
            testID="filter-apply"
          />
        </View>
      </View>
    </>
  );
}
