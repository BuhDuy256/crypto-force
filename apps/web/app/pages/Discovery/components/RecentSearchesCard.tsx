import { useState } from 'react';
import type {
  SearchNotification,
  SearchNotificationPage,
  SearchSessionHistoryPage,
  SearchStatus,
} from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { SEARCH_METHOD_META } from '~/utils/discovery';

const STATUS_BADGE: Record<
  SearchStatus,
  { label: string; variant: 'success' | 'warning' | 'info' | 'destructive' | 'outline' }
> = {
  running: { label: 'Running', variant: 'success' },
  pausing: { label: 'Pausing', variant: 'warning' },
  paused: { label: 'Paused', variant: 'warning' },
  completed: { label: 'Completed', variant: 'info' },
  stopped: { label: 'Stopped by you', variant: 'outline' },
  failed: { label: 'Failed', variant: 'destructive' },
};

const TERMINAL_STATUS_BADGE: Record<
  SearchNotification['terminalStatus'],
  { label: string; variant: 'info' | 'outline' | 'destructive' }
> = {
  completed: { label: 'Completed', variant: 'info' },
  stopped: { label: 'Stopped by you', variant: 'outline' },
  failed: { label: 'Failed', variant: 'destructive' },
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatCount(value: string): string {
  if (/^\d+$/.test(value)) return BigInt(value).toLocaleString('en-US');

  return value;
}

export function RecentSearchesCard({
  historyPage,
  notificationsPage,
  disabled,
  onSelectSession,
  onReturnToActive,
  onNextHistory,
  onOpenNotification,
}: {
  historyPage: SearchSessionHistoryPage | undefined;
  notificationsPage: SearchNotificationPage | undefined;
  disabled: boolean;
  onSelectSession: (id: string) => void;
  onReturnToActive: () => void;
  onNextHistory: () => void;
  onOpenNotification: (eventId: string, href: string) => void;
}) {
  const [tab, setTab] = useState<'history' | 'alerts'>('history');
  const historyItems = historyPage?.items ?? [];
  const alertItems = notificationsPage?.items ?? [];
  const unreadCount = alertItems.filter((item) => item.readAt === null).length;

  return (
    <Card className="min-w-0">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value === 'alerts' ? 'alerts' : 'history');
        }}
        className="gap-0"
      >
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>Recent searches</CardTitle>
            <TabsList aria-label="Recent searches views">
              <TabsTrigger value="history" className="min-h-8 px-3 py-1 text-xs">
                History
              </TabsTrigger>
              <TabsTrigger value="alerts" className="min-h-8 px-3 py-1 text-xs">
                Alerts
                {unreadCount > 0 && (
                  <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                    {unreadCount}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="cursor-pointer"
            onClick={onReturnToActive}
          >
            Return to active search
          </Button>
        </CardHeader>

        <CardContent className="pt-2">
          <TabsContent value="history" forceMount className="gap-3 data-[state=inactive]:hidden">
            {historyItems.length === 0 ? (
              <div className="rounded-lg border border-dashed bg-muted/20 p-5 text-sm text-muted-foreground">
                No past search sessions yet. Completed, stopped, and failed runs will appear here.
              </div>
            ) : (
              <ul className="divide-y rounded-lg border">
                {historyItems.map((session) => {
                  const badge = STATUS_BADGE[session.status];
                  const methodLabel = SEARCH_METHOD_META[session.configuration.method].label;

                  return (
                    <li
                      key={session.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          <span className="font-medium">{methodLabel}</span>
                          <Badge variant="outline" className="whitespace-nowrap">
                            {session.evaluation.pair} {session.evaluation.timeframe}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                          <span>{formatTimestamp(session.createdAt)}</span>
                          <span>{formatCount(session.progress.evaluated)} evaluated</span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="cursor-pointer"
                        onClick={() => {
                          onSelectSession(session.id);
                        }}
                      >
                        View
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {historyPage?.nextCursor && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="cursor-pointer"
                  onClick={onNextHistory}
                >
                  Next history page
                </Button>
              </div>
            )}
          </TabsContent>

          <TabsContent value="alerts" forceMount className="gap-3 data-[state=inactive]:hidden">
            {alertItems.length === 0 ? (
              <div className="rounded-lg border border-dashed bg-muted/20 p-5 text-sm text-muted-foreground">
                No search alerts yet. Finished or failed runs will notify you here.
              </div>
            ) : (
              <ul className="divide-y rounded-lg border">
                {alertItems.map((item) => {
                  const badge = TERMINAL_STATUS_BADGE[item.terminalStatus];
                  const isUnread = item.readAt === null;

                  return (
                    <li
                      key={item.eventId}
                      className={`flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm ${
                        isUnread ? 'bg-muted/25' : ''
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {isUnread && <Badge variant="warning">Unread</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {formatTimestamp(item.createdAt)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="cursor-pointer"
                        disabled={disabled}
                        onClick={() => {
                          onOpenNotification(item.eventId, item.href);
                        }}
                      >
                        Open
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </TabsContent>
        </CardContent>
      </Tabs>
    </Card>
  );
}
