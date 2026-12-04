// SSRF-safe page fetcher for Strategy preview (`POST /api/strategies/preview` with
// `inputMode: "url"`). The fetcher accepts only public HTTP(S) URLs, resolves DNS before it
// connects, follows redirects itself and checks every hop again, and limits the body size and
// the total time. See `docs/architecture/23-security.md` (SE-40, SE-53) and ADR-019.
import { request as httpRequest, type IncomingMessage, type RequestOptions } from 'node:http';
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from 'node:https';

export type SafeUrlFetchErrorCode =
  'URL_NOT_PUBLIC' | 'PREVIEW_UNREADABLE_PAGE' | 'PREVIEW_TIMEOUT';

const ERROR_MESSAGES: Record<SafeUrlFetchErrorCode, string> = {
  URL_NOT_PUBLIC: 'The URL does not point to a public address.',
  PREVIEW_UNREADABLE_PAGE: 'The page cannot be read.',
  PREVIEW_TIMEOUT: 'The page took too long to answer.',
};

export class SafeUrlFetchError extends Error {
  readonly code: SafeUrlFetchErrorCode;

  constructor(code: SafeUrlFetchErrorCode, options?: ErrorOptions) {
    super(ERROR_MESSAGES[code], options);
    this.name = 'SafeUrlFetchError';
    this.code = code;
  }
}

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface SafeUrlResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  cancel?: () => void;
}

export interface SafeUrlRequest {
  url: URL;
  hostname: string;
  address: string;
  family: number;
  signal: AbortSignal;
}

export type SafeUrlFetch = (request: SafeUrlRequest) => Promise<SafeUrlResponse>;

export interface SafeUrlFetcherOptions {
  lookup: (hostname: string) => Promise<ResolvedAddress>;
  timeoutMs: number;
  maxRedirects: number;
  maxBytes: number;
  fetch?: SafeUrlFetch;
}

export interface SafeUrlFetcher {
  fetchText(url: string, signal?: AbortSignal): Promise<{ finalUrl: string; text: string }>;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function parseIpv4(address: string): [number, number, number, number] | null {
  const parts = address.split('.');

  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  const [first, second, third, fourth] = octets;

  if (first === undefined || second === undefined || third === undefined || fourth === undefined) {
    return null;
  }

  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;

  return [first, second, third, fourth];
}

function isPublicIpv4(address: string): boolean {
  const parsed = parseIpv4(address);

  if (parsed === null) return false;
  const [first, second, third] = parsed;

  if (first === 0 || first === 10 || first === 127) return false;

  if (first === 100 && second >= 64 && second <= 127) return false;

  if (first === 169 && second === 254) return false;

  if (first === 172 && second >= 16 && second <= 31) return false;

  if (first === 192 && second === 168) return false;

  if (first === 192 && second === 0 && (third === 0 || third === 2)) return false;

  if (first === 198 && (second === 18 || second === 19)) return false;

  if (first === 198 && second === 51 && third === 100) return false;

  if (first === 203 && second === 0 && third === 113) return false;

  if (first >= 224) return false;

  return true;
}

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function parseIpv6Groups(address: string): number[] | null {
  let value = stripBrackets(address.trim().toLowerCase());
  const zoneIndex = value.indexOf('%');

  if (zoneIndex !== -1) value = value.slice(0, zoneIndex);

  const lastColon = value.lastIndexOf(':');

  if (lastColon === -1) return null;
  const tail = value.slice(lastColon + 1);

  if (tail.includes('.')) {
    const ipv4 = parseIpv4(tail);

    if (ipv4 === null) return null;
    const [first, second, third, fourth] = ipv4;

    value = `${value.slice(0, lastColon + 1)}${((first << 8) | second).toString(16)}:${(
      (third << 8) |
      fourth
    ).toString(16)}`;
  }

  const halves = value.split('::');

  if (halves.length > 2) return null;
  const head = halves[0] === undefined || halves[0] === '' ? [] : halves[0].split(':');
  const tailGroups =
    halves.length === 2 && halves[1] !== undefined && halves[1] !== '' ? halves[1].split(':') : [];
  const groups = [...head, ...tailGroups];
  const missing = 8 - groups.length;

  if (halves.length === 1 && missing !== 0) return null;

  if (halves.length === 2 && missing < 1) return null;

  const numbers: number[] = [];

  for (const part of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    numbers.push(Number.parseInt(part, 16));
  }

  if (halves.length === 2) numbers.splice(head.length, 0, ...new Array<number>(missing).fill(0));

  return numbers;
}

function isPublicIpv6(address: string): boolean {
  const groups = parseIpv6Groups(address);

  if (groups === null) return false;
  const first = groups[0];

  if (first === undefined) return false;

  if (groups.every((group) => group === 0)) return false;

  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return false;

  if ((first & 0xfe00) === 0xfc00) return false;

  if ((first & 0xffc0) === 0xfe80) return false;

  if ((first & 0xff00) === 0xff00) return false;

  const embedded = groups[6];
  const low = groups[7];

  if (embedded === undefined || low === undefined) return false;

  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return isPublicIpv4(`${embedded >> 8}.${embedded & 0xff}.${low >> 8}.${low & 0xff}`);
  }

