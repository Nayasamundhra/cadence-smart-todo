import { Stack } from 'expo-router';
import { AppDataGate } from '@/data/AppDataGate';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { TaskActionsProvider } from '@/features/tasks/TaskActionsProvider';

export default function AppLayout() {
  return (
    <AppDataGate>
      <TaskActionsProvider>
        <QuickAddProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="task/new" options={{ presentation: 'modal' }} />
            <Stack.Screen name="task/[id]/edit" options={{ presentation: 'modal' }} />
          </Stack>
        </QuickAddProvider>
      </TaskActionsProvider>
    </AppDataGate>
  );
}
