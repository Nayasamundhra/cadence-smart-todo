import { create } from 'zustand';
import { useWorkspaces } from '@/data/queries/hooks';
import { storage } from '@/services/storage';

const KEY = 'workspace.filter';

interface WorkspaceFilterStore {
  /** The workspace Browse (and All tasks, Search) is limited to, or null for All. */
  workspaceId: string | null;
  select: (id: string | null) => void;
}

/** The workspace switcher's choice (O-01), remembered between launches. */
export const useWorkspaceFilterStore = create<WorkspaceFilterStore>((set) => ({
  workspaceId: storage.getString(KEY) ?? null,
  select: (id) => {
    if (id === null) storage.remove(KEY);
    else storage.setString(KEY, id);
    set({ workspaceId: id });
  },
}));

/**
 * The active workspace id, or null for All. A stored id whose workspace was deleted or archived (on this or
 * another device) reads as All rather than as an empty screen.
 */
export function useActiveWorkspaceId(): string | null {
  const id = useWorkspaceFilterStore((s) => s.workspaceId);
  const workspaces = useWorkspaces();
  return id !== null && workspaces.some((w) => w.id === id && !w.archived_at) ? id : null;
}
