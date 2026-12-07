import type { NewsAsset } from '@crypto-force/shared';
import { z } from 'zod';

const NEWS_CONDITION_STORAGE_KEY = 'cf.condition';
const NEWS_CONDITION_MAX_LENGTH = 1000;

const newsConditionHandoffSchema = z.strictObject({
  mode: z.enum(['append', 'new']),
  text: z.string().trim().min(1),
});

/** Pending News sentiment handoff passed through browser storage to Strategy Engine. */
export interface NewsConditionHandoff {
  readonly mode: 'append' | 'new';
  readonly text: string;
}

/** Sample sentiment strategy description from the News prototype. */
export const SAMPLE_SENTIMENT_STRATEGY_TEXT =
  'Go LONG BTC when the 24-hour news sentiment turns positive and the price closes above MA(50). Exit when sentiment turns negative. Stop loss 2%.';

/** Builds the standard 24-hour sentiment condition sentence for a supported crypto asset. */
export function buildAssetSentimentCondition(asset: NewsAsset): string {
  return `Only enter when the 24-hour news sentiment for ${asset} is positive.`;
}

/** Reads a pending News sentiment handoff. Returns `null` when absent, unreadable, or invalid. */
export function readNewsConditionHandoff(
  storage: Pick<Storage, 'getItem'>,
): NewsConditionHandoff | null {
  let raw: string | null;

  try {
    raw = storage.getItem(NEWS_CONDITION_STORAGE_KEY);
  } catch {
    return null;
  }

  if (raw === null) return null;

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  const result = newsConditionHandoffSchema.safeParse(parsed);

  if (!result.success) return null;

  return {
    mode: result.data.mode,
    text: result.data.text.slice(0, NEWS_CONDITION_MAX_LENGTH),
  };
}

/** Stores a News sentiment handoff in browser storage, or clears it when the text is blank. */
export function writeNewsConditionHandoff(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  handoff: NewsConditionHandoff,
): void {
  const trimmed = handoff.text.trim().slice(0, NEWS_CONDITION_MAX_LENGTH);

  try {
    if (trimmed === '') {
      storage.removeItem(NEWS_CONDITION_STORAGE_KEY);

      return;
    }

    const payload: NewsConditionHandoff = {
      mode: handoff.mode,
      text: trimmed,
    };

    storage.setItem(NEWS_CONDITION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode restrictions; navigation still proceeds.
  }
}

/** Clears the stored News sentiment handoff from browser storage. */
export function clearNewsConditionHandoff(storage: Pick<Storage, 'removeItem'>): void {
  try {
    storage.removeItem(NEWS_CONDITION_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}
