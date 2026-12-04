export interface SearchConnectionRegistry {
  acquire(userId: string, kind: 'socket' | 'download', limit: number): Promise<(() => void) | null>;
}

export function createSearchConnectionRegistry(): SearchConnectionRegistry {
  const counts = new Map<string, number>();

  return {
    acquire(userId, kind, limit) {
      const key = `${kind}:${userId}`;
      const count = counts.get(key) ?? 0;

      if (count >= limit) return Promise.resolve(null);
      counts.set(key, count + 1);
      let released = false;

      return Promise.resolve(() => {
        if (released) return;
        released = true;
        const remaining = (counts.get(key) ?? 1) - 1;

        if (remaining === 0) counts.delete(key);
        else counts.set(key, remaining);
      });
    },
  };
}
