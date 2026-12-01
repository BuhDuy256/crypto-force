import type { EngineCandle, EngineExitSignal, EngineSignal } from '@crypto-force/shared';

export interface StrategyDefinitionLike {
  readonly kind: string;
  readonly allowShort?: boolean;
  readonly stopLossPercent?: number | null;
  readonly takeProfitPercent?: number | null;
}

export interface StrategyPlugin<TDef extends StrategyDefinitionLike = StrategyDefinitionLike> {
  readonly kind: TDef['kind'];
  getWarmupBars(definition: TDef): number;
  generateSignals(candles: readonly EngineCandle[], definition: TDef): EngineSignal[];
  generateExitSignals?(candles: readonly EngineCandle[], definition: TDef): EngineExitSignal[];
}
