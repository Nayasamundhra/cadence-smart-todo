import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { useFormDraftStore } from './draftStore';
import { QuickAddSheet } from './QuickAddSheet';
import type { QuickAddContext } from './quickAddState';

interface QuickAddApi {
  /** Open the capture sheet from any screen. `context` pre-fills the destination or the day. */
  open: (context?: QuickAddContext) => void;
}

const Ctx = createContext<QuickAddApi | null>(null);

/** Hosts the one quick-add sheet for the whole app, so every screen's + button opens the same thing. */
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const setDraft = useFormDraftStore((s) => s.setDraft);
  const [state, setState] = useState<{ visible: boolean; context: QuickAddContext }>({
    visible: false,
    context: {},
  });

  const open = useCallback(
    (context: QuickAddContext = {}) => setState({ visible: true, context }),
    [],
  );
  const api = useMemo(() => ({ open }), [open]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <QuickAddSheet
        visible={state.visible}
        context={state.context}
        onClose={() => setState((s) => ({ ...s, visible: false }))}
        onExpand={(draft) => {
          setDraft(draft);
          router.push('/task/new');
        }}
      />
    </Ctx.Provider>
  );
}

export function useQuickAdd(): QuickAddApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useQuickAdd must be used inside <QuickAddProvider>');
  return api;
}
