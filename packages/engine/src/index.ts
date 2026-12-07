export { calculateEma, calculateSma } from './indicators/moving-average';
export { calculateRsi } from './indicators/rsi';
export { calculateBollingerBands } from './indicators/bollinger-bands';
export type { BollingerBandPoint } from './indicators/bollinger-bands';
export { calculateSupportResistance } from './indicators/support-resistance';
export type { SupportResistancePoint } from './indicators/support-resistance';

export type {
  StrategyDefinitionLike,
  StrategyDefinitionSchema,
  StrategyExecutionContext,
  StrategyIndicatorValues,
  StrategyOverlayPoint,
  StrategyOverlaySeries,
  StrategyOverlayTone,
  StrategyPlugin,
  StrategyPluginLookup,
  StrategySignalExplanation,
} from './strategies/types';
export { createCompositeStrategy } from './strategies/composite.strategy';
export { maCrossoverStrategy } from './strategies/ma-crossover.strategy';
export { newsSentimentStrategy } from './strategies/news-sentiment.strategy';
export { rsiStrategy } from './strategies/rsi.strategy';
export { bollingerBandsStrategy } from './strategies/bollinger-bands.strategy';
export { supportResistanceStrategy } from './strategies/support-resistance.strategy';
export { ruleSetStrategy } from './strategies/rule-set.strategy';
export { macdStrategy } from './strategies/macd.strategy';
export {
  StrategyRegistry,
  createDefaultStrategyRegistry,
  defaultStrategyRegistry,
} from './strategies/registry';

export {
  DEFAULT_WEIGHTED_SIGNAL_THRESHOLD,
  SignalCombinerRegistry,
  combineSignalAtBar,
  createDefaultSignalCombinerRegistry,
  defaultSignalCombinerRegistry,
  evaluateCompositeSignals,
  normalizeCompositeWeights,
} from './combinations/combine-signals';
export type {
  CompositeEvaluationResult,
  SignalCombineOptions,
  SignalCombiner,
} from './combinations/combine-signals';

export { BacktestEngineError, validateCandles } from './backtesting/validate-candles';
export type {
  BacktestEngineErrorCode,
  ValidatedCandlesResult,
} from './backtesting/validate-candles';
export { ENGINE_VERSION, runBacktest } from './backtesting/run-backtest';
export type { RunBacktestInput, RunBacktestOptions } from './backtesting/run-backtest';

export { calculateBacktestScore, evaluateBacktest } from './evaluation/evaluate-backtest';
export type { EvaluateBacktestInput } from './evaluation/evaluate-backtest';

export { createSearchSpace } from './search/search-space';
export { canonicalSearchIdentity } from './search/canonical-identity';
export { searchCandidateName, searchCandidateRules } from './search/candidate-labels';
export type { SearchSpace, StrategyGenerator } from './search/types';
export { RandomGenerator } from './search/random-generator';
export { DomainGuidedGenerator } from './search/domain-guided-generator';
export { StratifiedGenerator } from './search/stratified-generator';
export {
  GeneratorRegistry,
  createDefaultGeneratorRegistry,
  defaultGeneratorRegistry,
} from './search/generator-registry';
export type { StrategyGeneratorRegistration } from './search/generator-registry';
export {
  SEARCH_ROUND_SIZE,
  SEARCH_SAFETY_CAP,
  SEARCH_FAILURE_STREAK_LIMIT,
  SEARCH_CANDIDATE_TIMEOUT_MS,
  SEARCH_PAUSED_TTL_MS,
  SEARCH_RETENTION_MS,
  collectStopReasons,
  decideAdmission,
  applyAcceptance,
  decideDrain,
  decideCandidateRetry,
  decideInfrastructureRetry,
  searchActiveMs,
} from './search/lifecycle-rules';
export type {
  SearchStopReason,
  SearchLoopState,
  SearchLoopContext,
  SearchAdmissionDecision,
  SearchAcceptanceOutcome,
  SearchLoopTransition,
} from './search/lifecycle-rules';
