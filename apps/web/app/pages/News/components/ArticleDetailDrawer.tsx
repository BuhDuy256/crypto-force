import type { JSX } from 'react';
import type { NewsArticle, NewsSentimentLabel } from '@crypto-force/shared';
import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet';
import { useNewsArticle } from '~/hooks/useNews';
import { cn } from '~/utils/cn';
import {
  buildAssetSentimentCondition,
  writeNewsConditionHandoff,
} from '~/utils/news-strategy-handoff';
import {
  formatEventTypeLabel,
  formatNewsPublishedLabel,
  formatSentimentLabel,
  formatSentimentScore,
} from '../news-display';

interface ArticleDetailDrawerProps {
  article: NewsArticle;
  onClose: () => void;
}

function sentimentTextClass(label: NewsSentimentLabel | null): string {
  if (label === 'positive') return 'text-success';

  if (label === 'negative') return 'text-destructive';

  return 'text-muted-foreground';
}

function sentimentDotClass(label: NewsSentimentLabel | null): string {
  if (label === 'positive') return 'bg-success';

  if (label === 'negative') return 'bg-destructive';

  if (label === 'neutral') return 'bg-muted-foreground';

  return 'bg-muted-foreground/50';
}

function safeExternalHref(url: string): string | null {
  try {
    const parsed = new URL(url);

    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }

    return null;
  } catch {
    return null;
  }
}

export function ArticleDetailDrawer({ article, onClose }: ArticleDetailDrawerProps): JSX.Element {
  const detailQuery = useNewsArticle(article.id);
  const currentArticle = detailQuery.data ?? article;
  const sentiment = currentArticle.sentiment;
  const sentimentLabel = sentiment?.sentiment ?? null;
  const externalHref = safeExternalHref(currentArticle.canonicalUrl);

  function handleAddCondition(): void {
    writeNewsConditionHandoff(window.localStorage, {
      mode: 'append',
      text: buildAssetSentimentCondition(currentArticle.asset),
    });
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-[520px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
      >
        <SheetHeader className="border-b p-5 pr-12">
          <div className="flex flex-wrap gap-1.5">
            {(currentArticle.relatedCoins ?? [currentArticle.asset]).map((coin) => (
              <Badge
                key={coin}
                variant="outline"
                className="rounded-md px-2 py-0.5 text-xs font-semibold"
              >
                {coin}
              </Badge>
            ))}
            <Badge
              variant="outline"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold',
                sentimentTextClass(sentimentLabel),
              )}
            >
              <span
                aria-hidden="true"
                className={cn('size-2 shrink-0 rounded-full', sentimentDotClass(sentimentLabel))}
              />
              {formatSentimentLabel(sentimentLabel)}
            </Badge>
          </div>
          <SheetTitle className="text-[21px] leading-snug font-semibold wrap-anywhere">
            {currentArticle.title}
          </SheetTitle>
          <SheetDescription className="sr-only">
            Extracted article metadata, summary, external link, and strategy condition action.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Published</dt>
              <dd className="tabular-nums">
                <time dateTime={currentArticle.publishedAt}>
                  {formatNewsPublishedLabel(currentArticle.publishedAt)}
                </time>
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Source</dt>
              <dd>{currentArticle.sourceName}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Event type</dt>
              <dd>{formatEventTypeLabel(sentiment?.eventType ?? null)}</dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Sentiment score</dt>
              <dd className="tabular-nums">
                {sentiment !== null ? (
                  <>
                    <span className={cn('font-semibold', sentimentTextClass(sentiment.sentiment))}>
                      {formatSentimentScore(sentiment.score)}
                    </span>{' '}
                    <span className="font-normal text-muted-foreground">on {'\u2212'}1 to +1</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Pending</span>
                )}
              </dd>
            </div>
          </dl>

          <section aria-labelledby="news-article-summary-heading" className="flex flex-col gap-2">
            <h3 id="news-article-summary-heading" className="text-[15px] font-semibold">
              Extracted summary
            </h3>
            <p className="text-[15px] leading-relaxed text-muted-foreground">
              {sentiment?.summary ?? currentArticle.summary}
            </p>
          </section>

          {externalHref !== null ? (
            <div>
              <a
                href={externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-6 items-center gap-1.5 text-sm font-semibold text-info underline underline-offset-4"
              >
                <span>Read original article</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          ) : null}

          <p
            role="note"
            className="rounded-lg border bg-muted p-3 text-[13px] leading-relaxed text-muted-foreground"
          >
            Sentiment is optional context and is only used when a strategy rule asks for it.
          </p>
        </div>

        <SheetFooter className="flex-row flex-wrap gap-2 border-t p-5">
          <Button asChild className="flex-1 basis-56">
            <Link to="/strategy" onClick={handleAddCondition}>
              Add {currentArticle.asset} sentiment as a condition
            </Link>
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
