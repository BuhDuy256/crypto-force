import type { NewsAsset, NewsSourceType } from '../schemas/news.schema';

export interface DefaultNewsSourceSeed {
  readonly sourceKey: string;
  readonly name: string;
  readonly sourceType: NewsSourceType;
  readonly feedUrl: string;
  readonly assets: readonly NewsAsset[];
}

export const DEFAULT_NEWS_SOURCES: readonly DefaultNewsSourceSeed[] = [
  {
    sourceKey: 'coindesk-rss',
    name: 'CoinDesk',
    sourceType: 'rss',
    feedUrl: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
    assets: ['BTC', 'ETH', 'SOL'],
  },
  {
    sourceKey: 'cointelegraph-rss',
    name: 'Cointelegraph',
    sourceType: 'rss',
    feedUrl: 'https://cointelegraph.com/rss',
    assets: ['BTC', 'ETH', 'SOL'],
  },
  {
    sourceKey: 'decrypt-rss',
    name: 'Decrypt',
    sourceType: 'rss',
    feedUrl: 'https://decrypt.co/feed',
    assets: ['BTC', 'ETH', 'SOL'],
  },
  {
    sourceKey: 'cryptocurrency-cv-api',
    name: 'CryptoCurrency.cv',
    sourceType: 'json_api',
    feedUrl: 'https://cryptocurrency.cv/api/news',
    assets: ['BTC', 'ETH', 'SOL'],
  },
];
