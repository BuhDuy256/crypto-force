import { pathToFileURL } from 'node:url';
import { parentPort } from 'node:worker_threads';
import type { EngineNewsSentimentItem, SearchEngineArtifactModule } from '@crypto-force/shared';

if (!parentPort) throw new Error('The Search entry must run in a worker thread.');
const port = parentPort;
const artifacts = new Map<string, SearchEngineArtifactModule>();

port.on(
  'message',
  (input: {
    taskId: number;
    artifactPath: string;
    definition: unknown;
    config: unknown;
    candles: Float64Array;
    newsItems?: readonly EngineNewsSentimentItem[] | undefined;
    cancelBuffer: SharedArrayBuffer;
  }) => {
    void (async () => {
      let artifact = artifacts.get(input.artifactPath);

      if (!artifact) {
        artifact = (await import(
          pathToFileURL(input.artifactPath).href
        )) as SearchEngineArtifactModule;
        artifacts.set(input.artifactPath, artifact);
      }
      const result = artifact.evaluateSearchCandidate({
        definition: input.definition,
        config: input.config,
        candles: input.candles,
        ...(input.newsItems ? { newsItems: input.newsItems } : {}),
        cancelFlag: new Int32Array(input.cancelBuffer),
      });

      port.postMessage({ taskId: input.taskId, result });
    })();
  },
);
