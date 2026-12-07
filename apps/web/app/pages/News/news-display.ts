import type { NewsEventType, NewsSentimentLabel, NewsSourceType } from '@crypto-force/shared';

const SENTIMENT_LABELS: Record<NewsSentimentLabel, string> = {
  positive: 'Positive',
  neutral: 'Neutral',
  negative: 'Negative',
};

const EVENT_TYPE_LABELS: Record<NewsEventType, string> = {
  etf_fund_flow: 'ETF / fund flow',
  market_trend: 'Market trend',
  protocol_upgrade: 'Protocol upgrade',
  regulation: 'Regulation',
  partnership: 'Partnership',
  security_incident: 'Security incident',
  macro: 'Macro',
  other: 'Other',
};

const SOURCE_TYPE_LABELS: Record<NewsSourceType, string> = {
  rss: 'RSS',
  json_api: 'JSON API',
  website: 'Website',
  html: 'HTML',
};

function readErrorMeta(error: unknown): { code: string | null; status: number | null } {
  if (typeof error !== 'object' || error === null) return { code: null, status: null };
  const candidate = error as { code?: unknown; status?: unknown };

  return {
    code: typeof candidate.code === 'string' ? candidate.code : null,
    status: typeof candidate.status === 'number' ? candidate.status : null,
  };
}

function isSameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** Formats an ISO timestamp as `HH:MM`, or `'Unavailable'` when invalid. */
export function formatNewsTime(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return 'Unavailable';

  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Formats an ISO timestamp for article detail headers without exposing raw ISO text. */
export function formatNewsPublishedLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return 'Unavailable';

  if (isSameLocalDay(date, now)) {
    return `Today, ${formatNewsTime(iso)}`;
  }

  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Formats a sentiment score on `-1` to `+1` with an explicit sign and Unicode minus. */
export function formatSentimentScore(score: number): string {
  if (!Number.isFinite(score)) return '\u2014';
  const rounded = Math.round(score * 100) / 100;

  if (rounded === 0) return '0.00';

  if (rounded > 0) return `+${rounded.toFixed(2)}`;

  return `\u2212${Math.abs(rounded).toFixed(2)}`;
}

/** Maps a sentiment label or pending `null` state to display text. */
export function formatSentimentLabel(label: NewsSentimentLabel | null): string {
  if (label === null) return 'Pending';

  return SENTIMENT_LABELS[label];
}

/** Maps a `NewsEventType` enum value or `null` to display text. */
export function formatEventTypeLabel(eventType: NewsEventType | null): string {
  if (eventType === null) return '\u2014';

  return EVENT_TYPE_LABELS[eventType];
}

/** Maps a `NewsSourceType` enum value to display text. */
export function formatSourceTypeLabel(sourceType: NewsSourceType): string {
  return SOURCE_TYPE_LABELS[sourceType];
}

/** Maps an API or runtime error to a user-safe message without leaking technical details. */
export function formatNewsError(error: unknown, fallback: string): string {
  const { code, status } = readErrorMeta(error);

  if (code === 'NEWS_QUEUE_UNAVAILABLE' || status === 503) {
    return 'News crawl service is temporarily unavailable. Try again shortly.';
  }

  if (code === 'NEWS_ARTICLE_NOT_FOUND') {
    return 'This news article could not be found.';
  }

  if (code === 'NEWS_SOURCE_NOT_FOUND') {
    return 'This news source could not be found.';
  }

  if (status === 401 || status === 403) {
    return 'Your session expired. Sign in again and retry.';
  }

  if (status === 400) {
    return 'Check the news settings and try again.';
  }

  if (status === 429) {
    return 'Too many requests. Wait a moment and try again.';
  }

  if (code === 'INVALID_RESPONSE') {
    return 'Received an unexpected response from the server. Try again.';
  }

  return fallback;
}
