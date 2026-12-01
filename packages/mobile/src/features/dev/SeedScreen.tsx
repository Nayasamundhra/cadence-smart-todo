import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useTheme } from '@/design/ThemeProvider';

/** Development screen (doc 09 Phase 2: "5,000-task seed scrolls smoothly"). Seeds and clears fake tasks. */
export function SeedScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const [message, setMessage] = useState('Seeded rows never sync. Clear them when you are done.');

  const seed = () => {
    const start = Date.now();
    const r = repos.dev.seedTasks(5000);
    setMessage(
      `Added ${r.tasks} tasks, ${r.subtasks} subtasks and ${r.projects} projects in ${Date.now() - start} ms.`,
    );
  };
  const clear = () => {
    repos.dev.clearSeed();
    setMessage('Seed data cleared.');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-dev-seed">
      <ScreenHeader title="Dev seed" onBack={() => router.back()} />
      <View style={{ padding: layout.screenPadding, gap: space[3] }}>
        <Text variant="body" testID="seed-message">
          {message}
        </Text>
        <Button label="Seed 5,000 tasks" onPress={seed} testID="seed-run" />
        <Button label="Clear seed data" variant="secondary" onPress={clear} testID="seed-clear" />
      </View>
    </View>
  );
}
