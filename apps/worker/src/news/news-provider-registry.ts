import type { DefaultNewsSourceSeed, NewsProvider, NewsSourceType } from '@crypto-force/shared';
import { createJsonApiNewsProvider } from './json-api-news-provider';
import { createRssNewsProvider } from './rss-news-provider';

type NewsProviderFactory = (source: DefaultNewsSourceSeed) => NewsProvider;

const DEFAULT_FACTORIES: Partial<Record<NewsSourceType, NewsProviderFactory>> = {
  rss: (source) => createRssNewsProvider(source),
  json_api: (source) => createJsonApiNewsProvider(source),
};

export function createNewsProviderRegistry(
  sources: readonly DefaultNewsSourceSeed[],
  factories: Partial<Record<NewsSourceType, NewsProviderFactory>> = DEFAULT_FACTORIES,
): Map<string, NewsProvider> {
  const providers = new Map<string, NewsProvider>();

  for (const source of sources) {
    const factory = factories[source.sourceType];

    if (factory) providers.set(source.sourceKey, factory(source));
  }

  return providers;
}
