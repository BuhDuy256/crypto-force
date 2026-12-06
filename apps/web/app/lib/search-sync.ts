import type { SearchDetailResponse } from '@crypto-force/shared';

export interface SearchSync {
  hint(sessionId: string, eventRevision: string): void;
  refresh(): Promise<void>;
  select(sessionId: string | null): void;
  dispose(): void;
}
export function createSearchSync(options: {
  read: (id: string | null, signal: AbortSignal) => Promise<SearchDetailResponse | null>;
  apply: (bundle: SearchDetailResponse | null) => void;
  onState: (state: 'syncing' | 'ready' | 'stale') => void;
}): SearchSync {
  let id: string | null = null;
  let displayedId: string | null = null;
  let generation = 0;
  let revision: bigint | null = null;
  let hintVersion = 0;
  let state: 'syncing' | 'ready' | 'stale' = 'syncing';
  let disposed = false;
  let controller: AbortController | null = null;
  let pending: Promise<void> | null = null;
  const hints = new Map<string, bigint>();

  function setState(next: 'syncing' | 'ready' | 'stale') {
    state = next;
    options.onState(next);
  }

  async function read(current: number) {
    if (state !== 'ready') setState('syncing');

    try {
      let observedHint: number;

      do {
        observedHint = hintVersion;
        controller = new AbortController();
        const bundle = await options.read(id, controller.signal);

        if (disposed || current !== generation) return;

        if (bundle?.session.id !== displayedId) {
          displayedId = bundle?.session.id ?? null;
          revision = null;
        }
        const next = bundle === null ? null : BigInt(bundle.session.eventRevision);

        if (next === null || revision === null || next >= revision) {
          options.apply(bundle);
          revision = next;
        }
      } while (
        hintVersion > observedHint ||
        (displayedId !== null && (hints.get(displayedId) ?? 0n) > (revision ?? -1n))
      );
      setState('ready');
    } catch {
      if (!disposed && current === generation) setState('stale');
    }
  }

  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();

    if (pending) return pending;
    const current = generation;

    pending = read(current).finally(() => {
      if (current === generation) pending = null;
    });

    return pending;
  }

  return {
    refresh,
    select(value) {
      generation += 1;
      controller?.abort();
      pending = null;
      id = value;
      displayedId = null;
      revision = null;
      state = 'syncing';
    },
    hint(sessionId, value) {
      const next = BigInt(value);

      if (next <= (hints.get(sessionId) ?? -1n)) return;
      hints.set(sessionId, next);

      if (
        (id === null || sessionId === id) &&
        (sessionId !== displayedId || next > (revision ?? -1n))
      ) {
        hintVersion += 1;
        queueMicrotask(() => {
          void refresh();
        });
      }
    },
    dispose() {
      disposed = true;
      generation += 1;
      controller?.abort();
      hints.clear();
    },
  };
}
