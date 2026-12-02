import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { parentPort } from 'node:worker_threads';
import { ENGINE_VERSION, runBacktest } from '@crypto-force/engine';

if (!parentPort) {
  throw new Error('The engine benchmark worker must run inside a worker thread.');
}

const port = parentPort;

port.on('message', ({ id, candles, strategy, config }) => {
  const startedAt = performance.now();
  const output = runBacktest({ candles, strategy, config });
  const durationMs = performance.now() - startedAt;

  const summaryHash = createHash('sha256').update(JSON.stringify(output.summary)).digest('hex');
  const sumTradeNetPnl = output.trades.reduce((sum, trade) => sum + trade.netPnlUsd, 0);
  const finalEquity =
    output.equityCurve.length > 0
      ? output.equityCurve[output.equityCurve.length - 1].accountValueUsd
      : config.capitalUsd;
  const s = output.summary;
  const accountingMaxDelta = Math.max(
    Math.abs(s.grossPnlUsd - s.totalFeeUsd - s.totalSlippageUsd - s.netPnlUsd),
    Math.abs(config.capitalUsd + sumTradeNetPnl - finalEquity),
  );

  port.postMessage({
    id,
    durationMs,
    candleCount: output.candleCount,
    tradeCount: output.trades.length,
    summaryHash,
    accountingMaxDelta,
    engineVersion: ENGINE_VERSION,
  });
});
