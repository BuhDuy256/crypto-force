import { http, HttpResponse } from 'msw';
import { discoveryConfigSchema, type DiscoverySession } from '../app/utils/discovery';
import { seedDiscoveryCandidates } from './fixtures/discovery';

function initialSession(): DiscoverySession {
  return {
    status: 'idle',
    config: { method: 'random', candidates: 500, minutes: 60, stagnant: 50 },
    evaluated: 0,
    rounds: 0,
    minutes: 0,
    stagnant: 0,
    reason: null,
    best: null,
  };
}

let session = initialSession();
let tickAt = 0;
const candidates = seedDiscoveryCandidates();

export function resetDiscoveryMockState(): void {
  session = initialSession();
  tickAt = 0;
}

function advance(): void {
  if (session.status !== 'running') return;
  const ticks = Math.max(0, Math.floor((Date.now() - tickAt) / 1000));

  for (let tick = 0; tick < ticks && session.status === 'running'; tick++) {
    tickAt += 1000;
    session.rounds++;
    session.minutes++;
    session.evaluated = Math.min(session.evaluated + 25, session.config.candidates ?? Infinity);
    session.stagnant = Math.max(0, session.rounds - 1);
    session.best = candidates[0] ?? null;
    const { config } = session;

    if (config.method === 'genetic' && config.candidates !== null && config.candidates < 100) {
      session.status = 'failed';
      session.reason = 'The Genetic demo failed. Use at least 100 candidates or another method.';
    } else if (config.candidates !== null && session.evaluated >= config.candidates) {
      session.status = 'completed';
      session.reason = `Reached ${config.candidates} candidates evaluated.`;
    } else if (config.minutes !== null && session.minutes >= config.minutes) {
      session.status = 'completed';
      session.reason = `Reached ${config.minutes} minutes of search time.`;
    } else if (config.stagnant !== null && session.stagnant >= config.stagnant) {
      session.status = 'completed';
      session.reason = `Reached ${config.stagnant} rounds without improvement.`;
    }
  }
}

function conflict() {
  return HttpResponse.json(
    { error: { message: 'The session state does not permit this action.' } },
    { status: 409 },
  );
}

export const discoveryHandlers = [
  http.get('/api/discovery/session', () => {
    advance();

    return HttpResponse.json(session);
  }),
  http.get('/api/discovery/leaderboard', () => {
    advance();

    return HttpResponse.json(
      session.evaluated === 0 ? [] : candidates.slice(0, Math.min(10, session.evaluated)),
    );
  }),
  http.post('/api/discovery/session', async ({ request }) => {
    const body: unknown = await request.json();

    advance();

    if (session.status === 'running' || session.status === 'paused') return conflict();
    const parsed = discoveryConfigSchema.safeParse(body);

    if (!parsed.success)
      return HttpResponse.json(
        { error: { message: 'The search settings are invalid.' } },
        { status: 400 },
      );
    session = { ...initialSession(), config: parsed.data, status: 'running' };
    tickAt = Date.now();

    return HttpResponse.json(session, { status: 201 });
  }),
  ...(['pause', 'resume', 'stop'] as const).map((action) =>
    http.post(`/api/discovery/session/${action}`, () => {
      advance();

      if (
        action === 'resume'
          ? session.status !== 'paused'
          : action === 'pause'
            ? session.status !== 'running'
            : !['running', 'paused'].includes(session.status)
      )
        return conflict();
      session.status = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'stopped';
      tickAt = Date.now();

      if (action === 'stop')
        session.reason = `Stopped after ${session.evaluated} candidates evaluated.`;

      return HttpResponse.json(session);
    }),
  ),
];
