import type { JSX } from 'react';
import type {
  NewsAsset,
  NewsCrawlConfig,
  NewsRefreshIntervalMinutes,
  NewsSourceType,
  UpdateNewsCrawlConfigInput,
} from '@crypto-force/shared';
import { Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent } from '~/components/ui/card';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/utils/cn';
import { formatNewsError } from '../news-display';

type AssetOptionValue = 'ALL' | NewsAsset;

const SOURCE_TYPE_OPTIONS: ReadonlyArray<{ value: NewsSourceType; label: string }> = [
  { value: 'website', label: 'Website' },
  { value: 'rss', label: 'RSS' },
  { value: 'json_api', label: 'JSON API' },
  { value: 'html', label: 'HTML' },
];

const ASSET_OPTIONS: ReadonlyArray<{
  value: AssetOptionValue;
  label: string;
  assets: NewsAsset[];
}> = [
  { value: 'ALL', label: 'BTC, ETH, SOL', assets: ['BTC', 'ETH', 'SOL'] },
  { value: 'BTC', label: 'BTC', assets: ['BTC'] },
  { value: 'ETH', label: 'ETH', assets: ['ETH'] },
  { value: 'SOL', label: 'SOL', assets: ['SOL'] },
];

const REFRESH_OPTIONS: ReadonlyArray<{ value: NewsRefreshIntervalMinutes; label: string }> = [
  { value: 1, label: '1 min' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 5, label: '5 min' },
];

interface CrawlSettingsBarProps {
  config: NewsCrawlConfig | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isStartingCrawl: boolean;
  isStoppingCrawl: boolean;
  actionError: string | null;
  onUpdateConfig: (input: UpdateNewsCrawlConfigInput) => void;
  onToggleCrawl: () => void;
  onOpenSources: (trigger: HTMLElement) => void;
  onRetryLoad: () => void;
}

function selectedAssetOption(assets: readonly NewsAsset[]): AssetOptionValue {
  if (assets.length === 1 && assets[0] !== undefined) {
    return assets[0];
  }

  return 'ALL';
}

function assetsForOption(value: string): NewsAsset[] {
  const match = ASSET_OPTIONS.find((option) => option.value === value);

  return match !== undefined ? [...match.assets] : ['BTC', 'ETH', 'SOL'];
}

