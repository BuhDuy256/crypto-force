import { createHash } from 'node:crypto';
import type { NewsAsset } from '@crypto-force/shared';

export function canonicalizeNewsUrl(rawUrl: string): string {
  const url = new URL(rawUrl);

  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error('The news URL must use HTTP or HTTPS.');
  url.hash = '';

  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || /^(ref|fbclid|gclid|mc_cid|mc_eid)$/i.test(key))
      url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';

  return url.pathname === '/' ? url.toString().replace(/\/(?=\?|$)/, '') : url.toString();
}

export function computeNewsContentHash(title: string, content: string): string {
  const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

  return createHash('sha256')
    .update(JSON.stringify([normalize(title), normalize(content)]))
    .digest('hex');
}

const ASSET_PATTERNS: readonly (readonly [NewsAsset, RegExp])[] = [
  ['BTC', /\b(btc|bitcoin)\b/i],
  ['ETH', /\b(eth|ethereum|ether)\b/i],
  ['SOL', /\b(sol|solana)\b/i],
];

export function detectNewsAssets(title: string, summary: string, content: string): NewsAsset[] {
  const matched: NewsAsset[] = [];

  for (const text of [title, summary, content]) {
    for (const [asset, pattern] of ASSET_PATTERNS) {
      if (pattern.test(text) && !matched.includes(asset)) matched.push(asset);
    }
  }

  return matched;
}