  if (groups.slice(0, 6).every((group) => group === 0)) {
    return isPublicIpv4(`${embedded >> 8}.${embedded & 0xff}.${low >> 8}.${low & 0xff}`);
  }

  return true;
}

export function isPublicIpAddress(ip: string): boolean {
  const address = ip.trim();

  if (address === '') return false;

  return address.includes(':') ? isPublicIpv6(address) : isPublicIpv4(address);
}

function parseLiteralAddress(hostname: string): ResolvedAddress | null {
  const address = stripBrackets(hostname);

  if (parseIpv4(address) !== null) return { address, family: 4 };

  if (parseIpv6Groups(address) !== null) return { address, family: 6 };

  return null;
}

function parseHttpUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch (error) {
    throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE', { cause: error });
  }

  return assertHttpUrl(url);
}

function assertHttpUrl(url: URL): URL {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SafeUrlFetchError('URL_NOT_PUBLIC');
  }

  return url;
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;

    return Array.isArray(value) ? value[0] : value;
  }

  return undefined;
}

function isReadableContentType(value: string | undefined): boolean {
  if (value === undefined) return false;
  const mime = value.split(';')[0]?.trim().toLowerCase();

  if (mime === undefined || mime === '') return false;

  return mime.startsWith('text/') || mime === 'application/xhtml+xml';
}

function createDefaultFetch(): SafeUrlFetch {
  return ({ url, hostname, address, signal }) =>
    new Promise<SafeUrlResponse>((resolve, reject) => {
      const secure = url.protocol === 'https:';
      const options: HttpsRequestOptions = {
        method: 'GET',
        host: address,
        port: url.port === '' ? (secure ? 443 : 80) : Number(url.port),
        path: `${url.pathname}${url.search}`,
        headers: {
          host: url.host,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'user-agent': 'CryptoForceStrategyPreview/1.0',
          connection: 'close',
        },
        signal,
      };

      if (secure) options.servername = hostname;

      const handleResponse = (incoming: IncomingMessage) => {
        resolve({
          status: incoming.statusCode ?? 0,
          headers: incoming.headers,
          body: incoming,
          cancel: () => {
            incoming.destroy();
          },
        });
      };
      const requestOptions: RequestOptions = options;
      const request = secure
        ? httpsRequest(options, handleResponse)
        : httpRequest(requestOptions, handleResponse);

      request.on('error', (error) => {
        reject(error);
      });
      request.end();
    });
}

export function createSafeUrlFetcher({
  lookup,
  timeoutMs,
  maxRedirects,
  maxBytes,
  fetch = createDefaultFetch(),
}: SafeUrlFetcherOptions): SafeUrlFetcher {
  async function run(
    initialUrl: URL,
    signal: AbortSignal,
  ): Promise<{ finalUrl: string; text: string }> {
    let current = initialUrl;
    let redirects = 0;

    for (;;) {
      assertHttpUrl(current);
      const resolved =
        parseLiteralAddress(current.hostname) ?? (await lookup(stripBrackets(current.hostname)));
      const address = stripBrackets(resolved.address);

      if (!isPublicIpAddress(address)) throw new SafeUrlFetchError('URL_NOT_PUBLIC');

      const response = await fetch({
        url: current,
        hostname: stripBrackets(current.hostname),
        address,
        family: resolved.family,
        signal,
      });

      if (REDIRECT_STATUSES.has(response.status)) {
        if (redirects >= maxRedirects) {
          response.cancel?.();
          throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
        }
        const location = headerValue(response.headers, 'location');

        response.cancel?.();

        if (location === undefined || location === '') {
          throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
        }

        try {
          current = new URL(location, current);
        } catch (error) {
          throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE', { cause: error });
        }
        redirects += 1;
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        response.cancel?.();
        throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
      }

      if (!isReadableContentType(headerValue(response.headers, 'content-type'))) {
        response.cancel?.();
        throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
      }
      const contentLength = headerValue(response.headers, 'content-length');

      if (contentLength !== undefined) {
        const length = Number(contentLength);

        if (Number.isFinite(length) && length > maxBytes) {
          response.cancel?.();
          throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
        }
      }

      const chunks: Uint8Array[] = [];
      let size = 0;

      for await (const chunk of response.body) {
        size += chunk.byteLength;

        if (size > maxBytes) {
          response.cancel?.();
          throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE');
        }
        chunks.push(chunk);
      }

      return { finalUrl: current.toString(), text: Buffer.concat(chunks).toString('utf8') };
    }
  }

  return {
    async fetchText(url, signal) {
      const initialUrl = parseHttpUrl(url);
      const controller = new AbortController();
      const abort = () => {
        controller.abort();
      };

      if (signal !== undefined) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener('abort', abort, { once: true });
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          controller.abort();
          reject(new SafeUrlFetchError('PREVIEW_TIMEOUT'));
        }, timeoutMs);
      });

      try {
        return await Promise.race([run(initialUrl, controller.signal), deadline]);
      } catch (error) {
        if (error instanceof SafeUrlFetchError) throw error;

        if (controller.signal.aborted)
          throw new SafeUrlFetchError('PREVIEW_TIMEOUT', { cause: error });
        throw new SafeUrlFetchError('PREVIEW_UNREADABLE_PAGE', { cause: error });
      } finally {
        if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}
