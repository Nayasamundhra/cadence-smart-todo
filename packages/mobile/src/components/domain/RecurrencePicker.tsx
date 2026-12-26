import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  buildRRule,
  weekdayInitials,
  type DateString,
  type Recurrence,
  type RecurrenceEnd,
} from '@cadence/shared';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { Check } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { MonthGrid } from './MonthGrid';
import {
  defaultCustom,
  matchPreset,
  PRESETS,
  presetRule,
  summarize,
  toggleWeekday,
  withFreq,
  type PresetId,
  type RecurrenceChoice,
} from './recurrenceChoice';

export interface RecurrencePickerProps {
  visible: boolean;
  value: RecurrenceChoice;
  /** The task's due date: plain rules and weekly defaults take their day from it. */
  dueDate: DateString | null;
  /** Today and the week start, for the "ends on" calendar. */
  today: DateString;
  weekStart: 0 | 1 | 6;
  onChange: (value: RecurrenceChoice) => void;
  onClose: () => void;
}

const UNITS = [
  { value: 'daily', label: 'Days' },
  { value: 'weekly', label: 'Weeks' },
  { value: 'monthly', label: 'Months' },
  { value: 'yearly', label: 'Years' },
] as const;

const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** Presets plus a custom builder; shows the plain-language summary (doc 02 2.6 RecurrencePicker). */
export function RecurrencePicker({
  visible,
  value,
  dueDate,
  today,
  weekStart,
  onChange,
  onClose,
}: RecurrencePickerProps) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const current = matchPreset(value);
  const [custom, setCustom] = useState<Recurrence | null>(
    current === 'custom' ? defaultCustom(dueDate, value) : null,
  );
  const [afterCompletion, setAfterCompletion] = useState(value?.mode === 'completion');
  const mode = afterCompletion ? 'completion' : 'schedule';

  const pick = (id: PresetId) => {
    const rrule = presetRule(id);
    onChange(rrule ? { rrule, mode } : null);
    onClose();
  };

  const draft = custom;
  const preview: RecurrenceChoice = draft ? { rrule: buildRRule(draft), mode } : null;
  const setEnd = (end: RecurrenceEnd) => draft && setCustom({ ...draft, end });
  const dayOptions = weekdayInitials(1); // Monday first; the rule uses ISO numbers

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Repeat"
      snapPoints={['85%']}
      scrollable
      testID="recurrence-picker"
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space[6] }}
      >
        {PRESETS.map((p) => {
          const selected = current === p.id;
          return (
            <Pressable
              key={p.id}
              testID={`repeat-preset-${p.id}`}
              accessibilityRole="radio"
              accessibilityLabel={p.label}
              accessibilityState={{ selected }}
              onPress={() => pick(p.id)}
              style={{
                minHeight: layout.rowMinHeight,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: layout.screenPadding,
              }}
            >
              <Text variant="body" style={{ flex: 1 }}>
                {p.label}
              </Text>
              {selected && (
                <Check
                  size={theme.controls.iconSize.row}
                  color={colors.accent}
                  strokeWidth={theme.controls.iconStroke}
                />
              )}
            </Pressable>
          );
        })}

        <View
          style={{ paddingHorizontal: layout.screenPadding, paddingTop: space[3], gap: space[3] }}
        >
          {draft === null ? (
            <Button
              label={current === 'custom' ? 'Edit custom repeat' : 'Custom repeat'}
              variant="secondary"
              testID="repeat-custom"
              onPress={() => setCustom(defaultCustom(dueDate, value))}
            />
          ) : (
            <View style={{ gap: space[3] }} testID="repeat-builder">
              <Text variant="title3">Custom repeat</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                <Text variant="body">Every</Text>
                <Button
                  label="−"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel="Decrease interval"
                  testID="repeat-interval-down"
                  onPress={() => setCustom({ ...draft, interval: Math.max(1, draft.interval - 1) })}
                />
                <Text
                  variant="bodyStrong"
                  testID="repeat-interval"
                  style={{ minWidth: space[8], textAlign: 'center' }}
                >
                  {draft.interval}
                </Text>
                <Button
                  label="+"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel="Increase interval"
                  testID="repeat-interval-up"
                  onPress={() =>
                    setCustom({ ...draft, interval: Math.min(999, draft.interval + 1) })
                  }
                />
              </View>
              <SegmentedControl
                accessibilityLabel="Repeat unit"
                options={UNITS}
                value={draft.freq}
                onChange={(freq) => setCustom(withFreq(draft, freq, dueDate))}
                testID="repeat-unit"
              />
              {draft.freq === 'weekly' && (
                <View style={{ flexDirection: 'row', gap: space[1] }}>
                  {dayOptions.map((initial, i) => {
                    const selected = draft.weekdays?.includes(i + 1) ?? false;
                    return (
                      <Chip
                        key={i}
                        label={initial}
                        selected={selected}
                        testID={`repeat-day-${i + 1}`}
                        onPress={() => setCustom(toggleWeekday(draft, i + 1))}
                      />
                    );
                  })}
                </View>
              )}
              {draft.freq === 'monthly' && (
                <View style={{ gap: space[2] }}>
                  <Chip
                    label="Same day each month"
                    selected={draft.monthly === undefined}
                    testID="repeat-month-same"
                    onPress={() => setCustom({ ...draft, monthly: undefined })}
                  />
                  <Chip
                    label="Last day of the month"
                    selected={draft.monthly?.kind === 'last_day'}
                    testID="repeat-month-last"
                    onPress={() => setCustom({ ...draft, monthly: { kind: 'last_day' } })}
                  />
                  {dueDate && (
                    <Chip
                      label={`On the ${nthLabel(dueDate)} ${WEEKDAY_NAMES[isoDay(dueDate) - 1]}`}
                      selected={draft.monthly?.kind === 'nth_weekday'}
                      testID="repeat-month-nth"
                      onPress={() => setCustom({ ...draft, monthly: nthWeekday(dueDate) })}
                    />
                  )}
                </View>
              )}
              <SegmentedControl
                accessibilityLabel="Repeat ends"
                options={
                  [
                    { value: 'never', label: 'Never' },
                    { value: 'count', label: 'After' },
                    { value: 'until', label: 'On date' },
                  ] as const
                }
                value={draft.end.kind}
                onChange={(kind) =>
                  setEnd(
                    kind === 'never'
                      ? { kind }
                      : kind === 'count'
                        ? { kind, count: 10 }
                        : { kind, date: dueDate ?? today },
                  )
                }
                testID="repeat-end"
              />
              {draft.end.kind === 'count' && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
                  <Button
                    label="−"
                    variant="secondary"
                    size="sm"
                    accessibilityLabel="Fewer times"
                    onPress={() =>
                      setEnd({
                        kind: 'count',
                        count: Math.max(1, (draft.end as { count: number }).count - 1),
                      })
                    }
                  />
                  <Text
                    variant="bodyStrong"
                    testID="repeat-count"
                  >{`${draft.end.count} times`}</Text>
                  <Button
                    label="+"
                    variant="secondary"
                    size="sm"
                    accessibilityLabel="More times"
                    onPress={() =>
                      setEnd({
                        kind: 'count',
                        count: Math.min(1000, (draft.end as { count: number }).count + 1),
                      })
                    }
                  />
                </View>
              )}
              {draft.end.kind === 'until' && (
                <MonthGrid
                  value={draft.end.date}
                  today={today}
                  weekStart={weekStart}
                  onSelect={(date) => setEnd({ kind: 'until', date })}
                  testID="repeat-until"
                />
              )}
            </View>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <View style={{ flex: 1 }}>
              <Text variant="body">Repeat after completion</Text>
              <Text variant="caption" color="textSecondary">
                Count from the day you finish it, not the due date.
              </Text>
            </View>
            <Switch
              value={afterCompletion}
              onValueChange={setAfterCompletion}
              accessibilityLabel="Repeat after completion"
              testID="repeat-mode"
            />
          </View>

          {draft !== null && (
            <>
              <Text variant="callout" color="textSecondary" testID="repeat-summary">
                {summarize(preview)}
              </Text>
              <Button
                label="Save repeat"
                testID="repeat-save"
                onPress={() => {
                  onChange(preview);
                  onClose();
                }}
              />
            </>
          )}
        </View>
      </ScrollView>
    </Sheet>
  );
}

function isoDay(day: DateString): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** 1-4 for the first four weeks, -1 when the weekday is in the last seven days of its month. */
function nthWeekday(day: DateString): {
  kind: 'nth_weekday';
  nth: 1 | 2 | 3 | 4 | -1;
  weekday: number;
} {
  const dom = Number(day.slice(8, 10));
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const nth = dom + 7 > last ? -1 : (Math.ceil(dom / 7) as 1 | 2 | 3 | 4);
  return { kind: 'nth_weekday', nth, weekday: isoDay(day) };
}

function nthLabel(day: DateString): string {
  const n = nthWeekday(day).nth;
  return n === -1 ? 'last' : ['1st', '2nd', '3rd', '4th'][n - 1]!;
}
