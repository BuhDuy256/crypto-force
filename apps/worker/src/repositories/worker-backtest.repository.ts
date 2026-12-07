import {
  backtestRunSchema,
  type BacktestRun,
  type BacktestPriceCandle,
  type EngineBacktestOutput,
} from '@crypto-force/shared';
import type { Pool } from 'pg';

interface WorkerBacktestSnapshot {
  run: BacktestRun;
  definition: unknown;
  cancelRequested: boolean;
}

interface WorkerBacktestOutput {
  engine: EngineBacktestOutput;
  supportLevel: number;
  resistanceLevel: number;
  priceSeries: BacktestPriceCandle[];
}

interface OrphanCandidate {
  run: BacktestRun;
  userId: string;
  heartbeatStale: boolean;
  runtimeExceeded: boolean;
}

function dateString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();

  if (typeof value === 'string') return value;
  throw new Error('The run timestamp is invalid.');
}

function runFromRow(row: Record<string, unknown>): BacktestRun {
  return backtestRunSchema.parse({
    id: row.id,
    status: row.status,
    progressPercent: row.progress_percent,
    strategyId: row.strategy_id,
    strategyName: row.strategy_name_snapshot,
    strategyVersion: row.strategy_version_snapshot,
    strategyKind: row.strategy_kind_snapshot,
    rules: row.rules_snapshot,
    pair: row.pair,
    timeframe: row.timeframe,
    from: dateString(row.from_date).slice(0, 10),
    to: dateString(row.to_date).slice(0, 10),
    capitalUsd: Number(row.capital_usd),
    feePercent: Number(row.fee_percent),
    slippageBps: row.slippage_bps,
    startedAt: dateString(row.started_at),
    endedAt: row.ended_at === null ? null : dateString(row.ended_at),
    resultLabel:
      row.status === 'completed'
        ? 'Completed'
        : row.status === 'failed'
          ? 'Failed'
          : row.status === 'cancelled'
            ? 'Cancelled'
            : 'Running',
    failureReason: row.failure_reason,
  });
}

