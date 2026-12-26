import { useCallback, useRef, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { dropNeighbours } from '@/data/queries/views';
import { haptics } from '@/services/haptics';
import {
  cardAt,
  dropTarget,
  isNoopDrop,
  type BoardGeometry,
  type CardHit,
  type DropTarget,
} from './boardDrag';

export interface BoardDragState {
  taskId: string;
  fromColumn: number;
  /** Index among the column's other cards at the time the drag started. */
  fromIndex: number;
  width: number;
  height: number;
}

export interface BoardDropEvent {
  taskId: string;
  /** The destination section id, or null for "No section". */
  sectionId: string | null;
  afterId: string | null;
  beforeId: string | null;
}

export interface UseBoardDragOptions {
  /** The board's current geometry, read when a drag starts and on every move. */
  getGeometry: () => BoardGeometry | null;
  onDrop: (event: BoardDropEvent) => void;
}

export interface BoardDrag {
  drag: BoardDragState | null;
  target: DropTarget | null;
  /** Top-left of the floating card, in board coordinates (drive an animated style with these). */
  floatingX: SharedValue<number>;
  floatingY: SharedValue<number>;
  /** A long press became active at this point: start dragging the card under it. Returns whether one started. */
  begin: (x: number, y: number) => boolean;
  /** The finger moved to this point. */
  move: (x: number, y: number) => void;
  /** The finger lifted: drop the card. */
  end: () => void;
  /** The gesture was cancelled: put everything back. */
  cancel: () => void;
  /** Recompute the drop target after the board scrolled under a still finger (auto-scroll). */
  refresh: () => void;
  pointer: { current: { x: number; y: number } };
}

/**
 * The state machine of a board drag, separate from the gesture that feeds it: begin (pick up the card under the
 * finger), move (follow it and find the drop target), end (drop: place the card between its neighbours) and
 * cancel. The drop itself is the caller's `onDrop`, which writes through a repository.
 */
export function useBoardDrag({ getGeometry, onDrop }: UseBoardDragOptions): BoardDrag {
  const [drag, setDrag] = useState<BoardDragState | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const floatingX = useSharedValue(0);
  const floatingY = useSharedValue(0);
  const state = useRef<{ hit: CardHit; grabX: number; grabY: number; fromIndex: number } | null>(
    null,
  );
  const targetRef = useRef<DropTarget | null>(null);
  const pointer = useRef({ x: 0, y: 0 });

  const retarget = useCallback(() => {
    const geo = getGeometry();
    if (!geo || !state.current) return;
    const next = dropTarget(geo, pointer.current.x, pointer.current.y, state.current.hit.id);
    const prev = targetRef.current;
    if (next?.columnIndex !== prev?.columnIndex || next?.index !== prev?.index) {
      targetRef.current = next;
      setTarget(next);
    }
  }, [getGeometry]);

  const begin = useCallback(
    (x: number, y: number) => {
      const geo = getGeometry();
      if (!geo) return false;
      const hit = cardAt(geo, x, y);
      if (!hit) return false;
      pointer.current = { x, y };
      state.current = {
        hit,
        grabX: x - hit.left,
        grabY: y - hit.top,
        // Its place among the column's other cards is the number of cards above it: its own index.
        fromIndex: hit.cardIndex,
      };
      floatingX.set(hit.left);
      floatingY.set(hit.top);
      haptics.medium();
      setDrag({
        taskId: hit.id,
        fromColumn: hit.columnIndex,
        fromIndex: hit.cardIndex,
        width: hit.width,
        height: hit.height,
      });
      targetRef.current = { columnIndex: hit.columnIndex, index: hit.cardIndex };
      setTarget(targetRef.current);
      return true;
    },
    [getGeometry, floatingX, floatingY],
  );

  const move = useCallback(
    (x: number, y: number) => {
      const s = state.current;
      if (!s) return;
      pointer.current = { x, y };
      floatingX.set(x - s.grabX);
      floatingY.set(y - s.grabY);
      retarget();
    },
    [floatingX, floatingY, retarget],
  );

  const reset = useCallback(() => {
    state.current = null;
    targetRef.current = null;
    setDrag(null);
    setTarget(null);
  }, []);

  const end = useCallback(() => {
    const s = state.current;
    const geo = getGeometry();
    if (!s || !geo) return reset();
    const dest = dropTarget(geo, pointer.current.x, pointer.current.y, s.hit.id);
    reset();
    if (!dest || isNoopDrop(s.hit.columnIndex, s.fromIndex, dest)) return;
    const column = geo.columns[dest.columnIndex]!;
    haptics.light();
    onDrop({
      taskId: s.hit.id,
      sectionId: column.id,
      ...dropNeighbours(column.cards, dest.index, s.hit.id),
    });
  }, [getGeometry, onDrop, reset]);

  return {
    drag,
    target,
    floatingX,
    floatingY,
    begin,
    move,
    end,
    cancel: reset,
    refresh: retarget,
    pointer,
  };
}
