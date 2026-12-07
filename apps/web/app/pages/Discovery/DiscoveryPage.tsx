import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Layers, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  createDefaultNewsSentimentSearchBlock,
  createDefaultSearchConfiguration,
  type CompositeInput,
  type SearchPreflightResponse,
} from '@crypto-force/shared';
import {
  useAutoSearchPreflight,
  useDiscoverySettings,
  useFocusFirstInvalidControl,
  useSearchDiscovery,
} from '~/hooks/useDiscovery';
import { searchFormSchema, type SearchBlockKind } from '~/utils/discovery';
import { toSearchRetestDraft } from '~/utils/search-retest';
import { CompositeBuilderPage } from '~/pages/CompositeBuilder/CompositeBuilderPage';
import { Button } from '~/components/ui/button';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { SearchSettingsForm } from './components/SearchConfigCard';
import { SearchLiveActivity } from './components/SearchActivityCard';
import { SearchLeaderboardCard } from './components/LeaderboardCard';
import { RecentSearchesCard } from './components/RecentSearchesCard';
import { SearchCandidateDialog } from './components/SearchCandidateDialog';

const COMPOSITE_BLOCK_TO_SEARCH_KIND: Record<CompositeInput['blocks'][number], SearchBlockKind> = {
  MA: 'ma_crossover',
  RSI: 'rsi',
  'Bollinger Bands': 'bollinger_bands',
  'Support / Resistance': 'support_resistance',
  'News Sentiment': 'news_sentiment',
};

