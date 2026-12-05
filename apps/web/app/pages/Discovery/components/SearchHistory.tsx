import type { SearchSessionHistoryPage } from '@crypto-force/shared';
import { Button } from '~/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '~/components/ui/card';

export function SearchHistory({
  page,
  onSelect,
  onActive,
  onNext,
}: {
  page: SearchSessionHistoryPage | undefined;
  onSelect: (id: string) => void;
  onActive: () => void;
  onNext: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Search history</CardTitle>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={onActive}>
          Return to active search
        </Button>
        {page?.items.map((session) => (
          <p key={session.id}>
            <Button
              variant="link"
              onClick={() => {
                onSelect(session.id);
              }}
            >
              {session.id} · {session.status}
            </Button>
          </p>
        ))}
        <Button disabled={!page?.nextCursor} onClick={onNext}>
          Next history page
        </Button>
      </CardContent>
    </Card>
  );
}
