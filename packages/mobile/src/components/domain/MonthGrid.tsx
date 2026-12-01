import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  monthGrid,
  monthTitle,
  shiftMonth,
  weekdayInitials,
  type DateString,
} from '@cadence/shared';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ChevronDown, ChevronUp } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface MonthGridProps {
  /** The selected day, or null. */
  value: DateString | null;
  today: DateString;
  weekStart: 0 | 1 | 6;
  onSelect: (day: DateString) => void;
  testID?: string;
}

/** A month grid with previous/next controls (doc 02 2.6 DateTimePickerSheet). Starts on the selected month. */
export function MonthGrid({ value, today, weekStart, onSelect, testID }: MonthGridProps) {
  const { colors, space, radius, layout, controls } = useTheme();
  const start = value ?? today;
  const [month, setMonth] = useState({
    year: Number(start.slice(0, 4)),
    month1: Number(start.slice(5, 7)),
  });
  const weeks = monthGrid(month.year, month.month1, weekStart);

  return (
    <View testID={testID} style={{ gap: space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="title3" accessibilityRole="header">
          {monthTitle(month.year, month.month1)}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <IconButton
            icon={ChevronUp}
            accessibilityLabel="Previous month"
            onPress={() => setMonth((m) => shiftMonth(m.year, m.month1, -1))}
            testID={testID ? `${testID}-prev` : undefined}
          />
          <IconButton
            icon={ChevronDown}
            accessibilityLabel="Next month"
            onPress={() => setMonth((m) => shiftMonth(m.year, m.month1, 1))}
            testID={testID ? `${testID}-next` : undefined}
          />
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {weekdayInitials(weekStart).map((initial, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center' }}>
            <Text variant="caption" color="textTertiary" importantForAccessibility="no">
              {initial}
            </Text>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]!.date} style={{ flexDirection: 'row' }}>
          {week.map((day) => {
            const selected = day.date === value;
            const isToday = day.date === today;
            return (
              <Pressable
                key={day.date}
                accessibilityRole="button"
                accessibilityLabel={`${Number(day.date.slice(8, 10))} ${monthTitle(Number(day.date.slice(0, 4)), Number(day.date.slice(5, 7)))}${isToday ? ', today' : ''}`}
                accessibilityState={{ selected }}
                testID={testID ? `${testID}-${day.date}` : undefined}
                onPress={() => onSelect(day.date)}
                style={{
                  flex: 1,
                  minHeight: layout.touchMin,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    width: controls.checkbox.default + space[4],
                    height: controls.checkbox.default + space[4],
                    borderRadius: radius.full,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: selected ? colors.accent : 'transparent',
                    borderWidth: isToday && !selected ? 1 : 0,
                    borderColor: colors.accent,
                  }}
                >
                  <Text
                    variant="callout"
                    color={selected ? 'onAccent' : day.inMonth ? 'text' : 'textTertiary'}
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {Number(day.date.slice(8, 10))}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
