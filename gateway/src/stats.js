/** Counters for the per-minute log line and /health. Never holds bodies or IPs. */
export class Stats {
  constructor() {
    this.total = Stats.zero();
    this.window = Stats.zero();
    this.latencies = [];
  }

  static zero() {
    return { requests: 0, items: 0, hits: 0, misses: 0, coalesced: 0, swr: 0, stale: 0, upstreamCalls: 0, upstreamErrors: 0, lagRetries: 0, rateLimited: 0, rejected: 0, pebbles: 0 };
  }

  inc(name, by = 1) {
    this.total[name] += by;
    this.window[name] += by;
  }

  latency(ms) {
    // Bounded: past 50k samples a minute, keep a random subset (reservoir style).
    if (this.latencies.length < 50_000) this.latencies.push(ms);
    else this.latencies[Math.floor(Math.random() * 50_000)] = ms;
  }

  static percentile(sorted, p) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  }

  /** The current window as a log record; starts a new window. */
  flush() {
    const sorted = this.latencies.sort((a, b) => a - b);
    const out = {
      ...this.window,
      p50: Math.round(Stats.percentile(sorted, 50)),
      p95: Math.round(Stats.percentile(sorted, 95)),
      p99: Math.round(Stats.percentile(sorted, 99)),
    };
    this.window = Stats.zero();
    this.latencies = [];
    return out;
  }
}