export function CrawlSettingsBar({
  config,
  isPending,
  isError,
  error,
  isStartingCrawl,
  isStoppingCrawl,
  actionError,
  onUpdateConfig,
  onToggleCrawl,
  onOpenSources,
  onRetryLoad,
}: CrawlSettingsBarProps): JSX.Element {
  const isCrawlBusy = isStartingCrawl || isStoppingCrawl;

  if (isError && config === undefined) {
    return (
      <section aria-label="Crawl settings">
        <Card className="rounded-xl bg-card py-4">
          <CardContent className="px-4 sm:px-5">
            <Alert variant="destructive">
              <AlertTitle>Could not load crawl settings</AlertTitle>
              <AlertDescription className="flex-row flex-wrap items-center justify-between gap-2">
                <span>{formatNewsError(error, 'Could not load crawl settings. Try again.')}</span>
                <Button type="button" variant="outline" size="sm" onClick={onRetryLoad}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    );
  }

  if (isPending && config === undefined) {
    return (
      <section aria-label="Crawl settings">
        <Card className="rounded-xl bg-card py-4">
          <CardContent
            className="flex flex-wrap items-end gap-x-6 gap-y-4 px-4 sm:px-5"
            aria-busy="true"
          >
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-9 w-72" />
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-14" />
              <Skeleton className="h-9 w-40" />
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-64" />
            </div>
            <div className="flex gap-3 sm:ml-auto">
              <Skeleton className="h-9 w-36" />
              <Skeleton className="h-9 w-28" />
            </div>
          </CardContent>
        </Card>
      </section>
    );
  }

  const activeConfig: NewsCrawlConfig = config ?? {
    sourceType: 'rss',
    assets: ['BTC', 'ETH', 'SOL'],
    refreshIntervalMinutes: 1,
    isCrawling: false,
    lastCrawlAt: null,
    updatedAt: '',
  };

  const crawlButtonLabel = isStartingCrawl
    ? 'Starting\u2026'
    : isStoppingCrawl
      ? 'Stopping\u2026'
      : activeConfig.isCrawling
        ? 'Stop crawl'
        : 'Start crawl';

  function handleSourceTypeSelect(sourceType: NewsSourceType): void {
    onUpdateConfig({
      sourceType,
      assets: activeConfig.assets,
      refreshIntervalMinutes: activeConfig.refreshIntervalMinutes,
    });
  }

  function handleAssetsChange(value: string): void {
    onUpdateConfig({
      sourceType: activeConfig.sourceType,
      assets: assetsForOption(value),
      refreshIntervalMinutes: activeConfig.refreshIntervalMinutes,
    });
  }

  function handleRefreshSelect(refreshIntervalMinutes: NewsRefreshIntervalMinutes): void {
    onUpdateConfig({
      sourceType: activeConfig.sourceType,
      assets: activeConfig.assets,
      refreshIntervalMinutes,
    });
  }

  return (
    <Card className="rounded-xl bg-card py-4">
      <CardContent className="px-4 sm:px-5">
        <form
          aria-label="Crawl settings"
          onSubmit={(event) => {
            event.preventDefault();
          }}
          className="flex flex-wrap items-end gap-x-6 gap-y-4"
        >
          <div className="flex flex-col gap-2">
            <span id="news-source-type-label" className="text-[13px] font-bold">
              Source type
            </span>
            <div
              role="group"
              aria-labelledby="news-source-type-label"
              className="inline-flex h-9 rounded-lg border border-input bg-secondary"
            >
              {SOURCE_TYPE_OPTIONS.map((option) => {
                const isSelected = activeConfig.sourceType === option.value;

                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      handleSourceTypeSelect(option.value);
                    }}
                    className={cn(
                      'relative inline-flex h-full items-center border-l border-border px-4 text-sm font-semibold transition-colors first:rounded-l-[7px] first:border-l-0 last:rounded-r-[7px] focus-visible:z-10',
                      isSelected
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'bg-secondary text-foreground hover:bg-accent',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="news-crawl-assets" className="text-[13px] font-bold">
              Assets
            </label>
            <select
              id="news-crawl-assets"
              aria-label="Assets"
              value={selectedAssetOption(activeConfig.assets)}
              onChange={(event) => {
                handleAssetsChange(event.target.value);
              }}
              className="h-9 min-w-[160px] rounded-lg border border-input bg-muted px-3 text-sm font-medium text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {ASSET_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <span id="news-refresh-label" className="text-[13px] font-bold">
              Refresh every
            </span>
            <div
              role="group"
              aria-labelledby="news-refresh-label"
              className="inline-flex h-9 rounded-lg border border-input bg-secondary"
            >
              {REFRESH_OPTIONS.map((option) => {
                const isSelected = activeConfig.refreshIntervalMinutes === option.value;

                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      handleRefreshSelect(option.value);
                    }}
                    className={cn(
                      'relative inline-flex h-full items-center border-l border-border px-3.5 text-sm font-semibold tabular-nums transition-colors first:rounded-l-[7px] first:border-l-0 last:rounded-r-[7px] focus-visible:z-10',
                      isSelected
                        ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'bg-secondary text-foreground hover:bg-accent',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
            <Button
              type="button"
              variant="outline"
              aria-haspopup="dialog"
              onClick={(event) => {
                onOpenSources(event.currentTarget);
              }}
              className="h-9 px-4 text-sm font-semibold"
            >
              Configure sources
            </Button>
            <Button
              type="button"
              disabled={isCrawlBusy}
              aria-busy={isCrawlBusy}
              onClick={onToggleCrawl}
              className="h-9 gap-2 px-5 text-sm font-bold"
            >
              {isCrawlBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              <span>{crawlButtonLabel}</span>
            </Button>
          </div>

          {actionError !== null ? (
            <p role="alert" className="w-full text-sm text-destructive">
              {actionError}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
