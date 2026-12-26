import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { shortcutDate, type DateShortcut, type DateString } from '@cadence/shared';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { ChevronRight, Repeat } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { MonthGrid } from './MonthGrid';
import { RecurrencePicker } from './RecurrencePicker';
import { summarize, type RecurrenceChoice } from './recurrenceChoice';
import { TimeField } from './TimeField';

/** What the sheet edits: the deadline day and time, how it repeats and its relative reminders. */
export interface DateTimeValue {
  date: DateString | null;
  time: string | null;
  recurrence: RecurrenceChoice;
  /** Minutes before the due time (0 = at the time). Only meaningful with a time. */
  reminderOffsets: number[];
}

export interface DateTimePickerSheetProps {
  visible: boolean;
  value: DateTimeValue;
  today: DateString;
  weekStart: 0 | 1 | 6;
  /** Hide the repeat and reminder rows (for example when picking only a planned date). */
  dateOnly?: boolean;
  /** The sheet title; "Due date" by default. */
  title?: string;
  onApply: (value: DateTimeValue) => void;
  onClose: () => void;
}

const SHORTCUTS: { id: DateShortcut; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'this_weekend', label: 'This weekend' },
  { id: 'next_week', label: 'Next week' },
];

export const REMINDER_PRESETS: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'At time' },
  { minutes: 5, label: '5 min before' },
  { minutes: 15, label: '15 min before' },
  { minutes: 30, label: '30 min before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 1440, label: '1 day before' },
];

/** Shortcuts, month grid, time, repeat and reminders in one sheet (doc 02 2.6 DateTimePickerSheet). */
export function DateTimePickerSheet({
  visible,
  value,
  today,
  weekStart,
  dateOnly = false,
  title = 'Due date',
  onApply,
  onClose,
}: DateTimePickerSheetProps) {
  const { colors, space, layout, controls } = useTheme();
  const [draft, setDraft] = useState<DateTimeValue>(value);
  const [repeatOpen, setRepeatOpen] = useState(false);

  const setDate = (date: DateString | null) =>
    setDraft((d) =>
      date === null
        ? { date: null, time: null, recurrence: null, reminderOffsets: [] }
        : { ...d, date },
    );
  const setTime = (time: string | null) =>
    setDraft((d) => ({ ...d, time, reminderOffsets: time === null ? [] : d.reminderOffsets }));
  const toggleReminder = (minutes: number) =>
    setDraft((d) => ({
      ...d,
      reminderOffsets: d.reminderOffsets.includes(minutes)
        ? d.reminderOffsets.filter((m) => m !== minutes)
        : [...d.reminderOffsets, minutes].sort((a, b) => a - b),
    }));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      snapPoints={['90%']}
      scrollable
      testID="datetime-picker"
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.screenPadding, gap: space[4] }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {SHORTCUTS.map((s) => {
            const date = shortcutDate(s.id, today, weekStart);
            return (
              <Chip
                key={s.id}
                label={s.label}
                selected={draft.date === date}
                testID={`dt-shortcut-${s.id}`}
                onPress={() => setDate(date)}
              />
            );
          })}
          <Chip
            label="No date"
            selected={draft.date === null}
            testID="dt-shortcut-none"
            onPress={() => setDate(null)}
          />
        </View>

        <MonthGrid
          key={draft.date ?? 'none'}
          value={draft.date}
          today={today}
          weekStart={weekStart}
          onSelect={setDate}
          testID="dt-grid"
        />

        <View style={{ gap: space[2] }}>
          <Text variant="callout" color="textSecondary">
            Time
          </Text>
          {draft.date === null ? (
            <Text variant="caption" color="textTertiary">
              Choose a day to add a time.
            </Text>
          ) : (
            <TimeField value={draft.time} onChange={setTime} label="Due time" testID="dt-time" />
          )}
        </View>

        {!dateOnly && (
          <>
            <Pressable
              testID="dt-repeat-row"
              accessibilityRole="button"
              accessibilityLabel={`Repeat: ${summarize(draft.recurrence)}`}
              accessibilityState={{ disabled: draft.date === null }}
              disabled={draft.date === null}
              onPress={() => setRepeatOpen(true)}
              style={{
                minHeight: layout.touchMin,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[3],
                opacity: draft.date === null ? controls.disabledOpacity : 1,
              }}
            >
              <Repeat
                size={controls.iconSize.row}
                color={colors.textSecondary}
                strokeWidth={controls.iconStroke}
              />
              <Text variant="body" style={{ flex: 1 }}>
                {draft.date === null ? 'Repeat (choose a day first)' : summarize(draft.recurrence)}
              </Text>
              <ChevronRight
                size={controls.iconSize.row}
                color={colors.textTertiary}
                strokeWidth={controls.iconStroke}
              />
            </Pressable>

            <View style={{ gap: space[2] }}>
              <Text variant="callout" color="textSecondary">
                Reminders
              </Text>
              {draft.time === null ? (
                <Text variant="caption" color="textTertiary" testID="dt-reminder-hint">
                  Add a time to set reminders.
                </Text>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                  {REMINDER_PRESETS.map((r) => (
                    <Chip
                      key={r.minutes}
                      label={r.label}
                      selected={draft.reminderOffsets.includes(r.minutes)}
                      testID={`dt-reminder-${r.minutes}`}
                      onPress={() => toggleReminder(r.minutes)}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        )}

        <Button
          label="Done"
          testID="dt-done"
          onPress={() => {
            onApply(draft);
            onClose();
          }}
        />
      </ScrollView>

      <RecurrencePicker
        visible={repeatOpen}
        value={draft.recurrence}
        dueDate={draft.date}
        today={today}
        weekStart={weekStart}
        onChange={(recurrence) => setDraft((d) => ({ ...d, recurrence }))}
        onClose={() => setRepeatOpen(false)}
      />
    </Sheet>
  );
}
