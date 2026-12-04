import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'services/backtest-worker-thread': 'src/services/backtest-worker-thread.ts',
    'search/search-worker-thread': 'src/search/search-worker-thread.ts',
  },
  format: 'esm',
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Workspace packages export TypeScript source, so they are bundled into the build.
  noExternal: [/^@crypto-force\//],
});
