import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Fab } from '@/components/domain/Fab';
import { TaskList, type ListEntry } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu } from '@/components/ui/Menu';
import { IconButton } from '@/components/ui/IconButton';
import { useLocalNow } from '@/data/DataProvider';
import { useInbox } from '@/data/queries/hooks';
import { Ellipsis, Inbox } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { BulkBar } from '../BulkBar';
import { useBulkStore } from '../bulkStore';
import { useTaskRowHandlers } from '../useTaskRowHandlers';

/** Inbox (screen 10): open tasks with no project, in manual order. */
export function InboxScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const now = useLocalNow();
  const tasks = useInbox();
  const quickAdd = useQuickAdd();
  const selectAll = useBulkStore((s) => s.selectAll);
  const handlers = useTaskRowHandlers(tasks, { reorderable: true });
  const entries: ListEntry[] = tasks.map((t) => ({ kind: 'task', key: t.id, task: t }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-inbox">
      <ScreenHeader
        title="Inbox"
        onBack={() => router.back()}
        right={
          <Menu
            items={[{ id: 'select', title: 'Select all', disabled: tasks.length === 0 }]}
            onSelect={(id) => id === 'select' && selectAll(tasks.map((t) => t.id))}
          >
            <IconButton icon={Ellipsis} accessibilityLabel="More actions" testID="inbox-menu" />
          </Menu>
        }
      />
      <TaskList
        testID="inbox-list"
        entries={entries}
        now={now}
        {...handlers}
        empty={
          <EmptyState
            icon={Inbox}
            title="Inbox zero."
            message="Captured tasks land here."
            testID="inbox-empty"
          />
        }
      />
      <Fab onPress={() => quickAdd.open()} />
      <BulkBar />
    </View>
  );
}
