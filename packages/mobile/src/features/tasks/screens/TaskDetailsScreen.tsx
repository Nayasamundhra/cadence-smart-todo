import { useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { dueLabel, formatDayShort, localNowAt } from '@cadence/shared';
import { type Choice, ChoiceSheet } from '@/components/domain/ChoiceSheet';
import { DateTimePickerSheet, type DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import { PriorityPicker, PRIORITY_LABELS } from '@/components/domain/PriorityPicker';
import { ProjectPicker } from '@/components/domain/ProjectPicker';
import { summarize } from '@/components/domain/recurrenceChoice';
import { SubtaskRow } from '@/components/domain/SubtaskRow';
import { TagPicker } from '@/components/domain/TagPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Checkbox } from '@/components/ui/Checkbox';
import { Chip } from '@/components/ui/Chip';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { Sheet } from '@/components/ui/Sheet';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useData, useLocalNow } from '@/data/DataProvider';
import {
  useCategories,
  useComments,
  usePreferences,
  useReminders,
  useSubtasks,
  useTask,
  useTaskTags,
} from '@/data/queries/hooks';
import { Ellipsis, Send } from '@/design/icons/lucide';
import { fontFamily, typography, type SwatchKey } from '@/design/tokens';
import { useTheme } from '@/design/ThemeProvider';
import { applyDateTime } from '../taskEdits';
import { useTaskActions } from '../TaskActionsProvider';

type Picker = 'due' | 'planned' | 'priority' | 'duration' | 'category' | 'tags' | 'project' | null;

const DURATIONS: Choice[] = [15, 30, 45, 60, 90, 120, 180, 240].map((m) => ({
  id: String(m),
  label: m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`,
}));
const durationText = (m: number) =>
  DURATIONS.find((d) => d.id === String(m))?.label ?? `${m} minutes`;

/** Task details (screen 15): everything about a task, each property editable in place (T-02). */
export function TaskDetailsScreen({ id }: { id: string }) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const router = useRouter();
  const snackbar = useSnackbar();
  const { repos, timeZone } = useData();
  const actions = useTaskActions();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const task = useTask(id);
  const subtasks = useSubtasks(id);
  const tags = useTaskTags(id);
  const reminders = useReminders(id);
  const comments = useComments(id);
  const categories = useCategories();
  const [picker, setPicker] = useState<Picker>(null);
  const [subtaskText, setSubtaskText] = useState('');
  // Adding a subtask pushes the input one row down, under the keyboard on iOS. Remember where the section
  // and the input are, and scroll the input back up when it moves after an add.
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const subtaskSectionY = useRef(0);
  const justAddedSubtask = useRef(false);
  const { height: windowHeight } = useWindowDimensions();
  const keepSubtaskInputVisible = (e: LayoutChangeEvent) => {
    if (!justAddedSubtask.current) return;
    justAddedSubtask.current = false;
    const y = subtaskSectionY.current + e.nativeEvent.layout.y;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - windowHeight * 0.3), animated: true });
  };
  const [comment, setComment] = useState('');

  if (!task) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-task-details">
        <ScreenHeader title="Task" onBack={() => router.back()} />
        <Text
          variant="body"
          color="textSecondary"
          style={{ padding: layout.screenPadding }}
          testID="task-missing"
        >
          This task is no longer available.
        </Text>
      </View>
    );
  }

  const done = task.completed_at !== null;
  const category = categories.find((c) => c.id === task.category_id);
  const offsets = reminders
    .filter((r) => r.kind === 'relative' && r.deleted_at === null)
    .map((r) => r.offset_min as number);
  const dateTime: DateTimeValue = {
    date: task.due_date,
    time: task.due_time,
    recurrence:
      task.rrule && task.recurrence_mode ? { rrule: task.rrule, mode: task.recurrence_mode } : null,
    reminderOffsets: offsets,
  };
  const due = dueLabel({ ...task, deleted_at: null }, now);
  const localDay = (iso: string) => formatDayShort(localNowAt(new Date(iso), timeZone).date, now);

  const update = (patch: Parameters<typeof repos.tasks.update>[1]) => repos.tasks.update(id, patch);
  const commitTitle = (text: string) => {
    const next = text.trim();
    if (next.length > 0 && next !== task.title) update({ title: next });
  };
  const commitNotes = (text: string) => {
    if (text.trim() !== (task.notes ?? '').trim())
      update({ notes: text.trim() === '' ? null : text });
  };

  const row = (
    label: string,
    value: string,
    onPress: () => void,
    testID: string,
    danger = false,
  ) => (
    <Pressable
      key={testID}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      style={{
        minHeight: layout.rowMinHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
      }}
    >
      <Text variant="callout" color="textSecondary" style={{ width: space[16] + space[8] }}>
        {label}
      </Text>
      <Text variant="body" color={danger ? 'danger' : 'text'} style={{ flex: 1 }} numberOfLines={2}>
        {value}
      </Text>
    </Pressable>
  );

  // Properties that are set become rows; the rest wait as "Add" chips (doc 03 screen 15).
  const setRows = [];
  const missing: { key: string; label: string; open: () => void }[] = [];
  if (task.due_date)
    setRows.push(
      row('Due', due ? due.text : '', () => setPicker('due'), 'detail-due', due?.overdue),
    );
  else missing.push({ key: 'due', label: 'Add due date', open: () => setPicker('due') });
  if (task.planned_date)
    setRows.push(
      row(
        'Planned',
        formatDayShort(task.planned_date, now),
        () => setPicker('planned'),
        'detail-planned',
      ),
    );
  else missing.push({ key: 'planned', label: 'Add plan', open: () => setPicker('planned') });
  if (task.due_date && offsets.length > 0) {
    setRows.push(
      row(
        'Reminder',
        offsets
          .map((m) =>
            m === 0
              ? 'At time'
              : m >= 1440
                ? '1 day before'
                : m >= 60
                  ? `${m / 60} h before`
                  : `${m} min before`,
          )
          .join(', '),
        () => setPicker('due'),
        'detail-reminder',
      ),
    );
  } else if (task.due_date && task.due_time)
    missing.push({ key: 'reminder', label: 'Add reminder', open: () => setPicker('due') });
  if (task.rrule && task.recurrence_mode)
    setRows.push(
      row(
        'Repeat',
        summarize({ rrule: task.rrule, mode: task.recurrence_mode }),
        () => setPicker('due'),
        'detail-repeat',
      ),
    );
  else if (task.due_date)
    missing.push({ key: 'repeat', label: 'Add repeat', open: () => setPicker('due') });
  if (task.priority > 0)
    setRows.push(
      row(
        'Priority',
        `${PRIORITY_LABELS[task.priority]}`,
        () => setPicker('priority'),
        'detail-priority',
      ),
    );
  else missing.push({ key: 'priority', label: 'Add priority', open: () => setPicker('priority') });
  if (task.duration_min)
    setRows.push(
      row(
        'Duration',
        durationText(task.duration_min),
        () => setPicker('duration'),
        'detail-duration',
      ),
    );
  else missing.push({ key: 'duration', label: 'Add duration', open: () => setPicker('duration') });
  if (category)
    setRows.push(row('Category', category.name, () => setPicker('category'), 'detail-category'));
  else missing.push({ key: 'category', label: 'Add category', open: () => setPicker('category') });
  if (tags.length > 0)
    setRows.push(
      row('Tags', tags.map((t) => `@${t.name}`).join(' '), () => setPicker('tags'), 'detail-tags'),
    );
  else missing.push({ key: 'tags', label: 'Add tags', open: () => setPicker('tags') });

  const addSubtask = () => {
    const text = subtaskText.trim();
    if (!text) return;
    justAddedSubtask.current = true;
    repos.subtasks.addMany(id, text);
    setSubtaskText('');
  };
  const sendComment = () => {
    if (comment.trim().length === 0) return;
    repos.comments.add({ task_id: id, body: comment });
    setComment('');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-task-details">
      <ScreenHeader
        title=""
        onBack={() => router.back()}
        right={
          <Menu
            testID="detail-menu-native"
            items={[
              { id: 'edit', title: 'Edit' },
              { id: 'duplicate', title: 'Duplicate' },
              { id: 'archive', title: task.archived_at ? 'Unarchive' : 'Archive' },
              { id: 'delete', title: 'Delete', destructive: true },
            ]}
            onSelect={(action) => {
              if (action === 'edit') router.push(`/task/${id}/edit`);
              else if (action === 'duplicate') {
                const copy = repos.tasks.duplicate(id);
                snackbar.show({ message: 'Duplicated', actionLabel: 'Undo', onAction: copy.undo });
              } else if (action === 'archive') {
                if (task.archived_at) repos.tasks.unarchive(id);
                else {
                  actions.archive(task);
                  router.back();
                }
              } else if (action === 'delete') {
                actions.remove(task);
                router.back();
              }
            }}
          >
            <IconButton icon={Ellipsis} accessibilityLabel="More actions" testID="detail-menu" />
          </Menu>
        }
      />
      <ScrollView
        ref={scrollRef}
        // iOS: scroll the focused field above the keyboard (Android resizes the window instead).
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: layout.screenPadding,
          paddingBottom: space[16],
          gap: space[4],
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: space[2],
            marginLeft: -space[2],
          }}
        >
          <Checkbox
            checked={done}
            priority={task.priority}
            accessibilityLabel={`${done ? 'Reopen' : 'Complete'} ${task.title}`}
            onChange={(next) => actions.toggleComplete(task, next)}
            testID="detail-check"
          />
          <TextInput
            key={task.title}
            testID="detail-title"
            accessibilityLabel="Title"
            multiline
            defaultValue={task.title}
            maxLength={500}
            onEndEditing={(e) => commitTitle(e.nativeEvent.text)}
            style={{
              flex: 1,
              fontFamily: fontFamily.semibold,
              fontSize: typography.title2.size,
              lineHeight: typography.title2.lineHeight,
              color: done ? colors.textTertiary : colors.text,
              paddingTop: space[2],
            }}
          />
        </View>

        <Pressable
          testID="detail-project"
          accessibilityRole="button"
          accessibilityLabel={`Project: ${task.project_name ?? 'Inbox'}`}
          onPress={() => task.parent_task_id === null && setPicker('project')}
        >
          <Text variant="callout" color="textSecondary">
            {task.project_name ?? 'Inbox'}
          </Text>
        </Pressable>

        <View>{setRows}</View>
        {missing.length > 0 && (
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}
            testID="detail-add-chips"
          >
            {missing.map((m) => (
              <Chip key={m.key} label={m.label} onPress={m.open} testID={`detail-add-${m.key}`} />
            ))}
          </View>
        )}

        <View style={{ gap: space[1] }}>
          <Text variant="overline" color="textSecondary">
            Notes
          </Text>
          <TextInput
            key={task.notes ?? ''}
            testID="detail-notes"
            accessibilityLabel="Notes"
            multiline
            defaultValue={task.notes ?? ''}
            placeholder="Add notes"
            placeholderTextColor={colors.textTertiary}
            onEndEditing={(e) => commitNotes(e.nativeEvent.text)}
            style={{
              fontFamily: fontFamily.regular,
              fontSize: typography.callout.size,
              lineHeight: typography.callout.lineHeight,
              color: colors.text,
              minHeight: space[10],
            }}
          />
        </View>

        {task.parent_task_id === null && (
          <View
            style={{ gap: space[1] }}
            onLayout={(e) => {
              subtaskSectionY.current = e.nativeEvent.layout.y;
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text variant="overline" color="textSecondary">
                {`Subtasks${subtasks.length > 0 ? ` ${subtasks.filter((s) => s.completed_at).length}/${subtasks.length}` : ''}`}
              </Text>
              {subtasks.length > 0 && (
                <Text
                  variant="callout"
                  color="accent"
                  accessibilityRole="button"
                  onPress={() => router.push(`/task/${id}/subtasks`)}
                  testID="detail-manage-subtasks"
                >
                  Manage
                </Text>
              )}
            </View>
            {subtasks.map((s) => (
              <SubtaskRow
                key={s.id}
                id={s.id}
                title={s.title}
                done={s.completed_at !== null}
                priority={s.priority}
                onToggle={(sid, next) => actions.toggleComplete(s, next)}
                onPress={(sid) => router.push(`/task/${sid}`)}
                testID={`subtask-${s.id}`}
              />
            ))}
            <TextInput
              testID="detail-add-subtask"
              onLayout={keepSubtaskInputVisible}
              accessibilityLabel="Add subtask"
              placeholder="Add subtask"
              placeholderTextColor={colors.textTertiary}
              value={subtaskText}
              onChangeText={setSubtaskText}
              onSubmitEditing={addSubtask}
              blurOnSubmit={false}
              returnKeyType="done"
              style={{
                fontFamily: fontFamily.regular,
                fontSize: typography.body.size,
                color: colors.text,
                minHeight: layout.touchMin,
              }}
            />
          </View>
        )}

        <View style={{ gap: space[2] }}>
          <Text variant="overline" color="textSecondary">
            Comments
          </Text>
          {comments.map((c) => (
            <View key={c.id} style={{ gap: space[1] }} testID={`comment-${c.id}`}>
              <Text variant="body">{c.body}</Text>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <Text variant="caption" color="textTertiary">
                  {localDay(c.created_at)}
                </Text>
                <Text
                  variant="caption"
                  color="accent"
                  accessibilityRole="button"
                  onPress={() => repos.comments.remove(c.id)}
                  testID={`comment-delete-${c.id}`}
                >
                  Delete
                </Text>
              </View>
            </View>
          ))}
        </View>

        <Text variant="caption" color="textTertiary" testID="detail-footer">
          {`Created ${localDay(task.created_at)}${task.completed_at ? ` · Completed ${localDay(task.completed_at)}` : ''}`}
        </Text>
      </ScrollView>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
          padding: space[3],
          borderTopWidth: theme.hairline,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        }}
      >
        <TextInput
          testID="detail-comment"
          accessibilityLabel="Add a comment"
          placeholder="Add a comment"
          placeholderTextColor={colors.textTertiary}
          value={comment}
          onChangeText={setComment}
          multiline
          style={{
            flex: 1,
            fontFamily: fontFamily.regular,
            fontSize: typography.body.size,
            color: colors.text,
            minHeight: layout.touchMin,
          }}
        />
        <IconButton
          icon={Send}
          accessibilityLabel="Send comment"
          onPress={sendComment}
          disabled={comment.trim().length === 0}
          testID="detail-send-comment"
        />
      </View>

      <DateTimePickerSheet
        key={`due-${picker === 'due'}`}
        visible={picker === 'due'}
        value={dateTime}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => applyDateTime(repos, task, v)}
        onClose={() => setPicker(null)}
      />
      <DateTimePickerSheet
        key={`plan-${picker === 'planned'}`}
        visible={picker === 'planned'}
        title="Planned for"
        dateOnly
        value={{ date: task.planned_date, time: null, recurrence: null, reminderOffsets: [] }}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => update({ planned_date: v.date })}
        onClose={() => setPicker(null)}
      />
      <Sheet
        visible={picker === 'priority'}
        onClose={() => setPicker(null)}
        title="Priority"
        snapPoints={['30%']}
        testID="detail-priority-sheet"
      >
        <View style={{ padding: layout.screenPadding }}>
          <PriorityPicker
            value={task.priority}
            onChange={(p) => {
              update({ priority: p });
              setPicker(null);
            }}
            testID="detail-priority-picker"
          />
        </View>
      </Sheet>
      <ChoiceSheet
        visible={picker === 'duration'}
        title="Estimated duration"
        choices={DURATIONS}
        selectedId={task.duration_min ? String(task.duration_min) : null}
        noneLabel="No estimate"
        onSelect={(v) => update({ duration_min: v ? Number(v) : null })}
        onClose={() => setPicker(null)}
        testID="detail-duration-sheet"
      />
      <ChoiceSheet
        visible={picker === 'category'}
        title="Category"
        choices={categories.map((c) => ({
          id: c.id,
          label: c.name,
          dot: theme.swatch(c.color as SwatchKey),
        }))}
        selectedId={task.category_id}
        noneLabel="No category"
        onSelect={(v) => update({ category_id: v })}
        onClose={() => setPicker(null)}
        testID="detail-category-sheet"
      />
      <TagPicker
        visible={picker === 'tags'}
        selectedIds={tags.map((t) => t.id)}
        onChange={(ids) => repos.tags.setForTask(id, ids)}
        onClose={() => setPicker(null)}
      />
      <ProjectPicker
        visible={picker === 'project'}
        selectedId={task.project_id}
        onSelect={(pid) => repos.tasks.move(id, { project_id: pid })}
        onClose={() => setPicker(null)}
      />
    </View>
  );
}