export function DiscoveryPage() {
  const [params, setParams] = useSearchParams();
  const parsedId = z.uuid().safeParse(params.get('session'));
  const parsedCandidate = z.uuid().safeParse(params.get('candidate'));
  const discovery = useSearchDiscovery(
    parsedId.success ? parsedId.data : null,
    parsedCandidate.success ? parsedCandidate.data : null,
  );
  const includeBlock: SearchBlockKind | null =
    params.get('includeBlock') === 'news_sentiment' ? 'news_sentiment' : null;
  const visibleBundle = discovery.unavailable ? null : discovery.bundle.data;
  const navigate = useNavigate();
  const form = useDiscoverySettings(visibleBundle?.session ?? null, includeBlock);
  const [activeTab, setActiveTab] = useState<'search' | 'builder'>(() =>
    params.get('edit') ? 'builder' : 'search',
  );
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(() => includeBlock !== null);
  const [focusErrorCount, setFocusErrorCount] = useState(0);
  const [preview, setPreview] = useState<SearchPreflightResponse | null>(null);
  const [reloadConfirmed, setReloadConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastPreflightFingerprintRef = useRef<string | null>(null);
  const session = visibleBundle?.session ?? null;
  const current = searchFormSchema.safeParse(form.watch());
  const currentFingerprint = current.success ? JSON.stringify(current.data) : null;
  const matchesPreview =
    preview !== null &&
    currentFingerprint !== null &&
    currentFingerprint ===
      JSON.stringify({ configuration: preview.configuration, evaluation: preview.evaluation });
  const busy =
    discovery.start.isPending || discovery.control.isPending || discovery.retry.isPending;
  const checked = discovery.syncState === 'ready' && !discovery.unauthenticated;
  const locked =
    discovery.uncertainStart ||
    busy ||
    (session !== null && ['running', 'pausing', 'paused'].includes(session.status));

  function showError(value: unknown) {
    discovery.acceptError(value);
    const changed = discovery.changedPreview(value);

    if (changed) {
      lastPreflightFingerprintRef.current = JSON.stringify({
        configuration: changed.configuration,
        evaluation: changed.evaluation,
      });
      setPreview(changed);
      form.reset({ configuration: changed.configuration, evaluation: changed.evaluation });
    }
    setError(value instanceof Error ? value.message : 'Search request failed.');
  }

  useAutoSearchPreflight({
    form,
    checked,
    locked,
    currentFingerprint,
    matchesPreview,
    lastPreflightFingerprintRef,
    onPreflight: (input, callbacks) => {
      discovery.preview.mutate(input, callbacks);
    },
    onSuccess: (response) => {
      setPreview(response);
    },
    onError: showError,
  });

  useFocusFirstInvalidControl('discovery-search-settings', focusErrorCount, settingsOpen);

  function selectCandidate(id: string | null) {
    discovery.selectCandidate(id);
    setParams((previous) => {
      const next = new URLSearchParams(previous);

      if (id) next.set('candidate', id);
      else next.delete('candidate');

      return next;
    });
  }

  function select(id: string | null) {
    discovery.selectCandidate(null);
    discovery.select(id);
    setReloadConfirmed(false);
    setParams(id === null ? {} : { session: id });
  }

  function handleNewSeed() {
    if (locked || !checked) return;
    const parsed = searchFormSchema.safeParse(form.getValues());

    if (!parsed.success) {
      setSettingsOpen(true);
      setError('Check the search settings before generating a new seed.');

      return;
    }
    setError(null);
    setPreview(null);
    const targetFingerprint = JSON.stringify(parsed.data);
    const input = {
      configuration: { ...parsed.data.configuration, seed: undefined },
      evaluation: parsed.data.evaluation,
    };

    lastPreflightFingerprintRef.current = targetFingerprint;
    discovery.preview.mutate(input, {
      onSuccess: (response) => {
        const latest = searchFormSchema.safeParse(form.getValues());

        if (!latest.success || JSON.stringify(latest.data) !== targetFingerprint) return;
        form.setValue('configuration.seed', response.configuration.seed);
        lastPreflightFingerprintRef.current = JSON.stringify({
          configuration: response.configuration,
          evaluation: response.evaluation,
        });
        setPreview(response);
      },
      onError: showError,
    });
  }

  const isTerminal =
    session !== null &&
    (session.status === 'completed' || session.status === 'stopped' || session.status === 'failed');
  const canStart = checked && !busy && (!locked || discovery.uncertainStart);
  const startLabel = discovery.uncertainStart
    ? 'Retry Start'
    : discovery.start.isPending
      ? 'Starting…'
      : isTerminal
        ? 'Start new search'
        : 'Start search';

  function handleUseBlocksInSearch(blocks: CompositeInput['blocks']) {
    if (locked || blocks.length === 0) return;

    const currentConfig = form.getValues('configuration');
    const defaults = createDefaultSearchConfiguration(currentConfig.seed).space.blocks;
    const existingByKind = new Map(
      currentConfig.space.blocks.map((block) => [block.kind, block] as const),
    );
    const defaultByKind = new Map([
      ...defaults.map((block) => [block.kind, block] as const),
      ['news_sentiment', createDefaultNewsSentimentSearchBlock()] as const,
    ]);

    const uniqueKinds = [...new Set(blocks.map((block) => COMPOSITE_BLOCK_TO_SEARCH_KIND[block]))];
    const nextBlocks = uniqueKinds
      .map((kind) => existingByKind.get(kind) ?? defaultByKind.get(kind))
      .filter((block): block is NonNullable<typeof block> => block !== undefined);

    if (nextBlocks.length === 0) return;

    form.setValue('configuration.space.blocks', nextBlocks, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setPreview(null);
    setActiveTab('search');
    toast.success(`Search blocks updated: ${blocks.join(', ')}.`);
  }

  function handleRetry() {
    if (!session || session.retryInputMode === null) return;

    discovery.retry.mutate(
      {
        expectedCommandRevision: session.commandRevision,
        inputMode: session.retryInputMode,
      },
      {
        onSuccess: (response) => {
          select(response.session.id);
        },
        onError: showError,
      },
    );
  }

  function handleStartSuccess(sessionId: string) {
    setSettingsOpen(false);
    select(sessionId);
    toast.success('Search started.');
  }

  async function handleStart() {
    setError(null);

    if (discovery.uncertainStart && preview !== null) {
      discovery.start.mutate(preview, {
        onSuccess: (response) => {
          handleStartSuccess(response.session.id);
        },
        onError: showError,
      });

      return;
    }

    const valid = await form.trigger();
    const parsed = searchFormSchema.safeParse(form.getValues());

    if (!valid || !parsed.success) {
      setSettingsOpen(true);
      setFocusErrorCount((count) => count + 1);
      setError('Check the search settings before starting.');
      toast.error('Check the search settings before starting.');

      return;
    }

    if (preview !== null && matchesPreview) {
      discovery.start.mutate(preview, {
        onSuccess: (response) => {
          handleStartSuccess(response.session.id);
        },
        onError: showError,
      });

      return;
    }

    try {
      const freshPreview = await discovery.preview.mutateAsync(parsed.data);

      if (freshPreview.configuration.seed !== parsed.data.configuration.seed) {
        form.setValue('configuration.seed', freshPreview.configuration.seed);
      }
      lastPreflightFingerprintRef.current = JSON.stringify({
        configuration: freshPreview.configuration,
        evaluation: freshPreview.evaluation,
      });
      setPreview(freshPreview);
      discovery.start.mutate(freshPreview, {
        onSuccess: (response) => {
          handleStartSuccess(response.session.id);
        },
        onError: showError,
      });
    } catch (err) {
      showError(err);
    }
  }

  function onStart() {
    void handleStart();
  }

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 tabular-nums sm:p-7">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Discovery</h1>
        <p className="text-sm text-muted-foreground">
          Combine strategy signals, configure a search, and compare candidate results using
          consistent metrics.
        </p>
      </header>
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Search request failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {discovery.unavailable && (
        <Alert>
          <AlertTitle>Search unavailable</AlertTitle>
          <AlertDescription>This session is unavailable or expired.</AlertDescription>
        </Alert>
      )}
      {discovery.unauthenticated && (
        <Alert>
          <AlertTitle>Sign in required</AlertTitle>
          <AlertDescription>
            <a href="/sign-in">Sign in</a>
          </AlertDescription>
        </Alert>
      )}
      {discovery.syncState === 'stale' && (
        <p
          role="status"
          className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground"
        >
          Search is stale. Refresh before using controls.
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void discovery.refresh();
            }}
          >
            Refresh Search
          </Button>
        </p>
      )}
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setActiveTab(value === 'builder' ? 'builder' : 'search');
        }}
      >
        <TabsList aria-label="Discovery workspaces">
          <TabsTrigger value="search">
            <Sparkles className="size-4" aria-hidden="true" />
            Auto Search
          </TabsTrigger>
          <TabsTrigger value="builder">
            <Layers className="size-4" aria-hidden="true" />
            Composite Builder
          </TabsTrigger>
        </TabsList>

        <TabsContent value="search">
          <SearchSettingsForm
            form={form}
            locked={locked}
            open={settingsOpen}
            onToggleOpen={() => {
              setSettingsOpen((currentOpen) => !currentOpen);
            }}
            advancedOpen={advancedOpen}
            onToggleAdvanced={setAdvancedOpen}
            onEdit={() => {
              setPreview(null);
            }}
            onNewSeed={handleNewSeed}
            preview={preview}
            isPreviewPending={discovery.preview.isPending}
          />
          <div
            data-search-session={session?.id ?? ''}
            data-search-revision={session?.eventRevision ?? ''}
            data-search-status={session?.status ?? 'idle'}
            className="flex flex-col gap-6"
          >
            <SearchLiveActivity
              session={session}
              disabled={!checked || busy}
              onControl={(action) => {
                discovery.control.mutate(action, {
                  onSuccess: () => {
                    if (action === 'pause') toast('Pause requested.');
                    else if (action === 'resume') toast.success('Search resumed.');
                    else toast('Stop requested.');
                  },
                  onError: showError,
                });
              }}
              onStart={onStart}
              canStart={canStart}
              startLabel={startLabel}
              starting={discovery.start.isPending}
              reloadConfirmed={reloadConfirmed}
              onReloadConfirmedChange={setReloadConfirmed}
              onRetry={handleRetry}
              retryDisabled={!checked || busy}
            />
            <SearchLeaderboardCard
              candidates={visibleBundle?.leaderboard.items ?? []}
              disabled={!checked}
              onSelect={selectCandidate}
            />
          </div>
          <RecentSearchesCard
            historyPage={discovery.history.data}
            notificationsPage={discovery.notifications.data}
            disabled={!checked}
            onSelectSession={select}
            onReturnToActive={() => {
              select(null);
            }}
            onNextHistory={discovery.nextHistory}
            onOpenNotification={(eventId, href) => {
              discovery.markRead.mutate(eventId, {
                onSuccess: () => {
                  const id = new URL(href, window.location.href).searchParams.get('session');

                  select(id);
                  void navigate(href);
                },
                onError: showError,
              });
            }}
          />
        </TabsContent>

        <TabsContent value="builder" forceMount className="data-[state=inactive]:hidden">
          <CompositeBuilderPage
            embedded
            onUseBlocksInSearch={handleUseBlocksInSearch}
            useBlocksDisabled={locked}
          />
        </TabsContent>
      </Tabs>
      <SearchCandidateDialog
        savedName={discovery.save.data?.strategy.name ?? null}
        sessionExpiresAt={session?.expiresAt ?? null}
        audit={discovery.audit.data}
        attempts={discovery.attempts.data}
        onNextAudit={discovery.nextAudit}
        onNextAttempts={discovery.nextAttempts}
        candidate={visibleBundle?.candidate ?? null}
        disabled={!checked || discovery.save.isPending || discovery.retest.isPending}
        onClose={() => {
          selectCandidate(null);
        }}
        onSave={(name) => {
          const candidate = visibleBundle?.candidate;

          if (candidate)
            discovery.save.mutate({ candidateId: candidate.id, name }, { onError: showError });
        }}
        onRetest={() => {
          const candidate = visibleBundle?.candidate;

          if (candidate)
            discovery.retest.mutate(candidate.id, {
              onSuccess: (response) => {
                const draft = toSearchRetestDraft(response);

                void navigate(
                  draft.strategyId
                    ? `/backtest?strategy=${encodeURIComponent(draft.strategyId)}`
                    : '/backtest',
                  { state: { searchRetest: draft } },
                );
              },
              onError: showError,
            });
        }}
      />
    </section>
  );
}
