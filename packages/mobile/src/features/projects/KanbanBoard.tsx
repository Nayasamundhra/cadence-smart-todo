import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import type { LocalNow } from '@cadence/shared';
import { ChoiceSheet } from '@/components/domain/ChoiceSheet';
import { taskMetaItems } from '@/components/domain/taskRowMeta';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { Text } from '@/components/ui/Text';
import type { SectionItem } from '@/data/queries/lookups';
import type { TaskItem } from '@/data/queries/tasks';
import type { ProjectColumn } from '@/data/queries/views';
import { Ellipsis, Plus } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { edgeDirection, stepScroll, type BoardGeometry } from './boardDrag';
import { useBoardDrag, type BoardDropEvent } from './useBoardDrag';
import type { SectionActions } from './useSectionActions';

/** How far from a board edge a dragged card starts scrolling it, and how far it scrolls per tick. */
const EDGE_ZONE = 56;
const SCROLL_STEP = 14;
const TICK_MS = 16;
const LONG_PRESS_MS = 300;
/** Width left visible of the next column, so the board reads as scrollable (doc 03 screen 22). */
const PEEK = 56;

export interface KanbanBoardProps {
  columns: readonly ProjectColumn[];
  sections: readonly SectionItem[];
  now: LocalNow;
  sectionActions: SectionActions;
  /** False while the cards are sorted by something other than the manual order: no Move up / Move down. */
  reorderable?: boolean;
  /** Put a task in a column at an exact place (a drop, or the accessible "Move to section" / up / down). */
  onPlace: (event: BoardDropEvent) => void;
  onOpenTask: (id: string) => void;
  onAddTask: (sectionId: string | null) => void;
  testID?: string;
}

interface Rect {
  y: number;
  height: number;
}
const key = (id: string | null) => id ?? 'none';

/**
 * The Kanban board (doc 03 screen 22): one column per section, paging sideways, cards dragged by long press.
 * The drag is `useBoardDrag` fed by a pan gesture that activates after a long press; the cards keep their
 * place while one is dragged (an absolutely positioned line shows the landing place, nothing reflows). Every
 * card also has a menu and accessibility actions (Move up, Move down, Move to section) that make the same
 * `onPlace` call, so dragging is never the only way (doc 08 accessibility).
 */
