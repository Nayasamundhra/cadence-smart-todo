import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { GripVertical } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

/** What a list does with a drag. Positions are in window coordinates. Keep the object stable (rows are memoised). */
export interface RowDragHandlers {
  /** A finger touched a handle: measure whatever the drag will need. */
  prepare: () => void;
  begin: (taskId: string, absoluteY: number) => void;
  move: (absoluteY: number) => void;
  end: () => void;
  cancel: () => void;
}

/** Short enough to feel immediate, long enough that a scroll starting on the handle still scrolls the list. */
const HOLD_MS = 120;

/**
 * The grip at the end of a row in a list that can be reordered. It is a handle rather than a long press on the row
 * because a long press on a row starts bulk selection (doc 02 `TaskRow`). Hidden from screen readers: the row has
 * Move up, Move down and Move to section actions instead (doc 02 2.9).
 */
export function DragHandle({
  taskId,
  handlers,
  testID,
}: {
  taskId: string;
  handlers: RowDragHandlers;
  testID?: string;
}) {
  const { colors, controls, layout } = useTheme();
  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    runOnJS: true,
    onBegin: () => handlers.prepare(),
    onActivate: (e) => handlers.begin(taskId, e.absoluteY),
    onUpdate: (e) => handlers.move(e.absoluteY),
    onDeactivate: (e) => (e.canceled ? handlers.cancel() : handlers.end()),
    onFinalize: () => handlers.cancel(),
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        testID={testID}
        collapsable={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: layout.touchMin,
          minHeight: layout.touchMin,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <GripVertical
          size={controls.iconSize.row}
          color={colors.textTertiary}
          strokeWidth={controls.iconStroke}
        />
      </View>
    </GestureDetector>
  );
}
