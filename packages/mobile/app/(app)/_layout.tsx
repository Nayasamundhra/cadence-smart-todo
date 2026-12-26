import { Stack } from 'expo-router';
import { SyncGuard } from '@/features/sync/SyncGuard';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { TaskActionsProvider } from '@/features/tasks/TaskActionsProvider';

/**
 * Screens shown as modals. Set through `screenOptions` rather than `<Stack.Screen>` children on purpose: declaring
 * screens in the layout puts them first in the navigator's route order, which then differs from the order the
 * router builds when it navigates here (`router.replace` after onboarding). The mismatch queues a
 * ROUTE_NAMES_CHANGED action for a navigator state that has already been replaced, and React Navigation reports
 * "was not handled by any navigator".
 */
const MODAL_ROUTES: ReadonlySet<string> = new Set([
  'task/new',
  'task/[id]/edit',
  'project/new',
  'project/[id]/edit',
  'reauth',
]);

/** The signed-in app. The data layer (database, sync) is opened by the session shell in the root layout. */
export default function AppLayout() {
  return (
    <SyncGuard>
      <TaskActionsProvider>
        <QuickAddProvider>
          <Stack
            screenOptions={({ route }) => ({
              headerShown: false,
              ...(MODAL_ROUTES.has(route.name) ? { presentation: 'modal' as const } : {}),
            })}
          />
        </QuickAddProvider>
      </TaskActionsProvider>
    </SyncGuard>
  );
}
