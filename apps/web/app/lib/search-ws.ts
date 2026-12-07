import { searchWsServerEventSchema, type SearchWsServerEvent } from '@crypto-force/shared';

export function createSearchWs(options: {
  onEvent: (event: SearchWsServerEvent) => void;
  onState: (state: 'open' | 'closed' | 'unauthenticated' | 'limited') => void;
}): { close(): void } {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function schedule() {
    if (stopped || retry !== undefined) return;
    retry = setTimeout(() => {
      retry = undefined;
      connect();
    }, 1000);
  }

  function connect() {
    if (stopped) return;
    let current: WebSocket;

    try {
      const url = new URL('/api/search/ws', window.location.href);

      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      current = new WebSocket(url);
    } catch {
      options.onState('closed');
      schedule();

      return;
    }
    socket = current;
    current.addEventListener('open', () => {
      if (!stopped && socket === current) options.onState('open');
    });
    current.addEventListener('message', ({ data }) => {
      if (stopped || socket !== current || typeof data !== 'string') return;
      let value: unknown;

      try {
        value = JSON.parse(data);
      } catch {
        return;
      }
      const parsed = searchWsServerEventSchema.safeParse(value);

      if (parsed.success) options.onEvent(parsed.data);
    });
    current.addEventListener('close', ({ code }) => {
      if (stopped || socket !== current) return;
      socket = undefined;

      if (code === 4401 || code === 4429 || code === 1000) {
        stopped = true;
        options.onState(code === 4401 ? 'unauthenticated' : code === 4429 ? 'limited' : 'closed');

        return;
      }
      options.onState('closed');
      schedule();
    });
  }

  connect();

  return {
    close() {
      stopped = true;

      if (retry !== undefined) clearTimeout(retry);

      if (
        socket &&
        (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)
      )
        socket.close(1000);
      socket = undefined;
    },
  };
}
