import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDays, startOfWeek, weekdayInitials, type DateString } from '@cadence/shared';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ChevronLeft, ChevronRight } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface WeekStripProps {
  today: DateString;
  weekStart: 0 | 1 | 6;
  /** Days that have something, shown with a dot. */
  markedDays: ReadonlySet<DateString>;
  onSelectDay: (day: DateString) => void;
  testID?: string;
}

/** Seven days with prev/next week controls (screen 12). A dot marks a day that has tasks. */
export function WeekStrip({ today, weekStart, markedDays, onSelectDay, testID }: WeekStripProps) {
  const { colors, space, radius, layout } = useTheme();
  const [offset, setOffset] = useState(0); // weeks from the current one
  const first = addDays(startOfWeek(today, weekStart), offset * 7);
  const initials = weekdayInitials(weekStart);

  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[2] }}
    >
      <IconButton
        icon={ChevronLeft}
        accessibilityLabel="Previous week"
        onPress={() => setOffset((o) => o - 1)}
        testID="week-prev"
      />
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {initials.map((initial, i) => {
          const day = addDays(first, i);
          const isToday = day === today;
          const marked = markedDays.has(day);
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityLabel={`${Number(day.slice(8, 10))} ${day.slice(0, 7)}${isToday ? ', today' : ''}${marked ? ', has tasks' : ''}`}
              testID={`week-day-${day}`}
              onPress={() => onSelectDay(day)}
              style={{
                flex: 1,
                minHeight: layout.touchMin,
                alignItems: 'center',
                justifyContent: 'center',
                gap: space[1],
              }}
            >
              <Text variant="caption" color="textTertiary">
                {initial}
              </Text>
              <View
                style={{
                  width: space[8],
                  height: space[8],
                  borderRadius: radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isToday ? colors.accent : 'transparent',
                }}
              >
                <Text
                  variant="callout"
                  color={isToday ? 'onAccent' : 'text'}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {Number(day.slice(8, 10))}
                </Text>
              </View>
              <View
                style={{
                  width: space[1],
                  height: space[1],
                  borderRadius: radius.full,
                  backgroundColor: marked ? colors.accent : 'transparent',
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <IconButton
        icon={ChevronRight}
        accessibilityLabel="Next week"
        onPress={() => setOffset((o) => o + 1)}
        testID="week-next"
      />
    </View>
  );
}
