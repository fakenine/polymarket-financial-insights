/** Tiny in-memory TTL cache. Clock is injectable for deterministic tests. */
export class TtlCache<T> {
  private store = new Map<string, { value: T; expires: number }>();

  constructor(
    private ttlMs: number,
    private now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.now() > entry.expires) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    const now = this.now();
    // Sweep expired entries so distinct, never-re-requested keys don't accumulate.
    for (const [k, entry] of this.store) {
      if (now > entry.expires) this.store.delete(k);
    }
    this.store.set(key, { value, expires: now + this.ttlMs });
  }

  /** Number of entries currently held (including any not yet swept). */
  get size(): number {
    return this.store.size;
  }
}
