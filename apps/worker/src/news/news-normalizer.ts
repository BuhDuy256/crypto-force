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

export function detectNewsAsset(title: string, summary: string, content: string): NewsAsset | null {
  for (const text of [title, summary, content]) {
    if (/\b(btc|bitcoin)\b/i.test(text)) return 'BTC';

    if (/\b(eth|ethereum|ether)\b/i.test(text)) return 'ETH';

    if (/\b(sol|solana)\b/i.test(text)) return 'SOL';
  }

  return null;
}
