import { bollingerBandsStrategy } from './bollinger-bands.strategy';
import { createCompositeStrategy } from './composite.strategy';
import { maCrossoverStrategy } from './ma-crossover.strategy';
import { macdStrategy } from './macd.strategy';
import { newsSentimentStrategy } from './news-sentiment.strategy';
import { rsiStrategy } from './rsi.strategy';
import { ruleSetStrategy } from './rule-set.strategy';
import { supportResistanceStrategy } from './support-resistance.strategy';
import type { StrategyDefinitionLike, StrategyPlugin, StrategyPluginLookup } from './types';

export class StrategyRegistry implements StrategyPluginLookup {
  private readonly plugins = new Map<string, StrategyPlugin>();

  register<TDef extends StrategyDefinitionLike>(plugin: StrategyPlugin<TDef>): this {
    if (this.plugins.has(plugin.kind)) {
      throw new Error(`Strategy plugin "${plugin.kind}" is already registered.`);
    }
    this.plugins.set(plugin.kind, plugin);

    return this;
  }

  get(kind: string): StrategyPlugin | undefined {
    return this.plugins.get(kind);
  }

  require(kind: string): StrategyPlugin {
    const plugin = this.plugins.get(kind);

    if (!plugin) {
      throw new Error(`Unknown strategy kind "${kind}".`);
    }

    return plugin;
  }

  listKinds(): string[] {
    return [...this.plugins.keys()];
  }
}

export function createDefaultStrategyRegistry(): StrategyRegistry {
  const registry = new StrategyRegistry()
    .register(maCrossoverStrategy)
    .register(rsiStrategy)
    .register(bollingerBandsStrategy)
    .register(supportResistanceStrategy)
    .register(ruleSetStrategy)
    .register(macdStrategy)
    .register(newsSentimentStrategy);

  return registry.register(createCompositeStrategy(registry));
}

export const defaultStrategyRegistry = createDefaultStrategyRegistry();
