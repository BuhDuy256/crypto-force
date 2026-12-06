import type {
  EngineCandle,
  EngineExitSignal,
  EngineNewsSentimentItem,
  EngineSignal,
} from '@crypto-force/shared';

export interface StrategyExecutionContext {
  readonly newsItems?: readonly EngineNewsSentimentItem[] | undefined;
}

export interface StrategyDefinitionLike {
  readonly kind: string;
  readonly allowShort?: boolean;
  readonly stopLossPercent?: number | null;
  readonly takeProfitPercent?: number | null;
}

export interface StrategyPlugin<TDef extends StrategyDefinitionLike = StrategyDefinitionLike> {
  readonly kind: TDef['kind'];
  getWarmupBars(definition: TDef): number;
  generateSignals(
    candles: readonly EngineCandle[],
    definition: TDef,
    context?: StrategyExecutionContext,
  ): EngineSignal[];
  generateExitSignals?(
    candles: readonly EngineCandle[],
    definition: TDef,
    context?: StrategyExecutionContext,
  ): EngineExitSignal[];
}
