import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import type { FlashListRef } from '@shopify/flash-list';
import type { RowDragHandlers } from '@/components/domain/DragHandle';
import { TaskList, type ListEntry, type TaskListProps } from '@/components/domain/TaskList';
import { TaskRow } from '@/components/domain/TaskRow';
import { dropNeighbours, type ProjectColumn } from '@/data/queries/views';
import { useTheme } from '@/design/ThemeProvider';
import { haptics } from '@/services/haptics';
import { edgeDirection, stepScroll } from './boardDrag';
import { listDropTarget, listPlaceOf, type ListDropTarget, type ListRowMeta } from './listDrag';
import type { BoardDropEvent } from './useBoardDrag';

/** How close to the top or bottom edge a held row starts scrolling the list, and how far per tick. */
const EDGE_ZONE = 64;
const SCROLL_STEP = 12;
const TICK_MS = 16;

export interface ProjectTaskListProps extends Omit<
  TaskListProps,
  'drag' | 'draggingId' | 'listRef' | 'scrollEnabled'
> {
  /** What each entry is, in the same order as `entries`. */
  rows: readonly ListRowMeta[];
  columns: readonly ProjectColumn[];
  collapsed: ReadonlySet<string>;
  /** Off while the list is sorted by something other than the manual order. */
  draggable: boolean;
  onPlace: (event: BoardDropEvent) => void;
}

interface Held {
  taskId: string;
  top: number;
  height: number;
  grab: number;
}

/**
 * The list view of a project with rows that can be dragged by their handle, within a section or into another (doc 03
 * screen 19). Nothing reflows while a row is held: a copy follows the finger and a line shows the landing place. The
 * drop is the same `onPlace` call as the board, the row menu and the screen-reader actions.
 */
export function ProjectTaskList({
  rows,
  columns,
  collapsed,
  draggable,
  onPlace,
  ...list
}: ProjectTaskListProps) {
  const { colors, space, radius, layout, elevation } = useTheme();
  const outer = useRef<ComponentRef<typeof View>>(null);
  const listRef = useRef<FlashListRef<ListEntry>>(null);
  const originY = useRef(0);
  const height = useRef(0);
  const scroll = useRef(0);
  const pointerY = useRef(0);
  const heldRef = useRef<Held | null>(null);
  const targetRef = useRef<ListDropTarget | null>(null);
  const [heldId, setHeldId] = useState<string | null>(null);
  const [lineTop, setLineTop] = useState(0);
  const floatingY = useSharedValue(0);

  // Read through a ref so the handlers given to the memoised rows never change.
  const latest = useRef({ rows, columns, collapsed, onPlace });
  useEffect(() => {
    latest.current = { rows, columns, collapsed, onPlace };
  });

  const retarget = useCallback(() => {
    const held = heldRef.current;
    if (!held) return;
    const { rows: r, collapsed: c } = latest.current;
    const next = listDropTarget(
      r,
      (i) => listRef.current?.getLayout(i),
      pointerY.current + scroll.current,
      held.taskId,
      (id) => c.has(id ?? 'none'),
    );
    targetRef.current = next;
    if (next) setLineTop(next.lineY - scroll.current);
  }, []);

  const handlers = useMemo<RowDragHandlers>(() => {
    const reset = () => {
      heldRef.current = null;
      targetRef.current = null;
      setHeldId(null);
    };
    const follow = () => {
      const held = heldRef.current;
      if (held) floatingY.set(pointerY.current - held.grab);
    };
    return {
      // Measured on touch, not on layout: layout can happen while the screen is still sliding in.
      prepare: () => {
        outer.current?.measureInWindow((_x, y) => {
          originY.current = y;
        });
      },
      begin: (taskId, absoluteY) => {
        const index = latest.current.rows.findIndex(
          (r) => r.kind === 'task' && r.taskId === taskId,
        );
        const rect = listRef.current?.getLayout(index);
        if (index < 0 || !rect) return;
        scroll.current = listRef.current?.getAbsoluteLastScrollOffset() ?? 0;
        pointerY.current = absoluteY - originY.current;
        const top = rect.y - scroll.current;
        heldRef.current = {
          taskId,
          top,
          height: rect.height,
          grab: pointerY.current - top,
        };
        follow();
        retarget();
        haptics.medium();
        setHeldId(taskId);
      },
      move: (absoluteY) => {
        if (!heldRef.current) return;
        pointerY.current = absoluteY - originY.current;
        follow();
        retarget();
      },
      end: () => {
        const held = heldRef.current;
        const target = targetRef.current;
        reset();
        if (!held || !target) return;
        const { rows: r, columns: cols, onPlace: placeTask } = latest.current;
        const from = listPlaceOf(r, held.taskId);
        const tasks = cols.find((c) => c.id === target.sectionId)?.tasks ?? [];
        const others = tasks.filter((t) => t.id !== held.taskId).length;
        const index = Math.min(target.index, others);
        if (from && from.sectionId === target.sectionId && from.index === index) return;
        haptics.light();
        placeTask({
          taskId: held.taskId,
          sectionId: target.sectionId,
          ...dropNeighbours(tasks, index, held.taskId),
        });
      },
      cancel: reset,
    };
  }, [floatingY, retarget]);

  // Auto-scroll while a row is held near an edge.
  useEffect(() => {
    if (heldId === null) return;
    const timer = setInterval(() => {
      const ref = listRef.current;
      const direction = edgeDirection(pointerY.current, height.current, EDGE_ZONE);
      if (!ref || direction === 0) return;
      const max = ref.getChildContainerDimensions().height - height.current;
      const next = stepScroll(scroll.current, direction, SCROLL_STEP, max);
      if (next === scroll.current) return;
      scroll.current = next;
      ref.scrollToOffset({ offset: next, animated: false });
      retarget();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [heldId, retarget]);

  const floating = useAnimatedStyle(() => ({ transform: [{ translateY: floatingY.value }] }));
  const held =
    heldId === null ? undefined : columns.flatMap((c) => c.tasks).find((t) => t.id === heldId);

  return (
    <View
      ref={outer}
      collapsable={false}
      style={{ flex: 1, overflow: 'hidden' }}
      onLayout={(e: LayoutChangeEvent) => {
        height.current = e.nativeEvent.layout.height;
      }}
    >
      <TaskList
        {...list}
        listRef={listRef}
        drag={draggable ? handlers : undefined}
        draggingId={heldId}
        scrollEnabled={heldId === null}
      />
      {held ? (
        <>
          <Animated.View
            pointerEvents="none"
            testID="list-floating-row"
            style={[
              { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: colors.surface },
              elevation.float,
              floating,
            ]}
          >
            <TaskRow task={held} now={list.now} hideProject onPress={noop} />
          </Animated.View>
          <View
            pointerEvents="none"
            testID="list-drop-indicator"
            style={{
              position: 'absolute',
              left: layout.screenPadding,
              right: layout.screenPadding,
              top: lineTop - space[1] / 2,
              height: space[1],
              borderRadius: radius.full,
              backgroundColor: colors.accent,
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const noop = () => undefined;
