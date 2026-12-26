/**
 * The geometry of dragging a task in a project's list view (doc 03 screen 19: "drag tasks within and across
 * sections"), as pure functions so every rule is tested without a device. The board has its own (`boardDrag.ts`).
 *
 * Coordinates are in the list's scrolling content (0 is the top of the first row).
 */

/** What one line of the project list is. Same order and length as the list's entries. */
export type ListRowMeta =
  | { kind: 'section'; sectionId: string | null }
  | { kind: 'task'; sectionId: string | null; taskId: string }
  | { kind: 'other' };

export interface RowRect {
  y: number;
  height: number;
}

export interface ListDropTarget {
  sectionId: string | null;
  /** Where the task goes among the section's other visible tasks (the dragged one not counted). */
  index: number;
  /** Where to draw the landing line. */
  lineY: number;
}

/**
 * Where a task dropped with the finger at `y` lands: after the last row whose middle is above the finger. Being
 * past a section's header means the top of that section; above the first header still means its top. A collapsed
 * section shows no tasks, so a drop there goes to its end (`END`, clamped by `dropNeighbours`).
 */
export function listDropTarget(
  rows: readonly ListRowMeta[],
  rectOf: (index: number) => RowRect | undefined,
  y: number,
  draggedId: string,
  collapsed: (sectionId: string | null) => boolean,
): ListDropTarget | null {
  let target: ListDropTarget | null = null;
  let above = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.kind === 'other') continue;
    if (row.kind === 'task' && row.taskId === draggedId) continue;
    const rect = rectOf(i);
    if (!rect) continue;
    if (target !== null && rect.y + rect.height / 2 >= y) break;
    const lineY = rect.y + rect.height;
    if (row.kind === 'section') {
      above = 0;
      target = { sectionId: row.sectionId, index: collapsed(row.sectionId) ? END : 0, lineY };
    } else {
      above += 1;
      target = { sectionId: row.sectionId, index: above, lineY };
    }
  }
  return target;
}

/** Past the last task of a section, whatever its length. */
export const END = Number.MAX_SAFE_INTEGER;

/** The section and the place among the other tasks a task has now, to recognise a drop that changes nothing. */
export function listPlaceOf(
  rows: readonly ListRowMeta[],
  taskId: string,
): { sectionId: string | null; index: number } | null {
  let index = 0;
  for (const row of rows) {
    if (row.kind === 'section') index = 0;
    else if (row.kind === 'task') {
      if (row.taskId === taskId) return { sectionId: row.sectionId, index };
      index++;
    }
  }
  return null;
}
