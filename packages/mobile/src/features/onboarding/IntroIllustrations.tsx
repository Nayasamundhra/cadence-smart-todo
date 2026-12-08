import { View } from 'react-native';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Chip } from '@/components/ui/Chip';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';

/** The three intro pictures are built from the app's own components, not images (doc 03 screen 6). */

export function CaptureIllustration() {
  const { space } = useTheme();
  return (
    <Card elevated style={{ gap: space[3] }}>
      {[
        { title: 'Call the dentist', done: true },
        { title: 'Send the report tomorrow 9am', done: false },
      ].map((t) => (
        <View key={t.title} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Checkbox checked={t.done} accessibilityLabel={t.title} disabled />
          <View style={{ flex: 1 }}>
            <Text variant="body" color={t.done ? 'textTertiary' : 'text'}>
              {t.title}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}

export function PlanIllustration() {
  const { space, colors } = useTheme();
  return (
    <Card elevated style={{ gap: space[3] }}>
      <Text variant="overline" color="textSecondary">
        Plan for today
      </Text>
      {[
        { time: '09:00', title: 'Deep work' },
        { time: '11:30', title: 'Team call' },
        { time: '14:00', title: 'Errands' },
      ].map((b) => (
        <View
          key={b.time}
          style={{
            flexDirection: 'row',
            gap: space[3],
            alignItems: 'center',
            backgroundColor: colors.accentSoft,
            padding: space[3],
          }}
        >
          <Text variant="caption" color="textSecondary">
            {b.time}
          </Text>
          <Text variant="bodyStrong">{b.title}</Text>
        </View>
      ))}
    </Card>
  );
}

export function HabitIllustration() {
  const { space, swatch } = useTheme();
  return (
    <Card elevated style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
      <ProgressRing
        progress={0.6}
        size={72}
        color={swatch('moss')}
        accessibilityLabel="Reading, 3 of 5 days"
      >
        <Text variant="bodyStrong">3/5</Text>
      </ProgressRing>
      <View style={{ flex: 1, gap: space[2] }}>
        <Text variant="bodyStrong">Read for 20 minutes</Text>
        <Chip label="Week streak: 3 days" selected />
      </View>
    </Card>
  );
}
