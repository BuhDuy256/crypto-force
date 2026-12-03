import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  const session = useQuery({
    queryKey: ['discovery', 'session'],
    queryFn: getDiscoverySession,
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 1000 : false),
  });
  const leaderboard = useQuery({
    queryKey: ['discovery', 'leaderboard'],
    queryFn: getDiscoveryLeaderboard,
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
    client.setQueryData(['discovery', 'session'], value);
    await client.invalidateQueries({ queryKey: ['discovery', 'leaderboard'] });
    toast(
      value.status === 'running'
        ? 'Search running. The first enabled limit will stop the search.'
        : `${value.status === 'paused' ? 'Paused' : 'Stopped'} after ${value.evaluated} candidates.`,
    );
  }
  const start = useMutation({
    mutationFn: startDiscovery,
    onSuccess: update,
    onError: (error) => toast.error(error.message),
  });
  const control = useMutation({
    mutationFn: controlDiscovery,
    onSuccess: update,
    onError: (error) => toast.error(error.message),
  });
  return { session, leaderboard, start, control };
}
