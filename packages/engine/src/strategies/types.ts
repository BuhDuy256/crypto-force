import type {
  EngineCandle,
  EngineExitSignal,
  EngineNewsSentimentItem,
  EngineSignal,
} from '@crypto-force/shared';

export type StrategyOverlayTone =
  'primary' | 'secondary' | 'upper' | 'lower' | 'support' | 'resistance';

export interface StrategyOverlayPoint {
  readonly openTime: number;
  readonly value: number;
}

export interface StrategyOverlaySeries {
  readonly id: string;
  readonly label: string;
  readonly tone: StrategyOverlayTone;
  readonly points: readonly StrategyOverlayPoint[];
}

export type StrategyIndicatorValues = Readonly<Record<string, number | string | null>>;

export interface StrategySignalExplanation {
  readonly signal: EngineSignal;
  readonly reason: string;
  readonly indicators?: StrategyIndicatorValues | undefined;
}

export interface StrategyDefinitionSchema<TDef extends StrategyDefinitionLike> {
  safeParse(
    input: unknown,
  ):
    | { readonly success: true; readonly data: TDef }
    | {
        readonly success: false;
        readonly error: { readonly issues: readonly { readonly message: string }[] };
      };
}

export interface StrategyPluginLookup {
  get(kind: string): StrategyPlugin | undefined;
  require(kind: string): StrategyPlugin;
}

export interface StrategyExecutionContext {
  readonly newsItems?: readonly EngineNewsSentimentItem[] | undefined;
  readonly registry?: StrategyPluginLookup | undefined;
}

export interface StrategyDefinitionLike {
  readonly kind: string;
  readonly allowShort?: boolean;
  readonly stopLossPercent?: number | null;
  readonly takeProfitPercent?: number | null;
}

export interface StrategyPlugin<TDef extends StrategyDefinitionLike = StrategyDefinitionLike> {
  readonly kind: TDef['kind'];
  readonly definitionSchema?: StrategyDefinitionSchema<TDef> | undefined;
  readonly defaultAllowShort?: boolean | undefined;
  readonly searchParameterOrder?: readonly string[] | undefined;
  getWarmupBars(definition: TDef, context?: StrategyExecutionContext): number;
  getRequiredNewsLookbackHours?(
    definition: TDef,
    context?: StrategyExecutionContext,
  ): number | null;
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
  getOverlays?(
    candles: readonly EngineCandle[],
    definition: TDef,
    context?: StrategyExecutionContext,
  ): StrategyOverlaySeries[];
  explainSignals?(
    candles: readonly EngineCandle[],
    definition: TDef,
    context?: StrategyExecutionContext,
  ): (StrategySignalExplanation | null)[];
}
