// Checks browser storage helpers for the Landing strategy idea handoff.
// Uses an in-memory Storage double so tests run without a DOM.
// Run: pnpm --filter @crypto-force/web test -- test/utils/landing-idea.test.ts
// Expected results: docs/design/prototype/docs/requirements/public-pages.md and strategy description length limit (1000 chars).
// Faults verified to fail this suite:
// - Removing the 1000-char cap and try/catch in landing-idea.ts failed tests 1 and 3 (1200 chars returned; Error: quota thrown).
import { describe, expect, it } from 'vitest';
import { clearLandingIdea, readLandingIdea, writeLandingIdea } from '~/utils/landing-idea';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const store = new Map<string, string>();

  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('landing-idea storage helpers', () => {
  it('stores and reads a trimmed idea, capping at 1000 characters', () => {
    const storage = createMemoryStorage();
    const longIdea = `  ${'a'.repeat(1200)}  `;

    writeLandingIdea(storage, longIdea);

    expect(readLandingIdea(storage)).toBe('a'.repeat(1000));
  });

  it('clears the stored idea when writing blank text or calling clearLandingIdea', () => {
    const storage = createMemoryStorage();

    writeLandingIdea(storage, 'MA20 crosses above MA50');
    expect(readLandingIdea(storage)).toBe('MA20 crosses above MA50');

    writeLandingIdea(storage, '   ');
    expect(storage.getItem('cf.landingIdea')).toBeNull();
    expect(readLandingIdea(storage)).toBeNull();

    writeLandingIdea(storage, 'RSI below 30');
    clearLandingIdea(storage);
    expect(storage.getItem('cf.landingIdea')).toBeNull();
    expect(readLandingIdea(storage)).toBeNull();
  });

  it('returns null and ignores errors when storage throws', () => {
    const brokenStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };

    expect(() => {
      writeLandingIdea(brokenStorage, 'MA20 crosses above MA50');
      clearLandingIdea(brokenStorage);
    }).not.toThrow();
    expect(readLandingIdea(brokenStorage)).toBeNull();
  });
});
