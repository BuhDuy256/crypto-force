import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

export type SearchCursorRoute = 'history' | 'leaderboard' | 'notifications' | 'audit' | 'attempts';
export interface SearchCursorScope {
  route: SearchCursorRoute;
  userId: string;
  filter: Record<string, string | boolean | null>;
  revision: string | null;
}

function filterText(filter: Record<string, string | boolean | null>): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(filter).sort(([a], [b]) => a.localeCompare(b))),
  );
}

export function createSearchCursorCodec(secret: string): {
  encode(scope: SearchCursorScope, key: Array<string | number>): string;
  decode(cursor: string, scope: SearchCursorScope): Array<string | number> | null;
} {
  const signingKey = hkdfSync(
    'sha256',
    secret,
    Buffer.alloc(0),
    'crypto-force/search-cursor/v1',
    32,
  );
  const sign = (text: string) => createHmac('sha256', signingKey).update(text).digest();

  return {
    encode(scope, key) {
      const text = Buffer.from(JSON.stringify({ v: 1, ...scope, key })).toString('base64url');

      return `${text}.${sign(text).toString('base64url')}`;
    },
    decode(cursor, scope) {
      if (cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cursor)) return null;
      const [text, signature] = cursor.split('.');

      if (!text || !signature) return null;
      const received = Buffer.from(signature, 'base64url');
      const expected = sign(text);

      if (
        received.toString('base64url') !== signature ||
        received.length !== expected.length ||
        !timingSafeEqual(received, expected)
      )
        return null;

      try {
        const payload: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));

        if (typeof payload !== 'object' || payload === null) return null;

        if (
          !('v' in payload) ||
          payload.v !== 1 ||
          !('route' in payload) ||
          payload.route !== scope.route ||
          !('userId' in payload) ||
          payload.userId !== scope.userId ||
          !('revision' in payload) ||
          payload.revision !== scope.revision ||
          !('filter' in payload) ||
          typeof payload.filter !== 'object' ||
          payload.filter === null ||
          Array.isArray(payload.filter)
        )
          return null;
        const filter = payload.filter;

        if (
          !Object.values(filter).every(
            (value) => value === null || typeof value === 'string' || typeof value === 'boolean',
          )
        )
          return null;

        if (
          filterText(filter as Record<string, string | boolean | null>) !== filterText(scope.filter)
        )
          return null;

        if (
          !('key' in payload) ||
          !Array.isArray(payload.key) ||
          !payload.key.every(
            (value: unknown) =>
              typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)),
          )
        )
          return null;

        return payload.key as Array<string | number>;
      } catch {
        return null;
      }
    },
  };
}
