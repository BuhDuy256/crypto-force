const LANDING_IDEA_STORAGE_KEY = 'cf.landingIdea';
const LANDING_IDEA_MAX_LENGTH = 1000;

/** Reads a pending strategy idea saved from Landing. Returns `null` when absent or unreadable. */
export function readLandingIdea(storage: Pick<Storage, 'getItem'>): string | null {
  let raw: string | null;

  try {
    raw = storage.getItem(LANDING_IDEA_STORAGE_KEY);
  } catch {
    return null;
  }

  if (raw === null) return null;
  const trimmed = raw.trim();

  if (trimmed === '') return null;

  return trimmed.slice(0, LANDING_IDEA_MAX_LENGTH);
}

/** Saves a non-empty Landing idea in browser storage, or clears it when blank. */
export function writeLandingIdea(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  idea: string,
): void {
  const trimmed = idea.trim().slice(0, LANDING_IDEA_MAX_LENGTH);

  try {
    if (trimmed === '') {
      storage.removeItem(LANDING_IDEA_STORAGE_KEY);

      return;
    }
    storage.setItem(LANDING_IDEA_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota or private-mode restrictions; navigation still proceeds.
  }
}

/** Clears the stored Landing idea from browser storage. */
export function clearLandingIdea(storage: Pick<Storage, 'removeItem'>): void {
  try {
    storage.removeItem(LANDING_IDEA_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}
