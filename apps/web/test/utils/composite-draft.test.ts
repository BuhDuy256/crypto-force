// Checks composite draft storage: owner isolation, clearing, and malformed or inconsistent data.
// Runs in Vitest with an in-memory storage fake; no browser storage and no clock are needed.
// Run with `pnpm --filter @crypto-force/web test -- test/utils/composite-draft.test.ts`.
// Expected values come from the Task 12 file in
// docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/.
// Faults run before this test passed: a no-op write failed the write/read assertion, a reader that
// ignores the owner key returned the draft for the other owner, and a schema without the duplicate
// block and weight length checks accepted the last two stored drafts.
// Context removal follows the proposed draft-preservation rule in docs/UCs/strategy-engine.md
// (SE-91). Removing another context failed the retained-draft assertion before the guard existed.
import { expect, test } from 'vitest';
import {
  readCompositeDraft,
  writeCompositeDraft,
  clearCompositeDraft,
} from '~/utils/composite-draft';

test('isolates composite drafts by owner and clears discarded drafts', () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const draft = {
    editId: null,
    blocks: ['MA', 'RSI'] as ('MA' | 'RSI')[],
    voteMethod: 'weighted' as const,
    weights: [0, 0],
    savedAt: '10:42',
  };
  writeCompositeDraft(storage, 'a', draft);
  expect(readCompositeDraft(storage, 'a')).toEqual(draft);
  expect(readCompositeDraft(storage, 'b')).toBeNull();
  clearCompositeDraft(storage, 'a', 'another-composite');
  expect(readCompositeDraft(storage, 'a')).toEqual(draft);
  clearCompositeDraft(storage, 'a', null);
  expect(readCompositeDraft(storage, 'a')).toBeNull();
  data.set('cf.draftComposite:a', '{');
  expect(readCompositeDraft(storage, 'a')).toBeNull();
  data.set(
    'cf.draftComposite:a',
    JSON.stringify({ ...draft, blocks: ['MA', 'MA'], weights: [0.4, 0.3] }),
  );
  expect(readCompositeDraft(storage, 'a')).toBeNull();
  data.set('cf.draftComposite:a', JSON.stringify({ ...draft, weights: [0.4] }));
  expect(readCompositeDraft(storage, 'a')).toBeNull();
});
