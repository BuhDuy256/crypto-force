import type { CompositeInput } from '@crypto-force/shared';
import { z } from 'zod';

const DRAFT_STORAGE_KEY_PREFIX = 'cf.draftComposite:';

const compositeDraftSnapshotSchema = z
  .strictObject({
    editId: z.string().min(1).nullable(),
    blocks: z.array(z.enum(['MA', 'RSI', 'Bollinger Bands', 'Support / Resistance'])),
    voteMethod: z.enum(['majority', 'weighted']),
    weights: z.array(z.number().min(0).max(1)),
    savedAt: z.string(),
  })
  .superRefine((draft, context) => {
    if (new Set(draft.blocks).size !== draft.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['blocks'],
        message: 'Choose each building block once.',
      });
    }

    if (draft.weights.length !== draft.blocks.length) {
      context.addIssue({
        code: 'custom',
        path: ['weights'],
        message: 'Give each building block one weight.',
      });
    }
  });

/** The unsaved Composite Builder form state that survives a reload. */
export interface CompositeDraftSnapshot {
  editId: string | null;
  blocks: CompositeInput['blocks'];
  voteMethod: CompositeInput['voteMethod'];
  weights: number[];
  savedAt: string;
}

/** The part of a composite draft that is compared against the saved baseline. */
export type CompositeDraftContent = Omit<CompositeDraftSnapshot, 'savedAt'>;

function storageKey(ownerId: string): string {
  return `${DRAFT_STORAGE_KEY_PREFIX}${ownerId}`;
}

/** Reads the draft of one owner. Malformed JSON and payloads outside the schema count as no draft. */
export function readCompositeDraft(
  storage: Pick<Storage, 'getItem'>,
  ownerId: string,
): CompositeDraftSnapshot | null {
  const raw = storage.getItem(storageKey(ownerId));

  if (raw === null) return null;
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const draft = compositeDraftSnapshotSchema.safeParse(parsed);

  return draft.success ? draft.data : null;
}

export function writeCompositeDraft(
  storage: Pick<Storage, 'setItem'>,
  ownerId: string,
  draft: CompositeDraftSnapshot,
): void {
  storage.setItem(storageKey(ownerId), JSON.stringify(draft));
}

export function clearCompositeDraft(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  ownerId: string,
  editId: string | null,
): void {
  if (readCompositeDraft(storage, ownerId)?.editId === editId) {
    storage.removeItem(storageKey(ownerId));
  }
}

/** Whether the form differs from the state captured when the draft was last saved. */
export function isCompositeDraftDirty(
  current: CompositeDraftContent,
  baseline: CompositeDraftContent,
): boolean {
  return (
    current.blocks.length !== baseline.blocks.length ||
    current.blocks.some((block, index) => block !== baseline.blocks[index]) ||
    current.voteMethod !== baseline.voteMethod ||
    current.weights.length !== baseline.weights.length ||
    current.weights.some((weight, index) => weight !== baseline.weights[index])
  );
}
