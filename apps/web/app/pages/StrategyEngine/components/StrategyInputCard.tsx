import { useRef, type KeyboardEvent } from 'react';
import type { StrategyInputMode } from '@crypto-force/shared';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Textarea } from '~/components/ui/textarea';
import { cn } from '~/utils/cn';
import { WorkspaceStatus } from './WorkspaceStatus';

const PROMPT_MAX_LENGTH = 1000;

interface StrategyInputCardProps {
  inputMode: StrategyInputMode;
  prompt: string;
  url: string;
  urlError: string | null;
  isPending: boolean;
  onInputModeChange: (mode: StrategyInputMode) => void;
  onPromptChange: (value: string) => void;
  onUrlChange: (value: string) => void;
  onPreview: () => void;
  onClear: () => void;
  className?: string;
}

export function StrategyInputCard({
  inputMode,
  prompt,
  url,
  urlError,
  isPending,
  onInputModeChange,
  onPromptChange,
  onUrlChange,
  onPreview,
  onClear,
  className,
}: StrategyInputCardProps) {
  const promptCount = prompt.length;
  const promptTabRef = useRef<HTMLButtonElement>(null);
  const urlTabRef = useRef<HTMLButtonElement>(null);

  function selectTab(nextMode: StrategyInputMode): void {
    onInputModeChange(nextMode);
    (nextMode === 'prompt' ? promptTabRef : urlTabRef).current?.focus();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      selectTab(inputMode === 'prompt' ? 'url' : 'prompt');

      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      selectTab('prompt');

      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      selectTab('url');
    }
  }

  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-semibold">Strategy input</h2>
          <WorkspaceStatus label="Editable" />
        </div>
        <CardDescription>
          Describe or import a strategy. You can return and revise it at any time.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <div role="tablist" aria-label="Input type" className="flex border-b">
          <button
            ref={promptTabRef}
            type="button"
            role="tab"
            aria-selected={inputMode === 'prompt'}
            tabIndex={inputMode === 'prompt' ? 0 : -1}
            onClick={() => {
              onInputModeChange('prompt');
            }}
            onKeyDown={handleTabKeyDown}
            className={cn(
              '-mb-px min-h-10 border-b-2 px-4 text-sm font-semibold',
              inputMode === 'prompt'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            Describe it
          </button>
          <button
            ref={urlTabRef}
            type="button"
            role="tab"
            aria-selected={inputMode === 'url'}
            tabIndex={inputMode === 'url' ? 0 : -1}
            onClick={() => {
              onInputModeChange('url');
            }}
            onKeyDown={handleTabKeyDown}
            className={cn(
              '-mb-px min-h-10 border-b-2 px-4 text-sm font-semibold',
              inputMode === 'url'
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            Import from a link
          </button>
        </div>

        {inputMode === 'prompt' ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              onPreview();
            }}
          >
            <Label htmlFor="strategy-prompt">Describe your trading strategy</Label>
            <Textarea
              id="strategy-prompt"
              rows={7}
              className="min-h-44 resize-y text-base leading-relaxed"
              maxLength={PROMPT_MAX_LENGTH}
              value={prompt}
              onChange={(event) => {
                onPromptChange(event.target.value);
              }}
            />
            <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
              <span>Mention entry, exit, stop loss and take profit if you have them.</span>
              <span className="shrink-0 tabular-nums">
                {promptCount}/{PROMPT_MAX_LENGTH}
              </span>
            </div>
            <div className="flex gap-3">
              <Button type="submit" className="flex-1" disabled={isPending} aria-busy={isPending}>
                {isPending ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles aria-hidden="true" />
                )}
                {isPending ? 'Analyzing strategy…' : 'Analyze strategy'}
              </Button>
              <Button type="button" variant="outline" onClick={onClear}>
                Clear
              </Button>
            </div>
          </form>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              onPreview();
            }}
          >
            <Label htmlFor="strategy-url">Link to a strategy write-up</Label>
            <Input
              id="strategy-url"
              type="url"
              value={url}
              aria-invalid={urlError !== null}
              aria-describedby={urlError === null ? 'strategy-url-help' : 'strategy-url-error'}
              onChange={(event) => {
                onUrlChange(event.target.value);
              }}
            />
            {urlError === null ? null : (
              <p id="strategy-url-error" className="text-sm text-destructive">
                {urlError}
              </p>
            )}
            <p id="strategy-url-help" className="text-xs text-muted-foreground">
              Paste a public strategy URL. Source compatibility depends on the importer.
            </p>
            <Button type="submit" disabled={isPending} aria-busy={isPending}>
              {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {isPending ? 'Reading page…' : 'Extract from page'}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
