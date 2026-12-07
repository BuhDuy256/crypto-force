// Checks News display formatting and error sanitization helpers.
// Environment: pure Node/Vitest unit run with fixed clock inputs and structured error objects (no mocks or I/O).
// Run: pnpm --filter @crypto-force/web exec vitest run test/pages/News/news-display.test.ts.
// Expected results: readable labels for sentiment, event types, source types, Unicode minus scores,
// formatted same-day and prior-day timestamps without raw ISO text, and user-safe error messages.
import { describe, expect, it } from 'vitest';
import {
  formatEventTypeLabel,
  formatNewsError,
  formatNewsPublishedLabel,
  formatNewsTime,
  formatSentimentLabel,
  formatSentimentScore,
  formatSourceTypeLabel,
} from '~/pages/News/news-display';

function apiError(
  code: string,
  message: string,
  status: number,
): Error & {
  code: string;
  status: number;
} {
  return Object.assign(new Error(message), { code, status });
}

describe('formatSentimentScore', () => {
  it('formats positive, negative, and zero sentiment scores', () => {
    expect(formatSentimentScore(0.72)).toBe('+0.72');
    expect(formatSentimentScore(-0.58)).toBe('\u22120.58');
    expect(formatSentimentScore(0)).toBe('0.00');
    expect(formatSentimentScore(-0)).toBe('0.00');
  });
});

describe('formatSentimentLabel', () => {
  it('maps sentiment labels and null pending state', () => {
    expect(formatSentimentLabel('positive')).toBe('Positive');
    expect(formatSentimentLabel('neutral')).toBe('Neutral');
    expect(formatSentimentLabel('negative')).toBe('Negative');
    expect(formatSentimentLabel(null)).toBe('Pending');
  });
});

describe('formatEventTypeLabel', () => {
  it('maps all 8 NewsEventType values to readable labels', () => {
    expect(formatEventTypeLabel('etf_fund_flow')).toBe('ETF / fund flow');
    expect(formatEventTypeLabel('market_trend')).toBe('Market trend');
    expect(formatEventTypeLabel('protocol_upgrade')).toBe('Protocol upgrade');
    expect(formatEventTypeLabel('regulation')).toBe('Regulation');
    expect(formatEventTypeLabel('partnership')).toBe('Partnership');
    expect(formatEventTypeLabel('security_incident')).toBe('Security incident');
    expect(formatEventTypeLabel('macro')).toBe('Macro');
    expect(formatEventTypeLabel('other')).toBe('Other');
    expect(formatEventTypeLabel(null)).toBe('\u2014');
  });
});

describe('formatSourceTypeLabel', () => {
  it('maps all NewsSourceType values to readable labels', () => {
    expect(formatSourceTypeLabel('rss')).toBe('RSS');
    expect(formatSourceTypeLabel('json_api')).toBe('JSON API');
    expect(formatSourceTypeLabel('website')).toBe('Website');
    expect(formatSourceTypeLabel('html')).toBe('HTML');
  });
});

describe('formatNewsTime and formatNewsPublishedLabel', () => {
  it('formats same-day and prior-day ISO timestamps and hides invalid raw strings', () => {
    const fixedNow = new Date(2025, 4, 18, 12, 0, 0);
    const sameDayIso = new Date(2025, 4, 18, 10, 40, 0).toISOString();
    const priorDayIso = new Date(2025, 4, 17, 9, 15, 0).toISOString();

    expect(formatNewsTime(sameDayIso)).toBe('10:40');
    expect(formatNewsTime('not-a-timestamp')).toBe('Unavailable');

    expect(formatNewsPublishedLabel(sameDayIso, fixedNow)).toBe('Today, 10:40');
    expect(formatNewsPublishedLabel(priorDayIso, fixedNow)).toBe('17 May 2025, 09:15');
    expect(formatNewsPublishedLabel('2025-99-99T99:99:99Z', fixedNow)).toBe('Unavailable');
  });
});

describe('formatNewsError', () => {
  it('sanitizes internal errors without leaking stack or technical text', () => {
    const internalResult = formatNewsError(
      new Error('ECONNREFUSED 127.0.0.1:6379'),
      'Could not load news articles. Try again.',
    );

    expect(internalResult).toBe('Could not load news articles. Try again.');
    expect(internalResult).not.toContain('ECONNREFUSED');
    expect(internalResult).not.toContain('6379');

    const queueResult = formatNewsError(
      apiError('NEWS_QUEUE_UNAVAILABLE', 'Queue down', 503),
      'Could not start crawl.',
    );

    expect(queueResult).toBe('News crawl service is temporarily unavailable. Try again shortly.');
    expect(queueResult).not.toContain('Queue down');

    expect(
      formatNewsError(apiError('NEWS_ARTICLE_NOT_FOUND', 'Row id=abc missing', 404), 'Fallback.'),
    ).toBe('This news article could not be found.');

    expect(
      formatNewsError(
        apiError('INVALID_RESPONSE', 'ZodError at items[0].publishedAt', 200),
        'Fallback.',
      ),
    ).toBe('Received an unexpected response from the server. Try again.');

    expect(formatNewsError(apiError('UNAUTHENTICATED', 'Missing cookie', 401), 'Fallback.')).toBe(
      'Your session expired. Sign in again and retry.',
    );
  });
});
