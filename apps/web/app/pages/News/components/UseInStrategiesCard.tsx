import { useState, type JSX } from 'react';
import type { NewsAsset } from '@crypto-force/shared';
import { Link } from 'react-router';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { cn } from '~/utils/cn';
import {
  buildAssetSentimentCondition,
  SAMPLE_SENTIMENT_STRATEGY_TEXT,
  writeNewsConditionHandoff,
} from '~/utils/news-strategy-handoff';

interface UseInStrategiesCardProps {
  className?: string;
  asset: NewsAsset | undefined;
}

const CONDITION_ASSETS: readonly NewsAsset[] = ['BTC', 'ETH', 'SOL'];

export function UseInStrategiesCard({ className, asset }: UseInStrategiesCardProps): JSX.Element {
  const [chosenAsset, setChosenAsset] = useState<NewsAsset>();
  const conditionAsset = asset ?? chosenAsset;

  function handleAddCondition(): void {
    if (conditionAsset === undefined) return;
    writeNewsConditionHandoff(window.localStorage, {
      mode: 'append',
      text: buildAssetSentimentCondition(conditionAsset),
    });
  }

  function handleOpenSample(): void {
    writeNewsConditionHandoff(window.localStorage, {
      mode: 'new',
      text: SAMPLE_SENTIMENT_STRATEGY_TEXT,
    });
  }

  return (
    <section aria-labelledby="news-use-strategies-heading" className={cn('min-w-0', className)}>
      <Card className="gap-3 rounded-xl bg-card py-4 sm:py-5">
        <CardHeader className="px-4 sm:px-5">
          <CardTitle>
            <h2 id="news-use-strategies-heading" className="text-[17px] leading-snug font-semibold">
              Use in strategies
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 px-4 sm:px-5">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Sentiment is an optional strategy input. Check that the corresponding rule and data
            integration are configured before using it.
          </p>
          {asset === undefined ? (
            <div className="flex flex-col items-start gap-2">
              <label htmlFor="news-condition-asset" className="text-[13px] font-bold">
                Condition asset
              </label>
              <select
                id="news-condition-asset"
                value={conditionAsset ?? ''}
                onChange={(event) => {
                  setChosenAsset(CONDITION_ASSETS.find((item) => item === event.target.value));
                }}
                className="h-9 rounded-lg border border-input bg-muted px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="" disabled>
                  Choose an asset
                </option>
                {CONDITION_ASSETS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            {conditionAsset === undefined ? (
              <Button type="button" variant="outline" disabled className="h-9 font-bold">
                Add sentiment condition
              </Button>
            ) : (
              <Button asChild variant="outline" className="h-9 font-bold">
                <Link to="/strategy" onClick={handleAddCondition}>
                  Add {conditionAsset} sentiment condition
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" className="h-9 font-bold">
              <Link to="/discovery?includeBlock=news_sentiment">Add to Search Space</Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              className="h-9 px-1 font-semibold text-info underline underline-offset-4 hover:text-info"
            >
              <Link to="/strategy" onClick={handleOpenSample}>
                Start BTC sample strategy
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
