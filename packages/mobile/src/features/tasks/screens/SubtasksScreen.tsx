import { useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { dueLabel } from '@cadence/shared';
import { DateTimePickerSheet } from '@/components/domain/DateTimePickerSheet';
import { PriorityPicker } from '@/components/domain/PriorityPicker';
import { SubtaskRow } from '@/components/domain/SubtaskRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Sheet } from '@/components/ui/Sheet';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useData, useLocalNow } from '@/data/DataProvider';
import { usePreferences, useSubtasks, useTask } from '@/data/queries/hooks';
import { ListChecks } from '@/design/icons/lucide';
import { fontFamily, typography } from '@/design/tokens';
import { useTheme } from '@/design/ThemeProvider';
import { useTaskActions } from '../TaskActionsProvider';

const MENU = [
  { id: 'up', title: 'Move up' },
  { id: 'down', title: 'Move down' },
  { id: 'date', title: 'Set date' },
  { id: 'priority', title: 'Set priority' },
  { id: 'promote', title: 'Promote to task' },
  { id: 'delete', title: 'Delete', destructive: true },
] as const;

/**
 * Subtask management (screen 17). Reordering is by Move up / Move down for now; drag arrives with the drag
 * decision recorded in docs/04 (the accessible alternative is required either way, doc 02 2.9).
 */
export function SubtasksScreen({ id }: { id: string }) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const router = useRouter();
  const snackbar = useSnackbar();
  const { repos } = useData();
  const actions = useTaskActions();
  const now = useLocalNow();
  const { week_start: weekStart } = usePreferences();
  const parent = useTask(id);
  const subtasks = useSubtasks(id);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; what: 'date' | 'priority' } | null>(null);
  const target = subtasks.find((s) => s.id === editing?.id);

  const add = (value: string) => {
    if (value.trim().length === 0) return;
    // Pasting several lines makes one subtask per line (screen 17).
    repos.subtasks.addMany(id, value);
    setText('');
  };

  const onMenu = (subId: string, action: string) => {
    const i = subtasks.findIndex((s) => s.id === subId);
    if (action === 'up' && i > 0) {
      repos.subtasks.reorder(subId, {
        afterId: subtasks[i - 2]?.id ?? null,
        beforeId: subtasks[i - 1]!.id,
      });
    } else if (action === 'down' && i < subtasks.length - 1) {
      repos.subtasks.reorder(subId, {
        afterId: subtasks[i + 1]!.id,
        beforeId: subtasks[i + 2]?.id ?? null,
      });
    } else if (action === 'date' || action === 'priority') setEditing({ id: subId, what: action });
    else if (action === 'promote') {
      const result = repos.subtasks.promote(subId);
      snackbar.show({ message: 'Promoted to a task', actionLabel: 'Undo', onAction: result.undo });
    } else if (action === 'delete') {
      const s = subtasks[i];
      if (s) actions.remove(s);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-subtasks">
      <ScreenHeader title="Subtasks" subtitle={parent?.title} onBack={() => router.back()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space[16] }}
      >
        {subtasks.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="No subtasks yet."
            message="Break this task into smaller steps."
            testID="subtasks-empty"
          />
        ) : (
          subtasks.map((s) => {
            const due = dueLabel({ ...s, deleted_at: null }, now);
            return (
              <SubtaskRow
                key={s.id}
                id={s.id}
                title={s.title}
                done={s.completed_at !== null}
                priority={s.priority}
                caption={due?.text}
                menu={MENU}
                onMenuSelect={onMenu}
                onToggle={(sid, next) => actions.toggleComplete(s, next)}
                testID={`subtask-${s.id}`}
              />
            );
          })
        )}
      </ScrollView>
      <View
        style={{
          padding: space[3],
          borderTopWidth: theme.hairline,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        }}
      >
        <TextInput
          testID="subtask-input"
          accessibilityLabel="Add subtask"
          placeholder="Add subtask"
          placeholderTextColor={colors.textTertiary}
          value={text}
          onChangeText={(v) => (v.includes('\n') ? add(v) : setText(v))}
          onSubmitEditing={() => add(text)}
          blurOnSubmit={false}
          returnKeyType="done"
          style={{
            fontFamily: fontFamily.regular,
            fontSize: typography.body.size,
            color: colors.text,
            minHeight: layout.touchMin,
          }}
        />
      </View>

      <DateTimePickerSheet
        key={editing?.what === 'date' ? editing.id : 'closed'}
        visible={editing?.what === 'date'}
        dateOnly
        value={{
          date: target?.due_date ?? null,
          time: null,
          recurrence: null,
          reminderOffsets: [],
        }}
        today={now.date}
        weekStart={weekStart}
        onApply={(v) => editing && repos.tasks.update(editing.id, { due_date: v.date })}
        onClose={() => setEditing(null)}
      />
      <Sheet
        visible={editing?.what === 'priority'}
        onClose={() => setEditing(null)}
        title="Priority"
        snapPoints={['30%']}
        testID="subtask-priority-sheet"
      >
        <View style={{ padding: layout.screenPadding }}>
          <PriorityPicker
            value={target?.priority ?? 0}
            onChange={(p) => {
              if (editing) repos.tasks.update(editing.id, { priority: p });
              setEditing(null);
            }}
            testID="subtask-priority-picker"
          />
        </View>
      </Sheet>
    </View>
  );
}
