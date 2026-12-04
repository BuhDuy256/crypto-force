import { useEffect, useRef } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  controlDiscovery,
  getDiscoveryLeaderboard,
  getDiscoverySession,
  startDiscovery,
} from '~/api/discovery';
import type { DiscoverySession } from '~/utils/discovery';

export function useDiscovery() {
  const client = useQueryClient();
  const changing = useIsMutating({ mutationKey: ['discovery'] }) > 0;
  const session = useQuery({
    queryKey: ['discovery', 'session'],
    queryFn: ({ signal }) => getDiscoverySession(signal),
    enabled: !changing,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 1000 : false),
  });
  const leaderboard = useQuery({
    queryKey: ['discovery', 'leaderboard'],
    queryFn: ({ signal }) => getDiscoveryLeaderboard(signal),
    enabled: !changing,
    refetchInterval: session.data?.status === 'running' ? 1000 : false,
  });
  const previous = useRef<DiscoverySession['status'] | undefined>(undefined);

  useEffect(() => {
    const status = session.data?.status;

    if (previous.current === 'running' && (status === 'completed' || status === 'failed')) {
      toast(status === 'completed' ? 'Discovery search completed.' : 'Discovery search failed.');
      void client.invalidateQueries({ queryKey: ['discovery', 'leaderboard'] });
    }
    previous.current = status;
  }, [session.data?.status, client]);

  async function update(value: DiscoverySession) {
    await client.cancelQueries({ queryKey: ['discovery'] });
    client.setQueryData(['discovery', 'session'], value);
    await client.invalidateQueries({ queryKey: ['discovery', 'leaderboard'] });
    toast(
      value.status === 'running'
        ? 'Search running. The first enabled limit will stop the search.'
        : `${value.status === 'paused' ? 'Paused' : 'Stopped'} after ${value.evaluated} candidates.`,
    );
  }

  const start = useMutation({
    mutationKey: ['discovery'],
    mutationFn: startDiscovery,
    onMutate: () => client.cancelQueries({ queryKey: ['discovery'] }),
    onSuccess: update,
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey: ['discovery'] }),
  });
  const control = useMutation({
    mutationKey: ['discovery'],
    mutationFn: controlDiscovery,
    onMutate: () => client.cancelQueries({ queryKey: ['discovery'] }),
    onSuccess: update,
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey: ['discovery'] }),
  });

  return { session, leaderboard, start, control };
}
