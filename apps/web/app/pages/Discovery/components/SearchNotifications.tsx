import type { SearchNotification, SearchNotificationPage } from '@crypto-force/shared';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';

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

export function SearchNotifications({
  page,
  onOpen,
  disabled,
}: {
  page: SearchNotificationPage | undefined;
  onOpen: (eventId: string, href: string) => void;
  disabled: boolean;
}) {
  const items = page?.items ?? [];

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Search notifications</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-muted/20 p-5 text-sm text-muted-foreground">
            No search notifications yet. Finished or failed runs will notify you here.
          </div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {items.map((item) => {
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
                    disabled={disabled}
                    onClick={() => {
                      onOpen(item.eventId, item.href);
                    }}
                  >
                    Open
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
