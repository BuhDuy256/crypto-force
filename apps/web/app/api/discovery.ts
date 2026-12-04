import { z } from 'zod';
import {
  discoveryCandidateSchema,
  discoverySessionSchema,
  type DiscoveryConfig,
} from '~/utils/discovery';

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`/api/discovery/${path}`, init);
  const body: unknown = await response.json();

  if (!response.ok) {
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(body);

    throw new Error(error.success ? error.data.error.message : 'The Discovery request failed.');
  }

  return body;
}

export async function getDiscoverySession(signal?: AbortSignal) {
  return discoverySessionSchema.parse(await request('session', signal ? { signal } : undefined));
}
export async function getDiscoveryLeaderboard(signal?: AbortSignal) {
  return z
    .array(discoveryCandidateSchema)
    .parse(await request('leaderboard', signal ? { signal } : undefined));
}
export async function startDiscovery(config: DiscoveryConfig) {
  return discoverySessionSchema.parse(
    await request('session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(config),
    }),
  );
}
export async function controlDiscovery(action: 'pause' | 'resume' | 'stop') {
  return discoverySessionSchema.parse(await request(`session/${action}`, { method: 'POST' }));
}
