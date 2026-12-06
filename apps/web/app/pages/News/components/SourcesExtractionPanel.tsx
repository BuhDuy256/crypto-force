import { useState, type JSX } from 'react';
import type { NewsSourcesResponse } from '@crypto-force/shared';
import { ChevronDown } from 'lucide-react';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/utils/cn';

interface SourcesExtractionPanelProps {
  sourcesResponse: NewsSourcesResponse | undefined;
}

export function SourcesExtractionPanel({
  sourcesResponse,
}: SourcesExtractionPanelProps): JSX.Element {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <section aria-labelledby="news-sources-extraction-heading">
      <Card className="gap-4 rounded-xl bg-card py-4 sm:py-5">
        <CardHeader className="flex flex-row flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-5">
          <CardTitle>
            <h2
              id="news-sources-extraction-heading"
              className="text-[17px] leading-snug font-semibold"
            >
              Sources &amp; extraction
            </h2>
          </CardTitle>
          {sourcesResponse !== undefined ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>
                <span className="tabular-nums">{sourcesResponse.enabledCount}</span> of{' '}
                <span className="tabular-nums">{sourcesResponse.totalCount}</span> sources on
              </span>
              {sourcesResponse.failingEnabledCount > 0 ? (
                <span className="text-warning">
                  <span className="tabular-nums">{sourcesResponse.failingEnabledCount}</span> not
                  responding
                </span>
              ) : null}
            </div>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={isExpanded}
            aria-controls="news-sources-extraction-body"
            onClick={() => {
              setIsExpanded((open) => !open);
            }}
            className="ml-auto h-9 gap-2 px-3 text-sm font-semibold"
          >
            <span>{isExpanded ? 'Hide details' : 'Show details'}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-4 transition-transform motion-reduce:transition-none',
                isExpanded && 'rotate-180',
              )}
            />
          </Button>
        </CardHeader>
        {isExpanded ? (
          <CardContent id="news-sources-extraction-body" className="px-4 sm:px-5">
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
              <section aria-labelledby="news-extraction-heading" className="min-w-0">
                <Card className="gap-3 rounded-xl bg-card py-4 sm:py-5">
                  <CardHeader className="px-4 sm:px-5">
                    <CardTitle>
                      <h3
                        id="news-extraction-heading"
                        className="text-[17px] leading-snug font-semibold"
                      >
                        How articles are processed
                      </h3>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-4 text-sm leading-relaxed text-muted-foreground sm:px-5">
                    <ol className="flex list-decimal flex-col gap-2 pl-5">
                      <li>Articles are collected from the sources you turn on.</li>
                      <li>The headline, summary, source, publication time, and asset are saved.</li>
                      <li>
                        Sentiment and event types appear when analysis finishes. Until then,
                        articles show Pending.
                      </li>
                    </ol>
                  </CardContent>
                </Card>
              </section>
              <section aria-labelledby="news-template-management-heading" className="min-w-0">
                <Card className="gap-3 rounded-xl bg-card py-4 sm:py-5">
                  <CardHeader className="flex flex-row flex-wrap items-center gap-3 px-4 sm:px-5">
                    <CardTitle>
                      <h3
                        id="news-template-management-heading"
                        className="text-[17px] leading-snug font-semibold"
                      >
                        Template management
                      </h3>
                    </CardTitle>
                    <Badge variant="outline">Not available yet</Badge>
                  </CardHeader>
                  <CardContent className="flex flex-col items-start gap-3 px-4 sm:px-5">
                    <p
                      id="news-template-unavailable"
                      className="text-sm leading-relaxed text-muted-foreground"
                    >
                      Template version history, restore, and self-healing are not available yet.
                      Source health above shows the current source status.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      aria-describedby="news-template-unavailable"
                      className="h-9"
                    >
                      Restore
                    </Button>
                  </CardContent>
                </Card>
              </section>
            </div>
          </CardContent>
        ) : null}
      </Card>
    </section>
  );
}
