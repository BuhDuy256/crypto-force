// Checks Backtest error, failure-reason, and timestamp display sanitization helpers.
// Environment: pure Node/Vitest unit run with real BacktestApiError instances (no mocks or I/O).
// Run: pnpm --filter @crypto-force/web exec vitest run test/pages/Backtest/backtest-display.test.ts.
// Expected results: user-facing copy rules preventing raw error.message, technical failureReason,
// UUID, camelCase, and raw ISO timestamps from leaking into Backtest UI.
import { describe, expect, it } from 'vitest';
import { BacktestApiError } from '~/api/backtest';
import {
  formatBacktestError,
  formatBacktestFailureReason,
  formatBacktestTimestamp,
} from '~/pages/Backtest/backtest-display';

describe('formatBacktestError', () => {
  it('maps known BacktestApiError codes without exposing raw error.message', () => {
    expect(
      formatBacktestError(
        new BacktestApiError('BACKTEST_NOT_FOUND', 'SQL row run_id=abc missing', 404),
        'Fallback message.',
      ),
    ).toBe('This backtest run could not be found.');

    expect(
      formatBacktestError(
        new BacktestApiError('INVALID_RESPONSE', 'ZodError at candleRange.firstTimeSec', 200),
        'Fallback message.',
      ),
    ).toBe('Received an unexpected response from the server. Try again.');
  });

  it('returns the fallback for unknown errors instead of leaking error.message', () => {
    expect(
      formatBacktestError(
        new Error('TypeError: Cannot read properties of undefined (reading id)'),
        'Could not load this run.',
      ),
    ).toBe('Could not load this run.');

    expect(
      formatBacktestError(
        new BacktestApiError('INTERNAL_ERROR', 'connect ECONNREFUSED 127.0.0.1:5432', 500),
        'Could not start the backtest.',
      ),
    ).toBe('Could not start the backtest.');
  });
});

describe('formatBacktestFailureReason', () => {
  it('keeps clean user-facing reasons', () => {
    const reason =
      'Binance has no SOLUSDT candles before 11 Aug 2020, when the pair was listed. Pick a start date on or after that day.';

    expect(formatBacktestFailureReason(reason, 'The run failed.')).toBe(reason);
  });

  it('falls back when the failure reason contains technical details', () => {
    expect(
      formatBacktestFailureReason('TypeError: candleRange is undefined', 'The run failed.'),
    ).toBe('The run failed.');

    expect(
      formatBacktestFailureReason(
        'Worker failed for 550e8400-e29b-41d4-a716-446655440000 at 2025-05-19T16:30:00.000Z',
        'The run failed.',
      ),
    ).toBe('The run failed.');

    expect(formatBacktestFailureReason(null, 'The run failed.')).toBe('The run failed.');
  });
});

describe('formatBacktestTimestamp', () => {
  it('formats valid ISO timestamps and hides invalid raw strings', () => {
    expect(formatBacktestTimestamp('2025-05-19T16:30:00.000Z')).toMatch(
      /^\d{2}\sMay\s2025,\s\d{2}:\d{2}$/,
    );
    expect(formatBacktestTimestamp('2025-99-99T99:99:99Z')).toBe('Unavailable');
    expect(formatBacktestTimestamp(null)).toBe('');
  });
});
