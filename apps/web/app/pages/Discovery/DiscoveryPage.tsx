import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useDiscovery } from '~/hooks/useDiscovery';
import { useStrategyList } from '~/hooks/useStrategies';
import { Alert, AlertTitle, AlertDescription } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import {
  discoveryConfigSchema,
  type DiscoveryCandidate,
  type DiscoveryConfig,
} from '~/utils/discovery';
import { CompositeBuilderPage } from '~/pages/CompositeBuilder/CompositeBuilderPage';
import { SearchConfigCard } from './components/SearchConfigCard';
import { SearchActivityCard } from './components/SearchActivityCard';
import { LeaderboardCard } from './components/LeaderboardCard';

export function DiscoveryPage() {
  const discovery = useDiscovery();
  const library = useStrategyList();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);

  if (discovery.session.isPending)
    return (
      <p role="status" className="p-7">
        Loading Discovery…
      </p>
    );

  if (!discovery.session.data)
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load Discovery</AlertTitle>
        <AlertDescription>
          {discovery.session.error.message}
          <Button
            onClick={() => {
              void discovery.session.refetch();
            }}
          >
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );

  return (
    <>
      {library.isError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the Strategy library</AlertTitle>
          <AlertDescription>
            {library.error.message}
            <Button
              onClick={() => {
                void library.refetch();
              }}
            >
              Retry library
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <DiscoveryWorkspace
        discovery={discovery}
        retest={(candidate) => {
          if (!library.data) {
            toast.error('Load the Strategy library before opening a candidate.');

            return;
          }
          const match = library.data.items.find(
            (item) =>
              item.name === candidate.name &&
              item.executableDefinition != null &&
              JSON.stringify(item.executableDefinition) === JSON.stringify(candidate.definition),
          );

          void navigate(
            match ? `/backtest?strategy=${encodeURIComponent(match.id)}` : '/backtest',
            {
              state: match
                ? { from: 'the Discovery leaderboard' }
                : {
                    from: 'the Discovery leaderboard',
                    strategyName: candidate.name,
                    unsavedRules: candidate.rules,
                    unsavedDefinition: candidate.definition,
                  },
            },
          );
        }}
        retestDisabled={!library.data}
        open={open}
        setOpen={setOpen}
      />
    </>
  );
}

function DiscoveryWorkspace({
  discovery,
  retest,
  retestDisabled,
  open,
  setOpen,
}: {
  discovery: ReturnType<typeof useDiscovery>;
  retest: (candidate: DiscoveryCandidate) => void;
  retestDisabled: boolean;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const session = discovery.session.data;
  const form = useForm<DiscoveryConfig>({
    resolver: zodResolver(discoveryConfigSchema),
    ...(session ? { defaultValues: session.config } : {}),
    mode: 'onChange',
    shouldFocusError: false,
  });

  if (!session) return null;
  const busy = discovery.start.isPending || discovery.control.isPending;
  const locked = busy || session.status === 'running' || session.status === 'paused';
  const start = form.handleSubmit(
    (values) => {
      discovery.start.mutate(values);
    },
    (errors) => {
      setOpen(true);
      toast.error('Check the search settings before starting.');
      requestAnimationFrame(() => {
        const key = (['candidates', 'minutes', 'stagnant'] as const).find((field) => errors[field]);

        if (key) {
          if (form.getValues(key) === null) document.getElementById(`enable-${key}`)?.focus();
          else form.setFocus(key);
        }
      });
    },
  );

  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-6 p-4 sm:p-7">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Discovery</h1>
        <p className="text-sm text-muted-foreground">
          Search, compare and build candidate strategies.
        </p>
      </header>
      <SearchConfigCard form={form} open={open} setOpen={setOpen} locked={locked} />
      <SearchActivityCard
        session={session}
        busy={busy}
        onStart={() => {
          void start();
        }}
        onControl={(action) => {
          discovery.control.mutate(action);
        }}
        onRetry={() => {
          form.reset(session.config);
          discovery.start.mutate(session.config);
        }}
      />
      <div className="grid items-start gap-6 min-[1080px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          {discovery.leaderboard.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load Leaderboard</AlertTitle>
              <AlertDescription>
                {discovery.leaderboard.error.message}
                <Button
                  onClick={() => {
                    void discovery.leaderboard.refetch();
                  }}
                >
                  Retry leaderboard
                </Button>
              </AlertDescription>
            </Alert>
          ) : discovery.leaderboard.isPending ? (
            <p role="status">Loading Leaderboard…</p>
          ) : (
            <LeaderboardCard
              candidates={discovery.leaderboard.data}
              onRetest={retest}
              onSetup={() => {
                setOpen(true);
                requestAnimationFrame(() => {
                  const settings = document.getElementById('discovery-settings');

                  settings?.scrollIntoView({ block: 'center' });
                  settings?.querySelector<HTMLInputElement>('input:checked')?.focus();
                });
              }}
              retestDisabled={retestDisabled}
            />
          )}
        </div>
        <aside
          className="min-w-0 min-[1080px]:sticky min-[1080px]:top-6"
          aria-labelledby="discovery-composite-heading"
        >
          <CompositeBuilderPage embedded />
        </aside>
      </div>
    </section>
  );
}
