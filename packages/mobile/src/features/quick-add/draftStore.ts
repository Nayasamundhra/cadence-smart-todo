import { create } from 'zustand';
import type { DateString } from '@cadence/shared';
import type { DateTimeValue } from '@/components/domain/DateTimePickerSheet';

/**
 * The draft handed from the quick-add sheet to the full task form when the user taps "expand" (doc 03
 * screen 14: "expand icon opens the full form with the current draft"). Ephemeral UI state only (doc 04
 * 4.4: drafts live in Zustand), never persisted and never synced.
 */
export interface FormDraft {
  title: string;
  notes: string;
  priority: 0 | 1 | 2 | 3 | 4;
  projectId: string | null;
  sectionId: string | null;
  dateTime: DateTimeValue;
  /** Tag ids, already created. */
  tagIds: string[];
  plannedDate: DateString | null;
  goalId: string | null;
}

interface DraftStore {
  draft: FormDraft | null;
  setDraft: (draft: FormDraft) => void;
  /** Read once and clear, so a later "new task" starts empty. */
  takeDraft: () => FormDraft | null;
  clear: () => void;
}

export const useFormDraftStore = create<DraftStore>((set, get) => ({
  draft: null,
  setDraft: (draft) => set({ draft }),
  takeDraft: () => {
    const draft = get().draft;
    set({ draft: null });
    return draft;
  },
  clear: () => set({ draft: null }),
}));