export function KanbanBoard({
  columns,
  sections,
  now,
  sectionActions,
  reorderable = true,
  onPlace,
  onOpenTask,
  onAddTask,
  testID = 'board',
}: KanbanBoardProps) {
  const { colors, space, radius, layout, hairline } = useTheme();
  const { width } = useWindowDimensions();
  const columnWidth = width - layout.screenPadding - PEEK;
  const pitch = columnWidth + space[3];
  const headerHeight = layout.rowMinHeight;
  /** Space kept free under the longest column. */
  const columnGap = space[16];

  const outer = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const boardSize = useRef({ width, height: 0 });
  const board = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollX = useRef(0);
  const columnRefs = useRef(new Map<string, ComponentRef<typeof ScrollView> | null>());
  const scrollY = useRef(new Map<string, number>());
  const contentHeight = useRef(new Map<string, number>());
  const rects = useRef(new Map<string, Rect>());
  const [columnMaxHeight, setColumnMaxHeight] = useState<number | undefined>();
  const [moveFor, setMoveFor] = useState<TaskItem | null>(null);

  const columnsRef = useRef(columns);
  useEffect(() => {
    columnsRef.current = columns;
  }, [columns]);

  const getGeometry = useCallback((): BoardGeometry | null => {
    const cols = columnsRef.current;
    if (cols.length === 0) return null;
    return {
      pitch,
      columnWidth,
      leftPad: layout.screenPadding,
      headerHeight,
      scrollX: scrollX.current,
      columns: cols.map((c) => ({
        id: c.id,
        scrollY: scrollY.current.get(key(c.id)) ?? 0,
        cards: c.tasks.flatMap((t) => {
          const r = rects.current.get(t.id);
          return r ? [{ id: t.id, y: r.y, height: r.height }] : [];
        }),
      })),
    };
  }, [pitch, columnWidth, layout.screenPadding, headerHeight]);

  const drag = useBoardDrag({ getGeometry, onDrop: onPlace });
  const dragRef = useRef(drag);
  useEffect(() => {
    dragRef.current = drag;
  });
  const dragging = drag.drag !== null;

  // Auto-scroll: while a card is held near an edge, scroll the board sideways or the column under it.
  useEffect(() => {
    if (!dragging) return;
    const timer = setInterval(() => {
      const geo = getGeometry();
      if (!geo) return;
      const { x, y } = dragRef.current.pointer.current;
      const size = boardSize.current;
      const dx = edgeDirection(x, size.width, EDGE_ZONE);
      if (dx !== 0) {
        const max = geo.pitch * geo.columns.length + geo.leftPad - size.width;
        const next = stepScroll(scrollX.current, dx, SCROLL_STEP, max);
        if (next !== scrollX.current) {
          scrollX.current = next;
          board.current?.scrollTo({ x: next, animated: false });
          dragRef.current.refresh();
        }
      }
      // A column is shorter than the board (see `columnMaxHeight`), so its own edge and scroll range count.
      const viewport = size.height - geo.headerHeight - columnGap;
      const dy = edgeDirection(y - geo.headerHeight, viewport, EDGE_ZONE);
      if (dy !== 0) {
        const index = Math.floor((x + geo.scrollX - geo.leftPad) / geo.pitch);
        const col = geo.columns[Math.max(0, Math.min(index, geo.columns.length - 1))];
        if (col) {
          const k = key(col.id);
          const max = (contentHeight.current.get(k) ?? 0) - viewport;
          const cur = scrollY.current.get(k) ?? 0;
          const next = stepScroll(cur, dy, SCROLL_STEP, max);
          if (next !== cur) {
            scrollY.current.set(k, next);
            columnRefs.current.get(k)?.scrollTo({ y: next, animated: false });
            dragRef.current.refresh();
          }
        }
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [dragging, getGeometry, columnGap]);

  const pan = usePanGesture({
    activateAfterLongPress: LONG_PRESS_MS,
    runOnJS: true,
    onBegin: () => {
      outer.current?.measureInWindow((x, y) => {
        origin.current = { x, y };
      });
    },
    onActivate: (e) =>
      void dragRef.current.begin(e.absoluteX - origin.current.x, e.absoluteY - origin.current.y),
    onUpdate: (e) =>
      dragRef.current.move(e.absoluteX - origin.current.x, e.absoluteY - origin.current.y),
    onDeactivate: (e) => (e.canceled ? dragRef.current.cancel() : dragRef.current.end()),
    onFinalize: () => dragRef.current.cancel(),
  });

  // Take the shared values out first. A worklet that mentions `drag` captures the whole object, and Worklets then freezes
  // everything in it, the pointer ref included: the card followed the finger but its landing place never changed.
  const { floatingX, floatingY } = drag;
  const floating = useAnimatedStyle(() => ({
    transform: [{ translateX: floatingX.value }, { translateY: floatingY.value }],
  }));

  const taskById = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const c of columns) for (const t of c.tasks) map.set(t.id, t);
    return map;
  }, [columns]);
  const dragged = drag.drag ? taskById.get(drag.drag.taskId) : undefined;

  const place = useCallback(
    (task: TaskItem, sectionId: string | null, afterId: string | null, beforeId: string | null) =>
      onPlace({ taskId: task.id, sectionId, afterId, beforeId }),
    [onPlace],
  );
  const moveWithin = (task: TaskItem, direction: 'up' | 'down') => {
    const col = columns.find((c) => c.tasks.some((t) => t.id === task.id));
    if (!col) return;
    const i = col.tasks.findIndex((t) => t.id === task.id);
    if (direction === 'up' && i > 0)
      place(task, col.id, col.tasks[i - 2]?.id ?? null, col.tasks[i - 1]!.id);
    if (direction === 'down' && i < col.tasks.length - 1)
      place(task, col.id, col.tasks[i + 1]!.id, col.tasks[i + 2]?.id ?? null);
  };
  // Stable callbacks: a drag re-renders the board each time the landing place changes, and the memoised cards must not
  // follow (with 350 cards the drag stalled on a phone).
  const latest = useRef({ moveWithin, onOpenTask });
  useEffect(() => {
    latest.current = { moveWithin, onOpenTask };
  });
  const moveCard = useCallback(
    (task: TaskItem, direction: 'up' | 'down') => latest.current.moveWithin(task, direction),
    [],
  );
  const openTask = useCallback((id: string) => latest.current.onOpenTask(id), []);
  const moveToSection = (task: TaskItem, sectionId: string | null) => {
    const col = columns.find((c) => c.id === sectionId);
    const last = [...(col?.tasks ?? [])].reverse().find((t) => t.id !== task.id);
    place(task, sectionId, last?.id ?? null, null);
  };

  const indicatorTop = (c: ProjectColumn, index: number): number => {
    const others = c.tasks.filter((t) => t.id !== drag.drag?.taskId);
    const next = others[index] ? rects.current.get(others[index]!.id) : undefined;
    if (next) return next.y - space[1];
    const prev = others[index - 1] ? rects.current.get(others[index - 1]!.id) : undefined;
    return prev ? prev.y + prev.height + space[1] : space[2];
  };

  const choices = [
    { id: 'none', label: 'No section' },
    ...sections.map((s) => ({ id: s.id, label: s.name })),
  ];

  return (
    <GestureDetector gesture={pan}>
      <View
        ref={outer}
        style={{ flex: 1 }}
        testID={testID}
        onLayout={(e: LayoutChangeEvent) => {
          const { width: w, height: h } = e.nativeEvent.layout;
          boardSize.current = { width: w, height: h };
          setColumnMaxHeight(h - headerHeight - columnGap);
        }}
      >
        <ScrollView
          ref={board}
          horizontal
          scrollEnabled={!dragging}
          showsHorizontalScrollIndicator={false}
          snapToInterval={pitch}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
            scrollX.current = e.nativeEvent.contentOffset.x;
          }}
          contentContainerStyle={{
            paddingHorizontal: layout.screenPadding,
            gap: space[3],
            alignItems: 'flex-start',
          }}
        >
          {/* eslint-disable-next-line react-hooks/refs -- card rectangles are measured layout, read only to place the drop line while a card is dragged */}
          {columns.map((c) => {
            const k = key(c.id);
            const section = sections.find((s) => s.id === c.id);
            const targeted = drag.target !== null && columns[drag.target.columnIndex]?.id === c.id;
            return (
              <View
                key={k}
                style={{
                  width: columnWidth,
                  backgroundColor: colors.surfaceAlt,
                  borderRadius: radius.lg,
                  borderWidth: hairline,
                  borderColor: targeted ? colors.accent : colors.border,
                }}
                testID={`board-column-${k}`}
              >
                <View
                  style={{
                    height: headerHeight,
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingLeft: space[3],
                    gap: space[2],
                  }}
                >
                  <Text
                    variant="title3"
                    numberOfLines={1}
                    style={{ flexShrink: 1 }}
                    accessibilityLabel={`${c.name}, ${c.tasks.length} ${c.tasks.length === 1 ? 'task' : 'tasks'}`}
                  >
                    {c.name}
                  </Text>
                  <Text variant="caption" color="textSecondary" importantForAccessibility="no">
                    {c.tasks.length}
                  </Text>
                  <View style={{ flex: 1 }} />
                  {section ? (
                    <Menu
                      items={sectionActions.items(section, 'horizontal')}
                      onSelect={(a) => sectionActions.run(section, a, c.tasks.length)}
                      testID={`board-menu-${k}`}
                    >
                      <IconButton
                        icon={Ellipsis}
                        accessibilityLabel={`${c.name} section actions`}
                      />
                    </Menu>
                  ) : null}
                  <IconButton
                    icon={Plus}
                    accessibilityLabel={`Add task to ${c.name}`}
                    onPress={() => onAddTask(c.id)}
                    testID={`board-add-${k}`}
                  />
                </View>
                <ScrollView
                  ref={(r) => {
                    columnRefs.current.set(k, r);
                  }}
                  scrollEnabled={!dragging}
                  nestedScrollEnabled
                  scrollEventThrottle={16}
                  onScroll={(e) => scrollY.current.set(k, e.nativeEvent.contentOffset.y)}
                  onContentSizeChange={(_w, h) => contentHeight.current.set(k, h)}
                  style={{ maxHeight: columnMaxHeight }}
                  contentContainerStyle={{ padding: space[2], gap: space[2] }}
                >
                  {c.tasks.map((t) => (
                    <View
                      key={t.id}
                      onLayout={(e) =>
                        rects.current.set(t.id, {
                          y: e.nativeEvent.layout.y,
                          height: e.nativeEvent.layout.height,
                        })
                      }
                      style={{ opacity: drag.drag?.taskId === t.id ? 0.35 : 1 }}
                    >
                      <KanbanCard
                        task={t}
                        now={now}
                        onOpen={openTask}
                        onMove={reorderable ? moveCard : undefined}
                        onMoveToSection={setMoveFor}
                      />
                    </View>
                  ))}
                  {c.tasks.length === 0 ? (
                    <Text variant="caption" color="textSecondary" style={{ padding: space[3] }}>
                      No tasks here. Add one, or drop a card.
                    </Text>
                  ) : null}
                  {targeted && drag.target ? (
                    <View
                      pointerEvents="none"
                      testID="board-drop-indicator"
                      style={{
                        position: 'absolute',
                        left: space[2],
                        right: space[2],
                        top: indicatorTop(c, drag.target.index),
                        height: space[1],
                        borderRadius: radius.full,
                        backgroundColor: colors.accent,
                      }}
                    />
                  ) : null}
                </ScrollView>
              </View>
            );
          })}
          <Pressable
            onPress={sectionActions.add}
            accessibilityRole="button"
            accessibilityLabel="Add section"
            testID="board-add-section"
            style={{
              width: columnWidth,
              minHeight: layout.rowMinHeight * 2,
              borderRadius: radius.lg,
              borderWidth: hairline,
              borderStyle: 'dashed',
              borderColor: colors.borderStrong,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text color="textSecondary">Add section</Text>
          </Pressable>
        </ScrollView>
        {dragged && drag.drag ? (
          <Animated.View
            pointerEvents="none"
            testID="board-floating-card"
            style={[
              {
                position: 'absolute',
                left: space[2],
                top: 0,
                width: drag.drag.width - space[2] * 2,
                height: drag.drag.height,
              },
              floating,
            ]}
          >
            <KanbanCard task={dragged} now={now} floating />
          </Animated.View>
        ) : null}
        <ChoiceSheet
          visible={moveFor !== null}
          title="Move to section"
          choices={choices}
          selectedId={moveFor ? (moveFor.section_id ?? 'none') : null}
          onSelect={(id) =>
            moveFor && moveToSection(moveFor, id === 'none' || id === null ? null : id)
          }
          onClose={() => setMoveFor(null)}
          testID="board-move-sheet"
        />
      </View>
    </GestureDetector>
  );
}

interface KanbanCardProps {
  task: TaskItem;
  now: LocalNow;
  floating?: boolean;
  onOpen?: (id: string) => void;
  /** Leave out when the cards cannot be arranged by hand. */
  onMove?: (task: TaskItem, direction: 'up' | 'down') => void;
  onMoveToSection?: (task: TaskItem) => void;
}

/** A card: priority stripe, title, up to three meta items, and a menu with the drag alternatives. */
export const KanbanCard = memo(function KanbanCard({
  task,
  now,
  floating,
  onOpen,
  onMove,
  onMoveToSection,
}: KanbanCardProps) {
  const { colors, space, radius, elevation, hairline } = useTheme();
  const meta = taskMetaItems(task, now, { hideProject: true })
    .map((m) => ('text' in m ? m.text : 'repeats'))
    .join(' · ');
  const done = task.completed_at !== null;
  return (
    <Pressable
      testID={`card-${task.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}${meta ? `, ${meta}` : ''}${done ? ', done' : ''}`}
      accessibilityHint="Opens the task. Long press and drag to move it, or use the actions."
      accessibilityActions={[
        ...(onMove
          ? [
              { name: 'moveUp', label: 'Move up' },
              { name: 'moveDown', label: 'Move down' },
            ]
          : []),
        { name: 'moveToSection', label: 'Move to section' },
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'moveUp') onMove?.(task, 'up');
        else if (e.nativeEvent.actionName === 'moveDown') onMove?.(task, 'down');
        else if (e.nativeEvent.actionName === 'moveToSection') onMoveToSection?.(task);
      }}
      onPress={() => onOpen?.(task.id)}
      style={[
        {
          flexDirection: 'row',
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          borderWidth: hairline,
          borderColor: colors.border,
          overflow: 'hidden',
        },
        floating ? elevation.float : null,
      ]}
    >
      <View style={{ width: space[1] - 1, backgroundColor: colors.priority[task.priority] }} />
      <View style={{ flex: 1, padding: space[3], gap: space[1] }}>
        <Text
          numberOfLines={3}
          style={done ? { textDecorationLine: 'line-through' } : undefined}
          color={done ? 'textSecondary' : 'text'}
        >
          {task.title}
        </Text>
        {meta ? (
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {!floating ? (
        <Menu
          items={[
            { id: 'section', title: 'Move to section…' },
            ...(onMove
              ? [
                  { id: 'up', title: 'Move up' },
                  { id: 'down', title: 'Move down' },
                ]
              : []),
          ]}
          onSelect={(id) =>
            id === 'section' ? onMoveToSection?.(task) : onMove?.(task, id === 'up' ? 'up' : 'down')
          }
          testID={`card-menu-${task.id}`}
        >
          <IconButton icon={Ellipsis} accessibilityLabel={`Actions for ${task.title}`} />
        </Menu>
      ) : null}
    </Pressable>
  );
});
