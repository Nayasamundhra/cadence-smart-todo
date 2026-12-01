import { useState } from 'react';
import { AccessibilityInfo, TextInput, View, type TextInputProps } from 'react-native';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { DateTimePickerSheet, type DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import { PriorityPicker } from '@/components/domain/PriorityPicker';
import { ProjectPicker } from '@/components/domain/ProjectPicker';
import { TagPicker } from '@/components/domain/TagPicker';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { useInSheet } from '@/components/ui/sheetContext';
import { Text } from '@/components/ui/Text';
import { useData, useLocalNow } from '@/data/DataProvider';
import { useProjects, usePreferences } from '@/data/queries/hooks';
import {
  AlarmClock,
  CalendarDays,
  Flag,
  Inbox,
  Maximize2,
  Repeat,
  Sun,
  Tag,
  type LucideIcon,
} from '@/design/icons/lucide';
import { fontFamily, typography } from '@/design/tokens';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';
import { haptics } from '@/services/haptics';
import {
  buildDraft,
  canSubmit,
  dismissKeys,
  draftChips,
  EMPTY_MANUAL,
  segmentText,
  toCreateInput,
  type ChipKind,
  type QuickAddContext,
  type QuickAddManual,
} from './quickAddState';
import type { FormDraft } from './draftStore';

export interface QuickAddSheetProps {
  visible: boolean;
  context: QuickAddContext;
  onClose: () => void;
  /** Open the full form with the current draft. */
  onExpand: (draft: FormDraft) => void;
}

/** A text input that uses the bottom-sheet-aware field inside a sheet (keyboard handling), a plain one elsewhere. */
function Field(props: TextInputProps) {
  const Component = (useInSheet() ? BottomSheetTextInput : TextInput) as typeof TextInput;
  return <Component {...props} />;
}

const EMPTY_DATE: DateTimeValue = { date: null, time: null, recurrence: null, reminderOffsets: [] };
const CHIP_ICON: Record<ChipKind, LucideIcon> = {
  date: CalendarDays,
  repeat: Repeat,
  priority: Flag,
  tags: Tag,
  reminder: AlarmClock,
  planned: Sun,
};

/**
 * The capture sheet (doc 03 screen 14, T-13): type, and dates, priority, `#project`, `@tags` and repeats are
 * recognised as you go and shown as chips you can clear. Adding keeps the sheet open and empty for the next
 * task; the destination stays.
 */
export function QuickAddSheet({ visible, context, onClose, onExpand }: QuickAddSheetProps) {
  const theme = useTheme();
  const { colors, space, radius, layout } = theme;
  const { repos } = useData();
  const now = useLocalNow();
  const projects = useProjects();
  const { week_start: weekStart } = usePreferences();

  const [text, setText] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [manual, setManual] = useState<QuickAddManual>(EMPTY_MANUAL);
  const [notesOpen, setNotesOpen] = useState(false);
  const [picker, setPicker] = useState<'project' | 'date' | 'priority' | 'tags' | null>(null);

  const input = { text, dismissed, manual, context, now, weekStart, projects };
  const draft = buildDraft(input);
  const chips = draftChips(input, draft);
  const project = projects.find((p) => p.id === draft.projectId);
  const segments = segmentText(text, draft.parsed.tokens);

  const reset = () => {
    setText('');
    setInputKey((k) => k + 1); // remount the uncontrolled input to clear it
    setDismissed([]);
    setNotesOpen(false);
    // The destination persists for the next task (doc 03 screen 14).
    setManual({ ...EMPTY_MANUAL, projectId: draft.projectId });
  };

  const resolveTagIds = () => draft.tagNames.map((name) => repos.tags.create({ name }).value.id);

  const submit = () => {
    if (!canSubmit(draft)) return;
    repos.tasks.create(toCreateInput(draft, resolveTagIds()));
    haptics.success();
    AccessibilityInfo.announceForAccessibility(`Added ${draft.title}`);
    reset();
  };

  const expand = () => {
    onExpand({
      title: draft.title,
      notes: draft.notes,
      priority: draft.priority,
      projectId: draft.projectId,
      sectionId: draft.sectionId,
      dateTime: draft.dateTime,
      tagIds: [...new Set([...resolveTagIds(), ...draft.tagIds])],
      plannedDate: draft.plannedDate,
      goalId: draft.goalId,
    });
    reset();
    onClose();
  };

  const clearChip = (index: number) => {
    const chip = chips[index]!;
    if (chip.source === 'parsed' && chip.tokens.length > 0) {
      setDismissed((d) => [...d, ...dismissKeys(chip.tokens)]);
      return;
    }
    switch (chip.kind) {
      case 'date':
      case 'repeat':
        setManual((m) => ({
          ...m,
          dateTime: chip.kind === 'date' ? EMPTY_DATE : { ...draft.dateTime, recurrence: null },
        }));
        break;
      case 'priority':
        setManual((m) => ({ ...m, priority: 0 }));
        break;
      case 'tags':
        setManual((m) => ({ ...m, tagIds: [] }));
        break;
      case 'reminder':
        setManual((m) => ({ ...m, dateTime: { ...draft.dateTime, reminderOffsets: [] } }));
        break;
      case 'planned':
        setManual((m) => ({ ...m, plannedDate: null }));
        break;
    }
  };

  const unset = (kind: 'date' | 'priority') => !chips.some((c) => c.kind === kind);
  const iconButton = (icon: LucideIcon, label: string, onPress: () => void, testID: string) => (
    <IconButton icon={icon} accessibilityLabel={label} onPress={onPress} testID={testID} />
  );

  const body = typography.bodyStrong;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={undefined}
      snapPoints={['75%']}
      testID="quick-add"
    >
      <View style={{ paddingHorizontal: layout.screenPadding, gap: space[3] }}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Chip
            label={project?.name ?? 'Inbox'}
            icon={project ? undefined : Inbox}
            dotColor={project ? theme.swatch(project.color as SwatchKey) : undefined}
            onPress={() => setPicker('project')}
            testID="qa-destination"
          />
          <IconButton
            icon={Maximize2}
            accessibilityLabel="Open the full form"
            onPress={expand}
            testID="qa-expand"
          />
        </View>

        {/* iOS does not list the multiline title input in its accessibility tree, so UI tests find this wrapper. */}
        <View testID="qa-title-box">
          <Field
            key={inputKey}
            testID="qa-title"
            accessibilityLabel="Task title"
            placeholder="What needs doing?"
            placeholderTextColor={colors.textTertiary}
            autoFocus
            multiline
            maxLength={500}
            onChangeText={setText}
            onSubmitEditing={submit}
            returnKeyType="done"
            blurOnSubmit={false}
            style={{
              fontFamily: fontFamily[body.family],
              fontSize: body.size,
              lineHeight: body.lineHeight,
              color: colors.text,
              maxHeight: body.lineHeight * 3 + space[2],
              padding: 0,
            }}
          >
            {segments.map((s, i) => (
              <Text
                key={i}
                variant="bodyStrong"
                color={s.token ? 'accent' : 'text'}
                style={s.token ? { backgroundColor: colors.accentSoft } : undefined}
              >
                {s.text}
              </Text>
            ))}
          </Field>
        </View>

        {notesOpen ? (
          <Field
            testID="qa-notes"
            accessibilityLabel="Notes"
            placeholder="Add notes"
            placeholderTextColor={colors.textTertiary}
            multiline
            value={manual.notes}
            onChangeText={(notes: string) => setManual((m) => ({ ...m, notes }))}
            style={{
              fontFamily: fontFamily.regular,
              fontSize: typography.callout.size,
              lineHeight: typography.callout.lineHeight,
              color: colors.text,
              padding: 0,
            }}
          />
        ) : (
          <Text
            variant="callout"
            color="textTertiary"
            onPress={() => setNotesOpen(true)}
            accessibilityRole="button"
            testID="qa-add-notes"
          >
            Add notes
          </Text>
        )}

        {chips.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }} testID="qa-chips">
            {chips.map((chip, i) => (
              <Chip
                key={`${chip.kind}-${i}`}
                label={chip.label}
                icon={CHIP_ICON[chip.kind]}
                onPress={() =>
                  setPicker(
                    chip.kind === 'priority' ? 'priority' : chip.kind === 'tags' ? 'tags' : 'date',
                  )
                }
                onRemove={() => clearChip(i)}
                testID={`qa-chip-${chip.kind}`}
              />
            ))}
          </View>
        )}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            borderTopWidth: theme.hairline,
            borderTopColor: colors.border,
            paddingTop: space[2],
          }}
        >
          <View style={{ flexDirection: 'row', flex: 1 }}>
            {iconButton(Tag, 'Tags', () => setPicker('tags'), 'qa-tags')}
            {iconButton(Repeat, 'Repeat and reminders', () => setPicker('date'), 'qa-repeat')}
            {unset('date') &&
              iconButton(CalendarDays, 'Due date', () => setPicker('date'), 'qa-date')}
            {unset('priority') &&
              iconButton(Flag, 'Priority', () => setPicker('priority'), 'qa-priority')}
          </View>
          <View style={{ marginLeft: space[2] }}>
            <Button
              label="Add task"
              size="md"
              disabled={!canSubmit(draft)}
              onPress={submit}
              testID="qa-submit"
            />
          </View>
        </View>
      </View>

      <ProjectPicker
        visible={picker === 'project'}
        selectedId={draft.projectId}
        onSelect={(projectId) => setManual((m) => ({ ...m, projectId }))}
        onClose={() => setPicker(null)}
      />
      <DateTimePickerSheet
        key={`${draft.dateTime.date}-${draft.dateTime.time}-${picker === 'date'}`}
        visible={picker === 'date'}
        value={draft.dateTime}
        today={now.date}
        weekStart={weekStart}
        onApply={(dateTime) => setManual((m) => ({ ...m, dateTime }))}
        onClose={() => setPicker(null)}
      />
      <TagPicker
        visible={picker === 'tags'}
        selectedIds={draft.tagIds}
        onChange={(tagIds) => setManual((m) => ({ ...m, tagIds }))}
        onClose={() => setPicker(null)}
      />
      <Sheet
        visible={picker === 'priority'}
        onClose={() => setPicker(null)}
        title="Priority"
        snapPoints={['30%']}
        testID="qa-priority-sheet"
      >
        <View style={{ padding: layout.screenPadding }}>
          <PriorityPicker
            value={draft.priority}
            onChange={(priority) => {
              setManual((m) => ({ ...m, priority }));
              setPicker(null);
            }}
            testID="qa-priority-picker"
          />
        </View>
      </Sheet>
      <View style={{ height: radius.sm }} />
    </Sheet>
  );
}
