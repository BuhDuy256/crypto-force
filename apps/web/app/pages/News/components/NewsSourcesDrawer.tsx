import type { JSX } from 'react';
import type { NewsSourcesResponse } from '@crypto-force/shared';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/utils/cn';
import { formatNewsError, formatSourceTypeLabel } from '../news-display';

interface NewsSourcesDrawerProps {
  open: boolean;
  sourcesResponse: NewsSourcesResponse | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  pendingSourceIds: readonly string[];
  toggleError: string | null;
  onToggleSource: (id: string, enabled: boolean) => void;
  onRetry: () => void;
  onClose: () => void;
}

const SKELETON_ITEMS = [0, 1, 2, 3];

export function NewsSourcesDrawer({
  open,
  sourcesResponse,
  isPending,
  isError,
  error,
  pendingSourceIds,
  toggleError,
  onToggleSource,
  onRetry,
  onClose,
}: NewsSourcesDrawerProps): JSX.Element {
  const sources = sourcesResponse?.sources ?? [];
  const enabledCount = sourcesResponse?.enabledCount ?? 0;
  const totalCount = sourcesResponse?.totalCount ?? 0;
  const failingEnabledCount = sourcesResponse?.failingEnabledCount ?? 0;
  const allOff = sourcesResponse !== undefined && enabledCount === 0;

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-[480px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
      >
        <SheetHeader className="border-b p-5 pr-12">
          <SheetTitle className="text-[22px] leading-snug font-semibold">News sources</SheetTitle>
          <SheetDescription className="text-sm leading-relaxed text-muted-foreground">
            Turn the available sources on or off. Adding other websites isn{'\u2019'}t available
            yet.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {isError && sourcesResponse === undefined ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load news sources</AlertTitle>
              <AlertDescription className="gap-3">
                <p>
                  {formatNewsError(error, 'Could not load configured news sources. Try again.')}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {toggleError !== null ? (
            <Alert variant="destructive">
              <AlertTitle>Could not update source</AlertTitle>
              <AlertDescription>{toggleError}</AlertDescription>
            </Alert>
          ) : null}

          {isPending && sourcesResponse === undefined ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-4 w-44" />
              {SKELETON_ITEMS.map((item) => (
                <div key={item} className="flex items-center justify-between border-b py-3">
                  <div className="flex flex-col gap-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                  <Skeleton className="h-7 w-12 rounded-full" />
                </div>
              ))}
            </div>
          ) : null}

          {sourcesResponse !== undefined ? (
            <>
              <p role="status" className="text-[13px] text-muted-foreground">
                <span className="tabular-nums">{enabledCount}</span> of{' '}
                <span className="tabular-nums">{totalCount}</span> sources on
                {failingEnabledCount > 0 ? (
                  <>
                    , <span className="tabular-nums">{failingEnabledCount}</span> of them not
                    responding
                  </>
                ) : null}
                .
              </p>

              {allOff ? (
                <p
                  role="alert"
                  className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm leading-relaxed text-warning"
                >
                  All sources are off. News stays empty until you turn at least one back on.
                </p>
              ) : null}

              <ul className="divide-y divide-border border-t">
                {sources.map((source) => {
                  const labelId = `news-source-label-${source.id}`;
                  const isDown = source.enabled && source.healthStatus !== 'ok';
                  const isRowPending = pendingSourceIds.includes(source.id);

                  return (
                    <li key={source.id} className="flex items-center gap-3 py-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span id={labelId} className="text-[15px] font-semibold">
                          {source.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
                          <span>{formatSourceTypeLabel(source.sourceType)}</span>
                          <span aria-hidden="true" className="text-border">
                            |
                          </span>
                          <span>{source.assets.join(', ')}</span>
                        </div>
                        {isDown ? (
                          <span className="text-xs leading-snug text-warning">
                            Didn{'\u2019'}t respond on the last crawl. It is retried automatically.
                          </span>
                        ) : null}
                      </div>

                      <span className="shrink-0 text-[13px] text-muted-foreground">
                        {source.enabled ? 'On' : 'Off'}
                      </span>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={source.enabled}
                        aria-labelledby={labelId}
                        disabled={isRowPending}
                        onClick={() => {
                          onToggleSource(source.id, !source.enabled);
                        }}
                        className={cn(
                          'inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-input p-0.5 transition-colors disabled:opacity-50',
                          source.enabled
                            ? 'justify-end bg-primary text-primary-foreground'
                            : 'justify-start bg-secondary text-foreground',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'size-[22px] rounded-full transition-colors',
                            source.enabled ? 'bg-primary-foreground' : 'bg-foreground',
                          )}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </div>

        <SheetFooter className="flex-row flex-wrap items-center gap-3 border-t p-5">
          <p className="flex-1 basis-56 text-[13px] leading-relaxed text-muted-foreground">
            Changes apply from the next crawl. Articles from sources you turn off are hidden from
            the feed.
          </p>
          <Button type="button" onClick={onClose} className="h-9 px-5 font-bold">
            Done
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
