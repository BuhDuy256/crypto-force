import { Link } from 'react-router';
import type { StrategyLibraryItem } from '@crypto-force/shared';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';

const BUILTIN_VALUE = '__builtin__';

export function SignalSourcePanel({
  items,
  selectedId,
  pending,
  loading = false,
  loadError = false,
  saveError = false,
  onRetry,
  fallbackNotice,
  onSelect,
}: {
  items: readonly StrategyLibraryItem[];
  selectedId: string | null;
  pending: boolean;
  loading?: boolean;
  loadError?: boolean;
  saveError?: boolean;
  onRetry?: () => void;
  fallbackNotice?: string | undefined;
  onSelect: (strategyId: string | null) => void;
}) {
  const value = selectedId ?? BUILTIN_VALUE;
  const backtestTo =
    selectedId === null ? '/backtest' : `/backtest?strategy=${encodeURIComponent(selectedId)}`;

  return (
    <Card
      role="region"
      tabIndex={-1}
      aria-label="Signal source"
      className="h-fit min-w-0 gap-3 py-4 outline-none"
    >
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-4">
        <h2 className="font-semibold">Signals from</h2>
        <Link
          to="/library"
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Manage in library
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4">
        <Select
          value={value}
          disabled={pending || loading || loadError}
          onValueChange={(next) => {
            onSelect(next === BUILTIN_VALUE ? null : next);
          }}
        >
          <SelectTrigger aria-label="Signal source" className="w-full min-w-0">
            {loading ? (
              <span>Loading strategies...</span>
            ) : loadError ? (
              <span>Strategies unavailable</span>
            ) : (
              <SelectValue />
            )}
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem
                className="data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                value={BUILTIN_VALUE}
              >
                MA Crossover (built-in)
              </SelectItem>
              {items.map((item) => (
                <SelectItem
                  className="data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                  key={item.id}
                  value={item.id}
                >
                  {item.name}
                  {item.kind === 'composite' ? ' (Composite)' : ''}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <div className="h-16 overflow-y-auto text-xs" role="status" aria-live="polite">
          {loading ? (
            <p>Loading strategies...</p>
          ) : loadError ? (
            <div className="flex flex-col items-start gap-2">
              <p>Cannot load strategies.</p>
              <Button variant="outline" className="h-9" onClick={onRetry}>
                Retry strategies
              </Button>
            </div>
          ) : saveError ? (
            <p className="text-destructive">
              Cannot save the signal source. Select the strategy to try again.
            </p>
          ) : fallbackNotice ? (
            <p className="text-warning">{fallbackNotice}</p>
          ) : pending ? (
            <p>Saving signal source...</p>
          ) : (
            <p className="text-muted-foreground">
              {selectedId === null
                ? 'Using the built-in strategy.'
                : 'Using your Library strategy.'}
            </p>
          )}
        </div>
        {loading || loadError || pending ? (
          <Button disabled variant="outline" className="h-9 w-full">
            Backtest this strategy
          </Button>
        ) : (
          <Button asChild variant="outline" className="h-9 w-full">
            <Link to={backtestTo}>Backtest this strategy</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
