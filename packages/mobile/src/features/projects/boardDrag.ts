/**
 * The geometry of dragging a card on the Kanban board (doc 03 screen 22), as pure functions so every rule is
 * tested without a device: which column a finger is over, where in that column the card would land, and when
 * to scroll the board sideways or a column up or down.
 *
 * Coordinates are in the board container's space (0,0 is its top-left, below the segment control).
 */

export interface BoardCardRect {
  id: string;
  /** Top of the card inside its column's scrolling content. */
  y: number;
  height: number;
}

export interface BoardColumnGeometry {
  id: string | null;
  /** The cards of the column in order, including the dragged one. */
  cards: readonly BoardCardRect[];
  /** How far the column is scrolled down. */
  scrollY: number;
}

export interface BoardGeometry {
  /** Distance from one column's left edge to the next (column width plus gap). */
  pitch: number;
  columnWidth: number;
  /** Space before the first column. */
  leftPad: number;
  /** Height of a column header, above its scrolling content. */
  headerHeight: number;
  /** How far the board is scrolled to the right. */
  scrollX: number;
  columns: readonly BoardColumnGeometry[];
}

export interface DropTarget {
  columnIndex: number;
  /** Where the card goes among the column's other cards (the dragged card not counted). */
  index: number;
}

/** The column under a finger at `x`, clamped to the first and last column. */
export function columnAt(geo: BoardGeometry, x: number): number {
  if (geo.columns.length === 0) return -1;
  const raw = Math.floor((x + geo.scrollX - geo.leftPad) / geo.pitch);
  return Math.max(0, Math.min(raw, geo.columns.length - 1));
}

export interface CardHit {
  id: string;
  columnIndex: number;
  /** Index among all the column's cards. */
  cardIndex: number;
  /** The card's rectangle in board coordinates. */
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The card under a point (a long press), or null when the point is on a header, a gap or empty space. */
export function cardAt(geo: BoardGeometry, x: number, y: number): CardHit | null {
  const columnIndex = columnAt(geo, x);
  if (columnIndex < 0) return null;
  const left = geo.leftPad + columnIndex * geo.pitch - geo.scrollX;
  if (x < left || x > left + geo.columnWidth) return null;
  const column = geo.columns[columnIndex]!;
  for (let cardIndex = 0; cardIndex < column.cards.length; cardIndex++) {
    const card = column.cards[cardIndex]!;
    const top = geo.headerHeight + card.y - column.scrollY;
    if (y >= top && y <= top + card.height && y >= geo.headerHeight) {
      return {
        id: card.id,
        columnIndex,
        cardIndex,
        left,
        top,
        width: geo.columnWidth,
        height: card.height,
      };
    }
  }
  return null;
}

/**
 * Where a card dropped with the finger at (`x`, `y`) lands: the column under the finger and the number of the
 * other cards whose middle is above the finger. A finger above the first card gives 0; below the last, all of them.
 */
export function dropTarget(
  geo: BoardGeometry,
  x: number,
  y: number,
  draggedId: string,
): DropTarget | null {
  const columnIndex = columnAt(geo, x);
  if (columnIndex < 0) return null;
  const column = geo.columns[columnIndex]!;
  const others = column.cards.filter((c) => c.id !== draggedId);
  let index = 0;
  for (const card of others) {
    const middle = geo.headerHeight + card.y + card.height / 2 - column.scrollY;
    if (middle < y) index++;
    else break;
  }
  return { columnIndex, index };
}

/** -1 to scroll towards the start, 1 towards the end, 0 for neither, by how close the finger is to an edge. */
export function edgeDirection(position: number, length: number, edge: number): -1 | 0 | 1 {
  if (position < edge) return -1;
  if (position > length - edge) return 1;
  return 0;
}

/** The new scroll offset after one step towards `direction`, kept inside the content. */
export function stepScroll(
  offset: number,
  direction: -1 | 0 | 1,
  step: number,
  max: number,
): number {
  return Math.max(0, Math.min(offset + direction * step, Math.max(0, max)));
}

/**
 * Whether a drop changes anything: the same column and the same place (the card keeps its neighbours).
 * `currentIndex` is the card's index among its column's other cards.
 */
export function isNoopDrop(fromColumn: number, currentIndex: number, target: DropTarget): boolean {
  return fromColumn === target.columnIndex && currentIndex === target.index;
}
