import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import type { SearchPreflightResponse } from '@crypto-force/shared';
import { useSearchDiscovery, useDiscoverySettings } from '~/hooks/useDiscovery';
import { searchFormSchema } from '~/utils/discovery';
import { toSearchRetestDraft } from '~/utils/search-retest';
import { CompositeBuilderPage } from '~/pages/CompositeBuilder/CompositeBuilderPage';
import { Button } from '~/components/ui/button';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';
import { SearchSettingsForm } from './components/SearchConfigCard';
import { SearchLiveActivity } from './components/SearchActivityCard';
import { SearchLeaderboardCard } from './components/LeaderboardCard';
import { SearchHistory } from './components/SearchHistory';
import { SearchNotifications } from './components/SearchNotifications';
import { SearchCandidateDialog } from './components/SearchCandidateDialog';

export function DiscoveryPage() {
  const [params, setParams] = useSearchParams();
  const parsedId = z.uuid().safeParse(params.get('session'));
  const parsedCandidate = z.uuid().safeParse(params.get('candidate'));
  const discovery = useSearchDiscovery(
    parsedId.success ? parsedId.data : null,
    parsedCandidate.success ? parsedCandidate.data : null,
  );
  const visibleBundle = discovery.unavailable ? null : discovery.bundle.data;
  const navigate = useNavigate();
  const form = useDiscoverySettings(visibleBundle?.session ?? null);
  const [preview, setPreview] = useState<SearchPreflightResponse | null>(null);
  const [newSeed, setNewSeed] = useState(false);
  const [reloadConfirmed, setReloadConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = visibleBundle?.session ?? null;
  const current = searchFormSchema.safeParse(form.watch());
  const matchesPreview =
    preview !== null &&
    current.success &&
    JSON.stringify(current.data) ===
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
      setPreview(changed);
      form.reset({ configuration: changed.configuration, evaluation: changed.evaluation });
    }
    setError(value instanceof Error ? value.message : 'Search request failed.');
  }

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

  const previewSearch = form.handleSubmit(
    (values) => {
      setError(null);
      const fingerprint = JSON.stringify(values);
      const input = newSeed
        ? {
            configuration: { ...values.configuration, seed: undefined },
            evaluation: values.evaluation,
          }
        : values;

      discovery.preview.mutate(input, {
        onSuccess: (response) => {
          if (JSON.stringify(form.getValues()) !== fingerprint) return;
          form.setValue('configuration.seed', response.configuration.seed);
          setNewSeed(false);
          setPreview(response);
        },
        onError: showError,
      });
    },
    () => {
      setError('Check the search settings before starting.');
    },
  );

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7">
      <header>
        <h1 className="text-3xl font-semibold">Discovery</h1>
        <p>Search, compare and build candidate strategies.</p>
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
      {discovery.syncState !== 'ready' && (
        <p role="status">
          {discovery.syncState === 'stale'
            ? 'Search is stale. Refresh before using controls.'
            : 'Checking Search state…'}
          <Button
            onClick={() => {
              void discovery.refresh();
            }}
          >
            Refresh Search
          </Button>
        </p>
      )}
      <SearchSettingsForm
        form={form}
        locked={locked}
        onEdit={() => {
          setPreview(null);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={locked || !checked || discovery.preview.isPending}
          onClick={() => {
            void previewSearch();
          }}
        >
          Preview search
        </Button>
        <Button
          disabled={locked}
          onClick={() => {
            setNewSeed(true);
            setPreview(null);
          }}
        >
          New seed
        </Button>
        <Button
          disabled={(locked && !discovery.uncertainStart) || !checked || !matchesPreview}
          onClick={() => {
            if (preview && matchesPreview)
              discovery.start.mutate(preview, {
                onSuccess: (response) => {
                  select(response.session.id);
                },
                onError: showError,
              });
          }}
        >
          {discovery.uncertainStart ? 'Retry Start' : 'Start search'}
        </Button>
      </div>
      {preview && (
        <p>
          Seed {preview.configuration.seed} · Valid domain {preview.domainSize} · Excluded domain{' '}
          {preview.excludedCount} · Warm-up {preview.requiredWarmupBars}
        </p>
      )}
      <div
        data-search-session={session?.id ?? ''}
        data-search-revision={session?.eventRevision ?? ''}
        data-search-status={session?.status ?? 'idle'}
      >
        <SearchLiveActivity
          session={session}
          disabled={!checked || busy}
          onControl={(action) => {
            discovery.control.mutate(action, { onError: showError });
          }}
        />
        <SearchLeaderboardCard
          candidates={visibleBundle?.leaderboard.items ?? []}
          disabled={!checked}
          onSelect={selectCandidate}
        />
      </div>
      {session?.status === 'failed' && session.retryInputMode !== null && (
        <div>
          <p>
            {session.retryInputMode === 'retained_snapshot'
              ? 'Retry reuses the retained input and versions.'
              : 'Retry reloads input. Candles can differ.'}
          </p>
          {session.retryInputMode === 'reload_input' && (
            <label>
              <input
                type="checkbox"
                checked={reloadConfirmed}
                onChange={(event) => {
                  setReloadConfirmed(event.target.checked);
                }}
              />
              I accept that candles can differ
            </label>
          )}
          <Button
            disabled={
              !checked || busy || (session.retryInputMode === 'reload_input' && !reloadConfirmed)
            }
            onClick={() => {
              if (session.retryInputMode)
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
            }}
          >
            Retry with the same settings
          </Button>
        </div>
      )}
      <SearchHistory
        page={discovery.history.data}
        onSelect={select}
        onActive={() => {
          select(null);
        }}
        onNext={discovery.nextHistory}
      />
      <SearchNotifications
        disabled={!checked}
        page={discovery.notifications.data}
        onOpen={(eventId, href) => {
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
      <SearchCandidateDialog
        savedName={discovery.save.data?.strategy.name ?? null}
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
      <aside aria-label="Composite Builder">
        <CompositeBuilderPage embedded />
      </aside>
    </section>
  );
}
