/**
 * Faults changed paths, keys, response parsing, and structured errors.
 * Checks Search HTTP paths, credentials, errors, and response validation.
 * Uses an isolated fetch boundary in Vitest. No server is required.
 * Run the Web test command with this file path.
 * Expected paths and fields follow the Search HTTP contract.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { getSearchDetail, startSearch, SearchRequestError } from '../../app/api/discovery';
import { searchBundle } from '../support/search-fixtures';
afterEach(() => vi.unstubAllGlobals());
it('reads a shared detail bundle with same-origin credentials', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(searchBundle('10'))));

  vi.stubGlobal('fetch', fetch);
  expect(
    (
      await getSearchDetail('00000000-0000-4000-8000-000000000001', {
        sort: 'score',
        limit: 25,
        candidateId: null,
      })
    ).session.eventRevision,
  ).toBe('10');
  expect(fetch).toHaveBeenCalledWith(
    '/api/search/sessions/00000000-0000-4000-8000-000000000001?sort=score&limit=25',
    expect.objectContaining({ credentials: 'same-origin' }),
  );
});
it('rejects malformed successful responses', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
  await expect(
    getSearchDetail('00000000-0000-4000-8000-000000000001', {
      sort: 'score',
      limit: 25,
      candidateId: null,
    }),
  ).rejects.toThrow();
});
it('preserves the operation key and exact body after a network failure', async () => {
  const bundle = searchBundle('1');
  const input = {
    configuration: bundle.session.configuration,
    evaluation: bundle.session.evaluation,
    preflightDigest: 'digest',
  };
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Offline.'))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          session: bundle.session,
          operationKey: '00000000-0000-4000-8000-000000000009',
          replayed: true,
        }),
      ),
    );

  vi.stubGlobal('fetch', fetch);
  await expect(startSearch(input, '00000000-0000-4000-8000-000000000009')).rejects.toThrow(
    'Offline.',
  );
  await startSearch(input, '00000000-0000-4000-8000-000000000009');
  expect(fetch.mock.calls[0]).toEqual(fetch.mock.calls[1]);
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/search/sessions',
    expect.objectContaining({
      headers: expect.objectContaining({
        'idempotency-key': '00000000-0000-4000-8000-000000000009',
      }) as unknown,
      body: JSON.stringify(input),
    }),
  );
});
it('retains structured Search error fields', async () => {
  const body = { error: { code: 'RATE_LIMITED', message: 'Wait.', retryAfterSeconds: 5 } };

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 429 })),
  );
  const error: unknown = await getSearchDetail('00000000-0000-4000-8000-000000000001', {
    sort: 'score',
    limit: 25,
    candidateId: null,
  }).catch((value: unknown) => value);

  expect(error).toBeInstanceOf(SearchRequestError);
  expect(error).toMatchObject({ status: 429, body });
});
it('shows the existing Library name and quota errors from Save', async () => {
  const { saveSearchCandidate } = await import('../../app/api/discovery');

  for (const code of ['STRATEGY_NAME_TAKEN', 'LIBRARY_LIMIT_REACHED']) {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error: { code, message: 'Library rejected this save.' } }),
            { status: 409 },
          ),
        ),
    );
    await expect(
      saveSearchCandidate(
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000004',
        'RSI',
      ),
    ).rejects.toThrow('Library rejected this save.');
  }
});
