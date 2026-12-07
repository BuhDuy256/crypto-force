import { backtestWsServerEventSchema, type BacktestWsServerEvent } from '@crypto-force/shared';

export function createBacktestWsClient({
  url,
  onEvent,
  onReconnect,
  onSessionExpired,
  onConnectionLimit,
}: {
  url: string;
  onEvent: (event: BacktestWsServerEvent) => void;
  onReconnect: () => void;
  onSessionExpired: () => void;
  onConnectionLimit: () => void;
}) {
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let reconnecting = false;

  function scheduleReconnect() {
    if (stopped || retry !== undefined) return;
    reconnecting = true;
    retry = setTimeout(() => {
      retry = undefined;
      connect();
    }, 1000);
  }

  function connect() {
    if (stopped || socket !== undefined) return;
    let current: WebSocket;

    try {
      current = new WebSocket(url);
    } catch {
      scheduleReconnect();

      return;
    }
    socket = current;
    current.addEventListener('open', () => {
      if (stopped || socket !== current) return;

      if (reconnecting) onReconnect();
      reconnecting = false;
    });
    current.addEventListener('message', (message) => {
      if (stopped || socket !== current || typeof message.data !== 'string') return;
      let value: unknown;

      try {
        value = JSON.parse(message.data);
      } catch {
        return;
      }
      const parsed = backtestWsServerEventSchema.safeParse(value);

      if (parsed.success) onEvent(parsed.data);
    });
    current.addEventListener('close', ({ code }) => {
      if (stopped || socket !== current) return;
      socket = undefined;

      if (code === 4401 || code === 4429 || code === 1000) {
        stopped = true;

        if (code === 4401) onSessionExpired();

        if (code === 4429) onConnectionLimit();

        return;
      }
      scheduleReconnect();
    });
  }

  return {
    connect,
    close() {
      stopped = true;

      if (retry !== undefined) clearTimeout(retry);
      retry = undefined;

      if (
        socket &&
        (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)
      )
        socket.close(1000);
      socket = undefined;
    },
  };
}
