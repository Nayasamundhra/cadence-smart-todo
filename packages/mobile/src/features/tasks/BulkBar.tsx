import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DateTimePickerSheet } from '@/components/domain/DateTimePickerSheet';
import { PriorityPicker } from '@/components/domain/PriorityPicker';
import { ProjectPicker } from '@/components/domain/ProjectPicker';
import { TagPicker } from '@/components/domain/TagPicker';
import { Dialog } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useLocalNow } from '@/data/DataProvider';
import { usePreferences } from '@/data/queries/hooks';
import { Archive, Check, CalendarDays, Flag, Folder, Tag, Trash2, X } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useBulkStore } from './bulkStore';
import { useTaskActions } from './TaskActionsProvider';

type Picker = 'project' | 'date' | 'priority' | 'tags' | 'delete' | null;

/** The bar that replaces the tab bar while rows are selected (T-14): complete, move, date, priority, tag, archive, delete. */
export function BulkBar() {
  const { colors, space, layout, hairline } = useTheme();
  const insets = useSafeAreaInsets();
  const actions = useTaskActions();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const active = useBulkStore((s) => s.active);
  const selected = useBulkStore((s) => s.selected);
  const exit = useBulkStore((s) => s.exit);
  const [picker, setPicker] = useState<Picker>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  if (!active) return null;

  const ids = [...selected];
  const n = ids.length;
  const close = () => setPicker(null);

  return (
    <>
      <View
        testID="bulk-bar"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingBottom: insets.bottom,
          backgroundColor: colors.surface,
          borderTopWidth: hairline,
          borderTopColor: colors.border,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[2] }}>
          <IconButton
            icon={X}
            accessibilityLabel="Exit selection"
            onPress={exit}
            testID="bulk-exit"
          />
          <Text
            variant="bodyStrong"
            style={{ minWidth: space[16] }}
            testID="bulk-count"
            accessibilityLiveRegion="polite"
          >
            {`${n} selected`}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ alignItems: 'center' }}
          >
            <IconButton
              icon={Check}
              accessibilityLabel="Complete selected"
              onPress={() => actions.bulk.complete(ids)}
              testID="bulk-complete"
            />
            <IconButton
              icon={Folder}
              accessibilityLabel="Move selected"
              onPress={() => setPicker('project')}
              testID="bulk-move"
            />
            <IconButton
              icon={CalendarDays}
              accessibilityLabel="Set date on selected"
              onPress={() => setPicker('date')}
              testID="bulk-date"
            />
            <IconButton
              icon={Flag}
              accessibilityLabel="Set priority on selected"
              onPress={() => setPicker('priority')}
              testID="bulk-priority"
            />
            <IconButton
              icon={Tag}
              accessibilityLabel="Add tag to selected"
              onPress={() => setPicker('tags')}
              testID="bulk-tag"
            />
            <IconButton
              icon={Archive}
              accessibilityLabel="Archive selected"
              onPress={() => actions.bulk.archive(ids)}
              testID="bulk-archive"
            />
            <IconButton
              icon={Trash2}
              accessibilityLabel="Delete selected"
              color="danger"
              onPress={() => setPicker('delete')}
              testID="bulk-delete"
            />
          </ScrollView>
        </View>
      </View>

      <ProjectPicker
        visible={picker === 'project'}
        selectedId={null}
        onSelect={(projectId) => actions.bulk.move(ids, { project_id: projectId })}
        onClose={close}
      />
      <DateTimePickerSheet
        key={picker === 'date' ? 'open' : 'closed'}
        visible={picker === 'date'}
        dateOnly
        value={{ date: null, time: null, recurrence: null, reminderOffsets: [] }}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => actions.bulk.setDueDate(ids, v.date)}
        onClose={close}
      />
      <Sheet
        visible={picker === 'priority'}
        onClose={close}
        title="Priority"
        snapPoints={['30%']}
        testID="bulk-priority-sheet"
      >
        <View style={{ padding: layout.screenPadding }}>
          <PriorityPicker
            value={0}
            onChange={(p) => {
              actions.bulk.setPriority(ids, p);
              close();
            }}
            testID="bulk-priority-picker"
          />
        </View>
      </Sheet>
      <TagPicker
        visible={picker === 'tags'}
        selectedIds={tagIds}
        onChange={(next) => {
          // Each tag chosen is added to every selected task.
          const added = next.filter((t) => !tagIds.includes(t));
          setTagIds(next);
          for (const t of added) actions.bulk.addTag(ids, t);
        }}
        onClose={() => {
          setTagIds([]);
          close();
        }}
      />
      <Dialog
        visible={picker === 'delete'}
        title={`Delete ${n} ${n === 1 ? 'task' : 'tasks'}?`}
        message="You can undo this for a few seconds, or restore them later from Recently deleted."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          close();
          actions.bulk.remove(ids);
        }}
        onCancel={close}
      />
    </>
  );
}
