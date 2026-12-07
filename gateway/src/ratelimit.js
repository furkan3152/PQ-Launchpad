/** Token bucket per client key: `rate` tokens a second, at most `burst` saved up. */
export class RateLimiter {
  constructor({ rate, burst, maxKeys = 200_000 }) {
    this.rate = rate;
    this.burst = burst;
    this.maxKeys = maxKeys;
    this.buckets = new Map();
  }

  /** Takes `cost` tokens; returns { ok: true } or { ok: false, retryAfter } (whole seconds). */
  take(key, cost, now) {
    if (this.rate <= 0) return { ok: true }; // RATE_LIMIT_RPS=0 turns limiting off
    const need = Math.min(cost, this.burst);
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= this.maxKeys) this.sweep(now, true);
      b = { tokens: this.burst, at: now };
      this.buckets.set(key, b);
    } else {
      b.tokens = Math.min(this.burst, b.tokens + ((now - b.at) / 1000) * this.rate);
      b.at = now;
    }
    if (b.tokens >= need) {
      b.tokens -= need;
      return { ok: true };
    }
    return { ok: false, retryAfter: Math.max(1, Math.ceil((need - b.tokens) / this.rate)) };
  }

  /** Drops buckets that have refilled (they carry no state). `hard` also drops the oldest half. */
  sweep(now, hard = false) {
    const full = (this.burst / Math.max(this.rate, 1e-9)) * 1000;
    for (const [k, b] of this.buckets) if (now - b.at >= full) this.buckets.delete(k);
    if (hard && this.buckets.size >= this.maxKeys) {
      let drop = Math.ceil(this.buckets.size / 2);
      for (const k of this.buckets.keys()) {
        if (drop-- <= 0) break;
        this.buckets.delete(k);
      }
    }
  }
}
