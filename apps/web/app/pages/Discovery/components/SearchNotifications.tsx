import type { SearchNotificationPage } from '@crypto-force/shared';
import { Button } from '~/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';

export function SearchNotifications({
  page,
  onOpen,
  disabled,
}: {
  page: SearchNotificationPage | undefined;
  onOpen: (eventId: string, href: string) => void;
  disabled: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Search notifications</CardTitle>
      </CardHeader>
      <CardContent>
        {page?.items.map((item) => (
          <p key={item.eventId}>
            <Button
              disabled={disabled}
              variant="link"
              onClick={() => {
                onOpen(item.eventId, item.href);
              }}
            >
              {item.terminalStatus} · {item.sessionId} · {item.readAt === null ? 'Unread' : 'Read'}
            </Button>
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
