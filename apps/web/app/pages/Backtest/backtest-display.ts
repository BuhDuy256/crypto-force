const TECHNICAL_MESSAGE_PATTERN =
  /(?:\n\s*at\s|\b(?:TypeError|ReferenceError|SyntaxError|RangeError|Error):|\b(?:ECONNREFUSED|ETIMEDOUT|ENOTFOUND|SQLSTATE|ERR_[A-Z0-9_]+|PG_[A-Z0-9_]+)\b|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[a-z]+_[a-z]+\b)/;

function readErrorMeta(error: unknown): { code: string | null; status: number | null } {
  if (typeof error !== 'object' || error === null) return { code: null, status: null };
  const candidate = error as { code?: unknown; status?: unknown };

  return {
    code: typeof candidate.code === 'string' ? candidate.code : null,
    status: typeof candidate.status === 'number' ? candidate.status : null,
  };
}

/**
 * Maps an API or runtime error to a user-facing message without leaking raw `error.message`.
 */
export function formatBacktestError(error: unknown, fallback: string): string {
  const { code, status } = readErrorMeta(error);

  if (code === 'BACKTEST_ALREADY_RUNNING' || status === 409) {
    return 'Another backtest is already running.';
  }

  if (code === 'BACKTEST_NOT_FOUND' || status === 404) {
    return 'This backtest run could not be found.';
  }

  if (status === 401 || status === 403) {
    return 'Your session expired. Sign in again and retry.';
  }

  if (status === 400) {
    return 'Check the backtest settings and try again.';
  }

  if (status === 429) {
    return 'Too many requests. Wait a moment and try again.';
  }

  if (code === 'INVALID_RESPONSE') {
    return 'Received an unexpected response from the server. Try again.';
  }

  return fallback;
}

/**
 * Returns a safe, human-readable failure reason and falls back when the text looks technical.
 */
export function formatBacktestFailureReason(
  reason: string | null | undefined,
  fallback: string,
): string {
  if (reason === null || reason === undefined) return fallback;
  const trimmed = reason.trim();

  if (trimmed === '' || TECHNICAL_MESSAGE_PATTERN.test(trimmed)) return fallback;

  return trimmed;
}

/**
 * Formats an ISO timestamp for display; returns `'Unavailable'` instead of raw text when invalid.
 */
export function formatBacktestTimestamp(value: string | null): string {
  if (value === null) return '';
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return 'Unavailable';

  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
