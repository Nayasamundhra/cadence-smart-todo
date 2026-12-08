import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { TimeField } from '@/components/domain/TimeField';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { Switch } from '@/components/ui/Switch';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { ONBOARDING_AREAS, type OnboardingArea } from '@/data/repositories/onboarding';
import { useTheme } from '@/design/ThemeProvider';
import { APP_NAME } from '@/lib/appInfo';
import { AuthScaffold } from '@/features/auth/AuthScaffold';
import { captureError } from '@/services/monitoring';

type Peak = 'morning' | 'afternoon' | 'evening';

/** 0 is Sunday, as in `user_preferences.work_days` (doc 05). Shown Monday first. */
const WEEKDAYS: { value: number; label: string; name: string }[] = [
  { value: 1, label: 'M', name: 'Monday' },
  { value: 2, label: 'T', name: 'Tuesday' },
  { value: 3, label: 'W', name: 'Wednesday' },
  { value: 4, label: 'T', name: 'Thursday' },
  { value: 5, label: 'F', name: 'Friday' },
  { value: 6, label: 'S', name: 'Saturday' },
  { value: 0, label: 'S', name: 'Sunday' },
];

const DEFAULTS = {
  areas: ['Personal', 'Work'] as OnboardingArea[],
  start: '09:00',
  end: '18:00',
  days: [1, 2, 3, 4, 5],
  peak: 'morning' as Peak,
  ai: true,
};

/** The plain-words privacy summary of doc 07 section 7.9. */
export const AI_SUMMARY: readonly string[] = [
  `${APP_NAME}'s servers send only the text needed to a model provider. The keys never reach your phone.`,
  'What is shared depends on the context level you choose, and you can turn the assistant off completely.',
  'Conversations are stored so you can resume them. You can delete one or all of them.',
  'The assistant cannot change your data. It proposes, and you approve every change.',
];

/**
 * Screen 7: four short questions, all pre-filled so Continue works untouched. Answers are written through the
 * repositories (preferences, workspaces, categories, sample tasks), so they sync like any other edit.
 */
export function PreferencesScreen() {
  const { space, colors } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const [areas, setAreas] = useState<OnboardingArea[]>(DEFAULTS.areas);
  const [start, setStart] = useState(DEFAULTS.start);
  const [end, setEnd] = useState(DEFAULTS.end);
  const [days, setDays] = useState<number[]>(DEFAULTS.days);
  const [peak, setPeak] = useState<Peak>(DEFAULTS.peak);
  const [ai, setAi] = useState(DEFAULTS.ai);
  const [sheet, setSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleArea = (a: OnboardingArea) =>
    setAreas((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
  const toggleDay = (d: number) =>
    setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

  function submit() {
    if (days.length === 0) {
      setError('Pick at least one working day.');
      return;
    }
    if (end <= start) {
      setError('Work should end after it starts.');
      return;
    }
    setError(null);
    try {
      repos.onboarding.apply({
        // Keep the order of the chips, not the order they were tapped in.
        areas: ONBOARDING_AREAS.filter((a) => areas.includes(a)),
        workStart: start,
        workEnd: end,
        workDays: [...days].sort((a, b) => a - b),
        energyPeak: peak,
        aiEnabled: ai,
      });
    } catch (e) {
      captureError(e);
      setError("We couldn't save your answers. Try again.");
      return;
    }
    router.push('/notifications');
  }

  return (
    <AuthScaffold title="Make it yours" onBack={() => router.back()} testID="preferences">
      <View style={{ gap: space[3] }}>
        <Text variant="bodyStrong">What do you want to organise?</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {ONBOARDING_AREAS.map((a) => (
            <Chip
              key={a}
              label={a}
              selected={areas.includes(a)}
              onPress={() => toggleArea(a)}
              testID={`area-${a}`}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space[3] }}>
        <Text variant="bodyStrong">When do you usually work?</Text>
        <View style={{ flexDirection: 'row', gap: space[4], alignItems: 'center' }}>
          <TimeField
            value={start}
            onChange={(v) => setStart(v ?? DEFAULTS.start)}
            label="Work starts"
            clearable={false}
            testID="work-start"
          />
          <Text variant="body" color="textSecondary">
            to
          </Text>
          <TimeField
            value={end}
            onChange={(v) => setEnd(v ?? DEFAULTS.end)}
            label="Work ends"
            clearable={false}
            testID="work-end"
          />
        </View>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {WEEKDAYS.map((d) => (
            <Chip
              key={d.value}
              label={d.label}
              selected={days.includes(d.value)}
              onPress={() => toggleDay(d.value)}
              testID={`day-${d.value}`}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space[3] }}>
        <Text variant="bodyStrong">When are you sharpest?</Text>
        <SegmentedControl<Peak>
          accessibilityLabel="When are you sharpest"
          value={peak}
          onChange={setPeak}
          options={[
            { value: 'morning', label: 'Morning' },
            { value: 'afternoon', label: 'Afternoon' },
            { value: 'evening', label: 'Evening' },
          ]}
        />
      </View>

      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            Let the assistant use your tasks to help plan?
          </Text>
          <Switch
            value={ai}
            onValueChange={setAi}
            accessibilityLabel="Let the assistant use your tasks"
            testID="ai-switch"
          />
        </View>
        <Pressable
          onPress={() => setSheet(true)}
          accessibilityRole="button"
          testID="ai-what-this-means"
        >
          <Text variant="caption" color="accent">
            What this means
          </Text>
        </Pressable>
      </View>

      {error ? (
        <Text
          variant="caption"
          color="danger"
          accessibilityLiveRegion="polite"
          testID="preferences-error"
        >
          {error}
        </Text>
      ) : null}
      <Button label="Continue" size="lg" onPress={submit} testID="preferences-continue" />

      <Sheet visible={sheet} onClose={() => setSheet(false)} title="What this means">
        <View style={{ gap: space[3], paddingBottom: space[6] }}>
          {AI_SUMMARY.map((line) => (
            <Text key={line} variant="body" style={{ color: colors.text }}>
              {line}
            </Text>
          ))}
        </View>
      </Sheet>
    </AuthScaffold>
  );
}
