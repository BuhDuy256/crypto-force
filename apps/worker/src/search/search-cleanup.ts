import type { Logger } from 'pino';

export function createSearchCleanup(options: {
  repository: { sweep(limit: number): Promise<number> };
  logger: Logger;
}): { start(): void; stop(): Promise<void>; sweep(): Promise<number> } {
  let active: Promise<number> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function drain(): Promise<number> {
    let total = 0;
    let deleted: number;

    do {
      deleted = await options.repository.sweep(100);
      total += deleted;
    } while (deleted === 100);
    options.logger.info(
      { code: 'SEARCH_CLEANUP_COMPLETE', deleted: total },
      'The Search cleanup completed.',
    );

    return total;
  }

  function sweep(): Promise<number> {
    active ??= drain().finally(() => {
      active = undefined;
    });

    return active;
  }

  function run(): void {
    void sweep().catch(() => {
      options.logger.error({ code: 'SEARCH_CLEANUP_FAILED' }, 'The Search cleanup failed.');
    });
  }

  return {
    sweep,
    start() {
      if (timer) return;
      timer = setInterval(run, 3600000);
      run();
    },
    async stop() {
      clearInterval(timer);
      timer = undefined;
      await active;
    },
  };
}
