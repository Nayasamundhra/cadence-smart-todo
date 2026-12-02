import { useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { TaskRow } from '@cadence/shared';
import { type Choice, ChoiceSheet } from '@/components/domain/ChoiceSheet';
import { DateTimePickerSheet } from '@/components/domain/DateTimePickerSheet';
import { PriorityPicker } from '@/components/domain/PriorityPicker';
import { ProjectPicker } from '@/components/domain/ProjectPicker';
import { summarize } from '@/components/domain/recurrenceChoice';
import { TagPicker } from '@/components/domain/TagPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useData, useLocalNow } from '@/data/DataProvider';
import {
  useCategories,
  usePreferences,
  useProjects,
  useSections,
  useTags,
} from '@/data/queries/hooks';
import { ChevronRight } from '@/design/icons/lucide';
import { fontFamily, typography, type SwatchKey } from '@/design/tokens';
import { useTheme } from '@/design/ThemeProvider';
import { formatDayShort, formatTime12 } from '@cadence/shared';
import { haptics } from '@/services/haptics';
import { syncRelativeReminders } from '../taskEdits';
import {
  EMPTY_DATE_TIME,
  isDirty,
  toCreateInput,
  toUpdatePatch,
  validateForm,
  type TaskForm,
} from '../taskForm';

export interface TaskFormScreenProps {
  /** Set when editing; omitted for a new task. */
  task?: TaskRow;
  /** The form to start from (the original task, or a quick-add draft, or empty). */
  initial: TaskForm;
}

const DURATIONS: Choice[] = [15, 30, 45, 60, 90, 120, 180, 240].map((m) => ({
  id: String(m),
  label: m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`,
}));

type Picker = 'due' | 'planned' | 'project' | 'section' | 'category' | 'duration' | 'tags' | null;

/** The full form for a new task (`/task/new`, doc 03 screen 14) and for editing one (screen 16). */
export function TaskFormScreen({ task, initial }: TaskFormScreenProps) {
  const theme = useTheme();
  const { colors, space, radius, layout } = theme;
  const router = useRouter();
  const { repos } = useData();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const projects = useProjects();
  const categories = useCategories();
  const tags = useTags();

  const [form, setForm] = useState<TaskForm>(initial);
  const [picker, setPicker] = useState<Picker>(null);
  const [discard, setDiscard] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const sections = useSections(form.projectId);
  const isSubtask = task?.parent_task_id != null;

  const errors = useMemo(() => validateForm(form), [form]);
  const dirty = isDirty(initial, form);
  const canSave = dirty && Object.keys(errors).length === 0;
  const set = <K extends keyof TaskForm>(key: K, value: TaskForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const project = projects.find((p) => p.id === form.projectId);
  const category = categories.find((c) => c.id === form.categoryId);
  const section = sections.find((s) => s.id === form.sectionId);
  const selectedTags = tags.filter((t) => form.tagIds.includes(t.id));

  const cancel = () => (dirty ? setDiscard(true) : router.back());

  const save = () => {
    if (!canSave) {
      setShowErrors(true);
      return;
    }
    if (task) {
      const patch = toUpdatePatch(initial, form, { isSubtask });
      if (patch) repos.tasks.update(task.id, patch);
      if (JSON.stringify([...initial.tagIds].sort()) !== JSON.stringify([...form.tagIds].sort())) {
        repos.tags.setForTask(task.id, form.tagIds);
      }
      syncRelativeReminders(
        repos,
        task.id,
        form.dateTime.date && form.dateTime.time ? form.dateTime.reminderOffsets : [],
      );
    } else {
      repos.tasks.create(toCreateInput({ ...form, title: form.title.trim() }));
    }
    haptics.success();
    router.back();
  };

  const dueText = form.dateTime.date
    ? `${formatDayShort(form.dateTime.date, now)}${form.dateTime.time ? ` ${formatTime12(form.dateTime.time)}` : ''}`
    : 'No date';

  const valueRow = (
    label: string,
    value: string,
    onPress: () => void,
    testID: string,
    dot?: string,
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
      <Text variant="body" style={{ width: space[16] + space[8] }}>
        {label}
      </Text>
      {dot ? (
        <View
          style={{
            width: space[3],
            height: space[3],
            borderRadius: radius.full,
            backgroundColor: dot,
          }}
        />
      ) : null}
      <Text variant="body" color="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
        {value}
      </Text>
      <ChevronRight
        size={theme.controls.iconSize.row}
        color={colors.textTertiary}
        strokeWidth={theme.controls.iconStroke}
      />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-task-form">
      <ScreenHeader
        title={task ? 'Edit task' : 'New task'}
        right={
          <>
            <Button
              label="Cancel"
              variant="ghost"
              size="sm"
              onPress={cancel}
              testID="form-cancel"
            />
            <Button label="Save" size="sm" disabled={!canSave} onPress={save} testID="form-save" />
          </>
        }
      />
      <ScrollView
        // iOS: scroll the focused field above the keyboard (Android resizes the window instead).
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.screenPadding, gap: space[3] }}
      >
        <Card>
          <Input
            label="Title"
            value={form.title}
            onChangeText={(v) => set('title', v)}
            placeholder="What needs doing?"
            maxLength={500}
            error={showErrors ? errors.title : undefined}
            testID="form-title"
          />
          <View style={{ height: space[3] }} />
          <Text variant="caption" color="textSecondary">
            Notes
          </Text>
          <TextInput
            testID="form-notes"
            accessibilityLabel="Notes"
            multiline
            value={form.notes}
            onChangeText={(v) => set('notes', v)}
            placeholder="Add notes"
            placeholderTextColor={colors.textTertiary}
            style={{
              minHeight: space[16],
              fontFamily: fontFamily.regular,
              fontSize: typography.callout.size,
              lineHeight: typography.callout.lineHeight,
              color: colors.text,
              paddingTop: space[2],
              textAlignVertical: 'top',
            }}
          />
        </Card>

        <Card>
          <Text variant="overline" color="textSecondary">
            When
          </Text>
          {valueRow('Due', dueText, () => setPicker('due'), 'form-due')}
          {valueRow(
            'Planned',
            form.plannedDate ? formatDayShort(form.plannedDate, now) : 'Not planned',
            () => setPicker('planned'),
            'form-planned',
          )}
          {valueRow(
            'Duration',
            form.durationMin
              ? (DURATIONS.find((d) => d.id === String(form.durationMin))?.label ??
                  `${form.durationMin} minutes`)
              : 'None',
            () => setPicker('duration'),
            'form-duration',
          )}
          {valueRow(
            'Repeat',
            summarize(form.dateTime.recurrence),
            () => setPicker('due'),
            'form-repeat',
          )}
          {valueRow(
            'Reminders',
            form.dateTime.reminderOffsets.length === 0
              ? 'None'
              : `${form.dateTime.reminderOffsets.length}`,
            () => setPicker('due'),
            'form-reminders',
          )}
          {showErrors && errors.dateTime ? (
            <Text variant="caption" color="danger" accessibilityRole="alert">
              {errors.dateTime}
            </Text>
          ) : null}
        </Card>

        {!isSubtask && (
          <Card>
            <Text variant="overline" color="textSecondary">
              Where
            </Text>
            {valueRow(
              'Project',
              project?.name ?? 'Inbox',
              () => setPicker('project'),
              'form-project',
              project ? theme.swatch(project.color as SwatchKey) : undefined,
            )}
            {form.projectId
              ? valueRow(
                  'Section',
                  section?.name ?? 'No section',
                  () => setPicker('section'),
                  'form-section',
                )
              : null}
          </Card>
        )}

        <Card>
          <Text variant="overline" color="textSecondary">
            Labels
          </Text>
          <View style={{ paddingVertical: space[2] }}>
            <PriorityPicker
              value={form.priority}
              onChange={(p) => set('priority', p)}
              testID="form-priority"
            />
          </View>
          {valueRow(
            'Category',
            category?.name ?? 'None',
            () => setPicker('category'),
            'form-category',
            category ? theme.swatch(category.color as SwatchKey) : undefined,
          )}
          {valueRow(
            'Tags',
            selectedTags.length === 0 ? 'None' : selectedTags.map((t) => `@${t.name}`).join(' '),
            () => setPicker('tags'),
            'form-tags',
          )}
        </Card>
      </ScrollView>

      <DateTimePickerSheet
        key={`due-${picker === 'due'}`}
        visible={picker === 'due'}
        value={form.dateTime}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => set('dateTime', v)}
        onClose={() => setPicker(null)}
      />
      <DateTimePickerSheet
        key={`plan-${picker === 'planned'}`}
        visible={picker === 'planned'}
        title="Planned for"
        dateOnly
        value={{ ...EMPTY_DATE_TIME, date: form.plannedDate }}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => set('plannedDate', v.date)}
        onClose={() => setPicker(null)}
      />
      <ProjectPicker
        visible={picker === 'project'}
        selectedId={form.projectId}
        onSelect={(id) =>
          setForm((f) => ({
            ...f,
            projectId: id,
            sectionId: id === f.projectId ? f.sectionId : null,
          }))
        }
        onClose={() => setPicker(null)}
      />
      <ChoiceSheet
        visible={picker === 'section'}
        title="Section"
        choices={sections.map((s) => ({ id: s.id, label: s.name }))}
        selectedId={form.sectionId}
        noneLabel="No section"
        onSelect={(id) => set('sectionId', id)}
        onClose={() => setPicker(null)}
        testID="section-sheet"
      />
      <ChoiceSheet
        visible={picker === 'category'}
        title="Category"
        choices={categories.map((c) => ({
          id: c.id,
          label: c.name,
          dot: theme.swatch(c.color as SwatchKey),
        }))}
        selectedId={form.categoryId}
        noneLabel="No category"
        onSelect={(id) => set('categoryId', id)}
        onClose={() => setPicker(null)}
        testID="category-sheet"
      />
      <ChoiceSheet
        visible={picker === 'duration'}
        title="Estimated duration"
        choices={DURATIONS}
        selectedId={form.durationMin ? String(form.durationMin) : null}
        noneLabel="No estimate"
        onSelect={(id) => set('durationMin', id ? Number(id) : null)}
        onClose={() => setPicker(null)}
        testID="duration-sheet"
      />
      <TagPicker
        visible={picker === 'tags'}
        selectedIds={form.tagIds}
        onChange={(ids) => set('tagIds', ids)}
        onClose={() => setPicker(null)}
      />
      <Dialog
        visible={discard}
        title="Discard changes?"
        message="Your changes to this task have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          setDiscard(false);
          router.back();
        }}
        onCancel={() => setDiscard(false)}
      />
    </View>
  );
}
