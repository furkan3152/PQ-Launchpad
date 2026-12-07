/**
 * LRU cache bounded by entry count and approximate bytes. Each entry has three times:
 * freshUntil (served as is), swrUntil (served while a refresh runs in the background) and
 * staleUntil (served only when the upstream is failing).
 */
export class LruCache {
  constructor({ maxEntries, maxBytes }) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.map = new Map();
    this.bytes = 0;
    this.evictions = 0;
  }

  static sizeOf(key, value) {
    // Keys and values are mostly ASCII hex; 96 bytes covers the entry object and Map slot.
    return key.length + value.length + 96;
  }

  /** The entry ({ value, freshUntil, swrUntil, staleUntil }) if not past its stale time. */
  get(key, now) {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (now > e.staleUntil) {
      this.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, e);
    return e;
  }

  set(key, value, ttlMs, staleMs, now, swrMs = 0) {
    const size = LruCache.sizeOf(key, value);
    if (size > this.maxBytes / 8) return false; // one huge answer must not flush the cache
    this.delete(key);
    this.map.set(key, { value, size, freshUntil: now + ttlMs, swrUntil: now + ttlMs + swrMs, staleUntil: now + ttlMs + Math.max(staleMs, swrMs) });
    this.bytes += size;
    while (this.map.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.map.keys().next().value;
      this.delete(oldest);
      this.evictions++;
    }
    return true;
  }

  delete(key) {
    const e = this.map.get(key);
    if (!e) return;
    this.map.delete(key);
    this.bytes -= e.size;
  }

  get size() {
    return this.map.size;
  }
}
