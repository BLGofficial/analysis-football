export interface CachedResult<T> {
  result: T;
  storedAt: number;
  expiresAt: number;
}

export interface ResultCache<T> {
  /**
   * Returns the fresh entry for `key`, or runs `load` once for every caller waiting on that key.
   * `load` picks each result's lifetime, so a failure can be held briefly (ttlMs > 0) or not at all (0).
   */
  get(key: string, load: () => Promise<{ result: T; ttlMs: number }>): Promise<CachedResult<T>>;
}

/**
 * In-process TTL cache with request coalescing. Per instance only: on serverless hosts the CDN
 * (`s-maxage`) is what spreads one upstream call across visitors.
 */
export function createResultCache<T>({ now = Date.now, maxEntries = 100 }: { now?: () => number; maxEntries?: number } = {}): ResultCache<T> {
  const entries = new Map<string, CachedResult<T>>();
  const inflight = new Map<string, Promise<CachedResult<T>>>();

  return {
    get(key, load) {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > now()) return Promise.resolve(hit);
      const pending = inflight.get(key);
      if (pending) return pending;

      const run = load()
        .then(({ result, ttlMs }) => {
          const storedAt = now();
          const entry = { result, storedAt, expiresAt: storedAt + Math.max(0, ttlMs) };
          entries.delete(key);
          if (ttlMs > 0) {
            entries.set(key, entry);
            // Map keeps insertion order, so the first key is the oldest write.
            while (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
          }
          return entry;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, run);
      return run;
    },
  };
}
