// Behaviour of the SSRF-safe page fetcher used by Strategy preview: only public HTTP(S)
// addresses are read, every redirect hop is checked again, and the body stays inside the
// timeout and size limits. The tests inject `lookup` and `fetch` so no test opens a socket
// to the internet.
//
// How these tests run: `pnpm --filter @crypto-force/api test -- test/strategy-backtest/safe-url-fetcher.test.ts`.
// Expected values come from
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-24-ssrf-fetcher-and-candle-loader.md`
// and `docs/architecture/23-security.md` (SE-40, SE-53; ADR-019). Mutation evidence is in
// `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-24-ssrf-fetcher-and-candle-loader.md`.
import { Readable } from 'node:stream';
import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  createSafeUrlFetcher,
  isPublicIpAddress,
  type SafeUrlFetch,
  type SafeUrlRequest,
  type SafeUrlResponse,
} from '../../src/providers/strategy/safe-url-fetcher';

const MAX_BYTES = 2 * 1024 * 1024;
const PUBLIC_ADDRESS = '93.184.216.34';

interface FakeResponse extends SafeUrlResponse {
  cancel: Mock<() => void>;
}

const publicLookup = () => Promise.resolve({ address: PUBLIC_ADDRESS, family: 4 });

function textBody(text: string): AsyncIterable<Uint8Array> {
  return Readable.from([Buffer.from(text)]);
}

function chunkBody(...chunks: Uint8Array[]): AsyncIterable<Uint8Array> {
  return Readable.from(chunks);
}

function response({
  status = 200,
  headers = {},
  body,
}: {
  status?: number;
  headers?: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
}): FakeResponse {
  return { status, headers, body, cancel: vi.fn<() => void>() };
}

function redirect(location: string): FakeResponse {
  return response({ status: 302, headers: { location }, body: textBody('') });
}

function createFetcher(fetch: SafeUrlFetch, timeoutMs = 1_000) {
  return createSafeUrlFetcher({
    lookup: publicLookup,
    timeoutMs,
    maxRedirects: 5,
    maxBytes: MAX_BYTES,
    fetch,
  });
}

describe('safe URL fetcher', () => {
  it('rejects a loopback URL before opening a connection', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() =>
      Promise.resolve(response({ body: textBody('loopback') })),
    );
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://127.0.0.1/test')).rejects.toMatchObject({
      code: 'URL_NOT_PUBLIC',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a public hostname that resolves to a private address', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() =>
      Promise.resolve(response({ body: textBody('private') })),
    );
    const fetcher = createSafeUrlFetcher({
      lookup: () => Promise.resolve({ address: '10.0.0.5', family: 4 }),
      timeoutMs: 1_000,
      maxRedirects: 5,
      maxBytes: MAX_BYTES,
      fetch,
    });

    await expect(fetcher.fetchText('http://intranet.example/')).rejects.toMatchObject({
      code: 'URL_NOT_PUBLIC',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a redirect to the link-local metadata service and cancels the response', async () => {
    let refused: FakeResponse | undefined;
    const fetch = vi.fn<SafeUrlFetch>(({ url }) => {
      if (url.hostname !== 'example.com') {
        return Promise.resolve(response({ body: textBody('metadata') }));
      }
      refused = redirect('http://169.254.169.254/latest/meta-data/');
      return Promise.resolve(refused);
    });
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://example.com/article')).rejects.toMatchObject({
      code: 'URL_NOT_PUBLIC',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(refused?.cancel).toHaveBeenCalledTimes(1);
  });

  it('rejects a redirect chain with more than five hops', async () => {
    const fetch = vi.fn<SafeUrlFetch>(({ url }) =>
      Promise.resolve(redirect(`http://example.com/${Number(url.pathname.slice(1)) + 1}`)),
    );
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://example.com/0')).rejects.toMatchObject({
      code: 'PREVIEW_UNREADABLE_PAGE',
    });
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('rejects a scheme other than HTTP or HTTPS', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() => Promise.resolve(response({ body: textBody('file') })));
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('file:///etc/passwd')).rejects.toMatchObject({
      code: 'URL_NOT_PUBLIC',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('follows a redirect and returns the final URL and body text', async () => {
    const requests: SafeUrlRequest[] = [];
    const fetch = vi.fn<SafeUrlFetch>((request) => {
      requests.push(request);
      return Promise.resolve(
        request.url.pathname === '/article'
          ? redirect('/article/final')
          : response({
              headers: { 'content-type': 'text/plain' },
              body: textBody('hello world'),
            }),
      );
    });
    const fetcher = createFetcher(fetch);

    const result = await fetcher.fetchText('http://example.com/article?ref=1');

    expect(result).toEqual({
      finalUrl: 'http://example.com/article/final',
      text: 'hello world',
    });
    expect(requests[0]?.url.href).toBe('http://example.com/article?ref=1');
    expect(requests[0]?.hostname).toBe('example.com');
    expect(requests[0]?.address).toBe(PUBLIC_ADDRESS);
    expect(requests[0]?.family).toBe(4);
  });

  it('rejects a response that is not text', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() =>
      Promise.resolve(
        response({
          headers: { 'content-type': 'application/octet-stream' },
          body: chunkBody(new Uint8Array([1, 2, 3])),
        }),
      ),
    );
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://example.com/file.bin')).rejects.toMatchObject({
      code: 'PREVIEW_UNREADABLE_PAGE',
    });
  });

  it('rejects a declared body above two megabytes before reading it', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() =>
      Promise.resolve(
        response({
          headers: { 'content-type': 'text/html', 'content-length': '2097153' },
          body: textBody('small body'),
        }),
      ),
    );
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://example.com/declared-huge')).rejects.toMatchObject({
      code: 'PREVIEW_UNREADABLE_PAGE',
    });
  });

  it('rejects a text body above two megabytes', async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    const fetch = vi.fn<SafeUrlFetch>(() =>
      Promise.resolve(
        response({
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: chunkBody(megabyte, megabyte, new Uint8Array(1)),
        }),
      ),
    );
    const fetcher = createFetcher(fetch);

    await expect(fetcher.fetchText('http://example.com/huge')).rejects.toMatchObject({
      code: 'PREVIEW_UNREADABLE_PAGE',
    });
  });

  it('rejects a response that exceeds the timeout', async () => {
    const fetch = vi.fn<SafeUrlFetch>(() => new Promise<SafeUrlResponse>(() => undefined));
    const fetcher = createFetcher(fetch, 20);

    await expect(fetcher.fetchText('http://example.com/slow')).rejects.toMatchObject({
      code: 'PREVIEW_TIMEOUT',
    });
  });
});

describe('public IP classification', () => {
  it.each([
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.16.0.1', false],
    ['172.31.255.255', false],
    ['172.32.0.1', true],
    ['192.168.1.1', false],
    ['192.169.0.1', true],
    ['169.254.169.254', false],
    ['100.64.0.1', false],
    ['100.127.255.255', false],
    ['100.128.0.1', true],
    ['0.0.0.0', false],
    ['224.0.0.1', false],
    ['255.255.255.255', false],
    ['8.8.8.8', true],
    ['93.184.216.34', true],
    ['::1', false],
    ['::', false],
    ['fc00::1', false],
    ['fd12:3456::1', false],
    ['fe80::1', false],
    ['ff02::1', false],
    ['::ffff:127.0.0.1', false],
    ['::ffff:8.8.8.8', true],
    ['2001:4860:4860::8888', true],
  ])('classifies %s as public=%s', (address, expected) => {
    expect(isPublicIpAddress(address)).toBe(expected);
  });
});
