import { memo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Swipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { LocalNow } from '@cadence/shared';
import { Checkbox } from '@/components/ui/Checkbox';
import { Text } from '@/components/ui/Text';
import type { TaskItem } from '@/data/queries/tasks';
import {
  CalendarClock,
  Check,
  MessageSquare,
  Paperclip,
  Repeat,
  Trash2,
} from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';
import { haptics } from '@/services/haptics';
import { DragHandle, type RowDragHandlers } from './DragHandle';
import { taskAccessibilityLabel, taskMetaItems } from './taskRowMeta';

export interface TaskRowProps {
  task: TaskItem;
  now: LocalNow;
  /** Omit the project from the metadata line (a list inside its own project). */
  hideProject?: boolean;
  /** Bulk mode: the checkbox selects instead of completing, and tapping toggles selection. */
  selectionMode?: boolean;
  selected?: boolean;
  /** A later occurrence of a recurring task: no row exists, so no checkbox or swipe actions. */
  virtual?: boolean;
  /** Keep callbacks stable (useCallback) so memoisation holds on long lists. */
  onPress: (id: string) => void;
  onLongPress?: (id: string) => void;
  onToggleComplete?: (id: string, complete: boolean) => void;
  onSchedule?: (id: string) => void;
  onDelete?: (id: string) => void;
  /** Manual-order lists: move up or down one place (the non-drag alternative, doc 02 2.9). */
  onMove?: (id: string, direction: 'up' | 'down') => void;
  /** Inside a project: choose another section (the non-drag alternative to dragging across sections). */
  onMoveToSection?: (id: string) => void;
  /** Shows a drag handle that reports to these (keep the object stable). */
  drag?: RowDragHandlers;
  /** This row is being dragged: fade it where it was. */
  dimmed?: boolean;
  testID?: string;
}

const DIMMED_VEIL = 0.65;

/** Equal when every displayed field is equal, so a live re-query does not re-render every row. */
function sameTask(a: TaskItem, b: TaskItem): boolean {
  for (const key of Object.keys(a) as (keyof TaskItem)[]) if (a[key] !== b[key]) return false;
  return true;
}

function TaskRowImpl({
  task,
  now,
  hideProject,
  selectionMode = false,
  selected = false,
  virtual = false,
  onPress,
  onLongPress,
  onToggleComplete,
  onSchedule,
  onDelete,
  onMove,
  onMoveToSection,
  drag,
  dimmed = false,
  testID,
}: TaskRowProps) {
  const theme = useTheme();
  const { colors, space, radius, layout } = theme;
  const swipe = useRef<SwipeableMethods>(null);
  const done = task.completed_at !== null;
  const meta = taskMetaItems(task, now, { hideProject });
  const label = taskAccessibilityLabel(task, now, { hideProject });
  const canSwipe = !virtual && !selectionMode && onToggleComplete !== undefined;

  const complete = () => {
    onToggleComplete?.(task.id, !done);
    swipe.current?.close();
  };

  const metaView =
    meta.length > 0 || task.attachment_count > 0 || task.comment_count > 0 ? (
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[1] }}
      >
        {meta.map((m) => {
          switch (m.kind) {
            case 'due':
              return (
                <Text key="due" variant="caption" color={m.overdue ? 'danger' : 'textSecondary'}>
                  {m.overdue ? `Overdue · ${m.text}` : m.text}
                </Text>
              );
            case 'repeat':
              return (
                <Repeat
                  key="repeat"
                  size={theme.controls.iconSize.chip}
                  color={colors.textSecondary}
                  strokeWidth={theme.controls.iconStroke}
                />
              );
            case 'subtasks':
              return (
                <Text key="sub" variant="caption" color="textSecondary">
                  {m.text}
                </Text>
              );
            case 'project':
              return (
                <View
                  key="project"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[1],
                    flexShrink: 1,
                  }}
                >
                  <View
                    style={{
                      width: space[2],
                      height: space[2],
                      borderRadius: radius.full,
                      backgroundColor: m.color
                        ? theme.swatch(m.color as SwatchKey)
                        : colors.textTertiary,
                    }}
                  />
                  <Text
                    variant="caption"
                    color="textSecondary"
                    numberOfLines={1}
                    style={{ flexShrink: 1 }}
                  >
                    {m.text}
                  </Text>
                </View>
              );
            case 'tag':
              return (
                <Text
                  key="tag"
                  variant="caption"
                  color="textSecondary"
                  numberOfLines={1}
                  style={{ flexShrink: 1 }}
                >
                  {`@${m.text}`}
                </Text>
              );
          }
        })}
      </View>
    ) : null;

  const row = (
    <Pressable
      testID={testID}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: selectionMode ? selected : undefined }}
      accessibilityActions={
        virtual
          ? undefined
          : [
              { name: 'activate' },
              ...(onToggleComplete
                ? [{ name: 'complete', label: done ? 'Reopen' : 'Complete' }]
                : []),
              ...(onSchedule ? [{ name: 'schedule', label: 'Schedule' }] : []),
              ...(onDelete ? [{ name: 'delete', label: 'Delete' }] : []),
              ...(onMove
                ? [
                    { name: 'moveUp', label: 'Move up' },
                    { name: 'moveDown', label: 'Move down' },
                  ]
                : []),
              ...(onMoveToSection ? [{ name: 'moveToSection', label: 'Move to section' }] : []),
            ]
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'complete') onToggleComplete?.(task.id, !done);
        else if (e.nativeEvent.actionName === 'schedule') onSchedule?.(task.id);
        else if (e.nativeEvent.actionName === 'delete') onDelete?.(task.id);
        else if (e.nativeEvent.actionName === 'moveUp') onMove?.(task.id, 'up');
        else if (e.nativeEvent.actionName === 'moveDown') onMove?.(task.id, 'down');
        else if (e.nativeEvent.actionName === 'moveToSection') onMoveToSection?.(task.id);
        else onPress(task.id);
      }}
      onPress={() => onPress(task.id)}
      onLongPress={onLongPress ? () => onLongPress(task.id) : undefined}
      delayLongPress={350}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'flex-start',
        minHeight: layout.rowMinHeight,
        paddingLeft: space[2],
        paddingRight: drag && !selectionMode ? space[1] : layout.screenPadding,
        paddingVertical: space[1],
        backgroundColor: selected ? colors.accentSoft : pressed ? colors.surfaceAlt : colors.bg,
      })}
    >
      {virtual ? (
        <View style={{ width: layout.touchMin }} />
      ) : (
        <Checkbox
          checked={selectionMode ? selected : done}
          priority={task.priority}
          accessibilityLabel={
            selectionMode ? `Select ${task.title}` : `${done ? 'Reopen' : 'Complete'} ${task.title}`
          }
          onChange={() => (selectionMode ? onPress(task.id) : onToggleComplete?.(task.id, !done))}
          testID={testID ? `${testID}-check` : undefined}
        />
      )}
      <View style={{ flex: 1, paddingTop: space[3], paddingBottom: space[2] }}>
        <Text
          variant="body"
          color={done ? 'textTertiary' : 'text'}
          numberOfLines={2}
          style={done ? { textDecorationLine: 'line-through' } : undefined}
        >
          {task.title}
        </Text>
        {metaView}
      </View>
      {(task.attachment_count > 0 || task.comment_count > 0) && (
        <View style={{ flexDirection: 'row', gap: space[2], paddingTop: space[3] }}>
          {task.attachment_count > 0 && (
            <Paperclip
              size={theme.controls.iconSize.chip}
              color={colors.textTertiary}
              strokeWidth={theme.controls.iconStroke}
            />
          )}
          {task.comment_count > 0 && (
            <MessageSquare
              size={theme.controls.iconSize.chip}
              color={colors.textTertiary}
              strokeWidth={theme.controls.iconStroke}
            />
          )}
        </View>
      )}
      {drag && !selectionMode ? (
        <DragHandle
          taskId={task.id}
          handlers={drag}
          testID={testID ? `${testID}-drag` : undefined}
        />
      ) : null}
      {/* A veil rather than a see-through row: the swipe actions lie right behind it. */}
      {dimmed ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, opacity: DIMMED_VEIL }]}
        />
      ) : null}
    </Pressable>
  );

  if (!canSwipe) return row;

  return (
    <Swipeable
      ref={swipe}
      testID={testID ? `${testID}-swipe` : undefined}
      friction={2}
      leftThreshold={layout.touchMin * 1.5}
      overshootLeft={false}
      overshootRight={false}
      onSwipeableOpen={(direction) => {
        if (direction === SwipeDirection.RIGHT) {
          haptics.light();
          complete();
        }
      }}
      renderLeftActions={() => (
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            paddingLeft: layout.screenPadding,
            backgroundColor: colors.success,
          }}
        >
          <Check
            size={theme.controls.iconSize.row}
            color={colors.surface}
            strokeWidth={theme.controls.iconStroke}
          />
        </View>
      )}
      renderRightActions={() => (
        <View style={{ flexDirection: 'row' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Schedule ${task.title}`}
            testID={testID ? `${testID}-schedule` : undefined}
            onPress={() => {
              swipe.current?.close();
              onSchedule?.(task.id);
            }}
            style={{
              width: layout.touchMin * 1.5,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.info,
            }}
          >
            <CalendarClock
              size={theme.controls.iconSize.row}
              color={colors.surface}
              strokeWidth={theme.controls.iconStroke}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${task.title}`}
            testID={testID ? `${testID}-delete` : undefined}
            onPress={() => {
              swipe.current?.close();
              onDelete?.(task.id);
            }}
            style={{
              width: layout.touchMin * 1.5,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.danger,
            }}
          >
            <Trash2
              size={theme.controls.iconSize.row}
              color={colors.surface}
              strokeWidth={theme.controls.iconStroke}
            />
          </Pressable>
        </View>
      )}
    >
      {row}
    </Swipeable>
  );
}

export const TaskRow = memo(
  TaskRowImpl,
  (a, b) =>
    sameTask(a.task, b.task) &&
    a.now.date === b.now.date &&
    a.now.time === b.now.time &&
    a.hideProject === b.hideProject &&
    a.selectionMode === b.selectionMode &&
    a.selected === b.selected &&
    a.virtual === b.virtual &&
    a.onPress === b.onPress &&
    a.onLongPress === b.onLongPress &&
    a.onToggleComplete === b.onToggleComplete &&
    a.onSchedule === b.onSchedule &&
    a.onDelete === b.onDelete &&
    a.onMove === b.onMove &&
    a.onMoveToSection === b.onMoveToSection &&
    a.drag === b.drag &&
    a.dimmed === b.dimmed,
);
