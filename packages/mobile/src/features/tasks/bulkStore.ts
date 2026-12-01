import { create } from 'zustand';

/**
 * Bulk mode (T-14): long-press a row, then select more, then act on all of them. Ephemeral UI state, one
 * store for the whole app because only one list is on screen in selection mode at a time.
 */
interface BulkStore {
  active: boolean;
  selected: ReadonlySet<string>;
  /** Start bulk mode with one row selected (the long-pressed one). */
  start: (id: string) => void;
  toggle: (id: string) => void;
  selectAll: (ids: readonly string[]) => void;
  /** Leave bulk mode and forget the selection. */
  exit: () => void;
}

export const useBulkStore = create<BulkStore>((set, get) => ({
  active: false,
  selected: new Set(),
  start: (id) => set({ active: true, selected: new Set([id]) }),
  toggle: (id) => {
    const next = new Set(get().selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // Deselecting the last row ends bulk mode.
    set({ selected: next, active: next.size > 0 });
  },
  selectAll: (ids) => set({ selected: new Set(ids), active: ids.length > 0 }),
  exit: () => set({ active: false, selected: new Set() }),
}));