export function createWorkerBacktestRepository(pool: Pool) {
  return {
    async loadRunningSnapshot(
      runId: string,
      userId: string,
    ): Promise<WorkerBacktestSnapshot | null> {
      const result = await pool.query<Record<string, unknown>>(
        `SELECT *, to_char(from_date, 'YYYY-MM-DD') AS from_date,
        to_char(to_date, 'YYYY-MM-DD') AS to_date
        FROM backtest_runs WHERE id = $1 AND user_id = $2 AND status = 'running'`,
        [runId, userId],
      );
      const row = result.rows[0];

      return row
        ? {
            run: runFromRow(row),
            definition: row.executable_definition_snapshot,
            cancelRequested: row.cancel_requested_at !== null,
          }
        : null;
    },
    async loadRun(runId: string): Promise<BacktestRun | null> {
      const result = await pool.query<Record<string, unknown>>(
        `SELECT *, to_char(from_date, 'YYYY-MM-DD') AS from_date,
        to_char(to_date, 'YYYY-MM-DD') AS to_date FROM backtest_runs WHERE id = $1`,
        [runId],
      );

      return result.rows[0] ? runFromRow(result.rows[0]) : null;
    },
    async updateProgressAndHeartbeat(
      runId: string,
      progressPercent: number,
      now: Date,
    ): Promise<boolean> {
      const result = await pool.query(
        "UPDATE backtest_runs SET progress_percent = GREATEST(progress_percent, $2), last_heartbeat_at = $3 WHERE id = $1 AND status = 'running'",
        [runId, Math.floor(progressPercent), now],
      );

      return result.rowCount === 1;
    },
    async isCancelRequested(runId: string): Promise<boolean> {
      const result = await pool.query<{ requested: boolean }>(
        "SELECT cancel_requested_at IS NOT NULL AS requested FROM backtest_runs WHERE id = $1 AND status = 'running'",
        [runId],
      );

      return result.rows[0]?.requested === true;
    },
    async commitCompleted(
      runId: string,
      output: WorkerBacktestOutput,
      endedAt: Date,
    ): Promise<boolean> {
      const client = await pool.connect();

      try {
        await client.query('BEGIN');
        const { engine } = output;
        const s = engine.summary;
        const updated = await client.query(
          `UPDATE backtest_runs SET status = 'completed', progress_percent = 100,
          ended_at = $2, last_heartbeat_at = $2, cancel_requested_at = NULL, engine_version = $3,
          candle_first_time = $4, candle_last_time = $5, candle_count = $6, missing_candle_count = $7,
          net_return_usd = $8, net_return_percent = $9, max_drawdown_usd = $10, max_drawdown_percent = $11,
          win_rate_percent = $12, winning_trades = $13, total_trades = $14, score = $15, profit_factor = $16,
          sharpe_ratio = $17, gross_pnl_usd = $18, total_fee_usd = $19, total_slippage_usd = $20,
          net_pnl_usd = $21, buy_and_hold_percent = $22
          WHERE id = $1 AND status = 'running'`,
          [
            runId,
            endedAt,
            engine.engineVersion,
            engine.firstCandleTimeMs,
            engine.lastCandleTimeMs,
            engine.candleCount,
            engine.missingCandleCount,
            s.netReturnUsd,
            s.netReturnPercent,
            s.maxDrawdownUsd,
            s.maxDrawdownPercent,
            s.winRatePercent,
            s.winningTrades,
            s.totalTrades,
            s.score,
            s.profitFactor,
            s.sharpeRatio,
            s.grossPnlUsd,
            s.totalFeeUsd,
            s.totalSlippageUsd,
            s.netPnlUsd,
            s.buyAndHoldPercent,
          ],
        );

        if (updated.rowCount !== 1) {
          await client.query('ROLLBACK');

          return false;
        }
        await client.query(
          `INSERT INTO backtest_trades
          (run_id, trade_index, side, opened_time_sec, closed_time_sec, entry_price, exit_price, stop_loss,
           take_profit, quantity, gross_pnl_usd, fee_usd, slippage_usd, net_pnl_usd, pnl_percent, close_reason)
          SELECT $1, "index", side, FLOOR("openedTimeMs" / 1000), FLOOR("closedTimeMs" / 1000), "entryPrice", "exitPrice",
            "stopLoss", "takeProfit", quantity, "grossPnlUsd", "feeUsd", "slippageUsd", "netPnlUsd", "pnlPercent", "closeReason"
          FROM jsonb_to_recordset($2::jsonb) AS t("index" integer, side text, "openedTimeMs" numeric,
            "closedTimeMs" numeric, "entryPrice" numeric, "exitPrice" numeric, "stopLoss" numeric,
            "takeProfit" numeric, quantity numeric, "grossPnlUsd" numeric, "feeUsd" numeric,
            "slippageUsd" numeric, "netPnlUsd" numeric, "pnlPercent" numeric, "closeReason" text)`,
          [runId, JSON.stringify(engine.trades)],
        );
        await client.query(
          `INSERT INTO backtest_run_series (run_id, equity_curve_json, assumptions_json, support_level, resistance_level, price_series_json)
          VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6::jsonb)`,
          [
            runId,
            JSON.stringify(engine.equityCurve),
            JSON.stringify(engine.assumptions),
            output.supportLevel,
            output.resistanceLevel,
            JSON.stringify(output.priceSeries),
          ],
        );
        await client.query('COMMIT');

        return true;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async commitFailed(
      runId: string,
      failureCode: string,
      failureReason: string,
      endedAt: Date,
      guard?: { staleBefore: Date; maxStartedBefore: Date; queueMissing: boolean },
    ): Promise<boolean> {
      const result = await pool.query(
        `UPDATE backtest_runs SET status = 'failed', failure_code = $2, failure_reason = $3,
          ended_at = $4, cancel_requested_at = NULL WHERE id = $1 AND status = 'running'
          AND ($5::boolean OR (last_heartbeat_at IS NOT NULL AND last_heartbeat_at < $6) OR started_at < $7)`,
        [
          runId,
          failureCode,
          failureReason,
          endedAt,
          guard?.queueMissing ?? true,
          guard?.staleBefore ?? endedAt,
          guard?.maxStartedBefore ?? endedAt,
        ],
      );

      return result.rowCount === 1;
    },
    async commitCancelled(runId: string, endedAt: Date): Promise<boolean> {
      const result = await pool.query(
        "UPDATE backtest_runs SET status = 'cancelled', ended_at = $2, cancel_requested_at = NULL WHERE id = $1 AND status = 'running'",
        [runId, endedAt],
      );

      return result.rowCount === 1;
    },
    async findOrphanedRunningRuns(
      staleBefore: Date,
      maxStartedBefore: Date,
    ): Promise<OrphanCandidate[]> {
      const result = await pool.query<Record<string, unknown>>(
        `SELECT *, to_char(from_date, 'YYYY-MM-DD') AS from_date,
        to_char(to_date, 'YYYY-MM-DD') AS to_date,
        (last_heartbeat_at IS NOT NULL AND last_heartbeat_at < $1) AS heartbeat_stale, started_at < $2 AS runtime_exceeded
        FROM backtest_runs WHERE status = 'running' AND (started_at < $1 OR started_at < $2)`,
        [staleBefore, maxStartedBefore],
      );

      return result.rows.map((row) => {
        if (typeof row.user_id !== 'string') throw new Error('The run owner is invalid.');

        return {
          run: runFromRow(row),
          userId: row.user_id,
          heartbeatStale: row.heartbeat_stale === true,
          runtimeExceeded: row.runtime_exceeded === true,
        };
      });
    },
  };
}

export type WorkerBacktestRepository = ReturnType<typeof createWorkerBacktestRepository>;
