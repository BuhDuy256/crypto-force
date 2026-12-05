import {
  searchPreflightRequestSchema,
  createDefaultSearchConfiguration,
  type SearchConfiguration,
} from '@crypto-force/shared';

export const searchFormSchema = searchPreflightRequestSchema;
export function createSearchFormDefaults() {
  return {
    configuration: createDefaultSearchConfiguration(7),
    evaluation: {
      pair: 'BTCUSDT' as const,
      timeframe: '5m' as const,
      from: '2025-05-01',
      to: '2025-05-15',
      capitalUsd: 100,
      feePercent: 0.08,
      slippageBps: 5,
    },
  };
}
export function replaceSearchBlock(
  configuration: SearchConfiguration,
  kind: SearchConfiguration['space']['blocks'][number]['kind'],
  enabled: boolean,
): SearchConfiguration {
  const blocks = configuration.space.blocks.filter((block) => block.kind !== kind);
  const block = createDefaultSearchConfiguration(configuration.seed).space.blocks.find(
    (item) => item.kind === kind,
  );

  return {
    ...configuration,
    space: { ...configuration.space, blocks: enabled && block ? [...blocks, block] : blocks },
  };
}
