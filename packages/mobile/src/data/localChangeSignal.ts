/** "A local write was committed." Repositories fire it; the sync engine listens and schedules a push. */
export interface LocalChangeSignal {
  emit(): void;
  subscribe(listener: () => void): () => void;
}

export function createLocalChangeSignal(): LocalChangeSignal {
  const listeners = new Set<() => void>();
  return {
    emit: () => {
      for (const l of [...listeners]) l();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
