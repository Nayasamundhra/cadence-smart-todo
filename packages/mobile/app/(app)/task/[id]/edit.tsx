import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useTheme } from '@/design/ThemeProvider';
import { TaskFormScreen } from '@/features/tasks/screens/TaskFormScreen';
import { formFromTask } from '@/features/tasks/taskForm';

/** Edit a task: the same form as a new one, starting from the saved values. */
export default function EditTask() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const repos = useRepos();
  const router = useRouter();
  const { colors, layout } = useTheme();
  const [loaded] = useState(() => {
    const task = repos.tasks.get(id);
    if (!task) return null;
    const tagIds = repos.tags.forTask(id);
    const offsets = repos.reminders
      .list(id)
      .filter((r) => r.kind === 'relative' && r.deleted_at === null)
      .map((r) => r.offset_min as number);
    return { task, form: formFromTask(task, tagIds, offsets) };
  });

  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScreenHeader title="Edit task" onBack={() => router.back()} />
        <Text variant="body" color="textSecondary" style={{ padding: layout.screenPadding }}>
          This task is no longer available.
        </Text>
      </View>
    );
  }
  return <TaskFormScreen task={loaded.task} initial={loaded.form} />;
}
