import { test } from "node:test";
import assert from "node:assert/strict";
import { LruCache } from "../src/lru.js";
import { RateLimiter } from "../src/ratelimit.js";

test("LRU evicts least recently used past the entry limit", () => {
  const c = new LruCache({ maxEntries: 2, maxBytes: 1e9 });
  c.set("a", "1", 1000, 0, 0);
  c.set("b", "2", 1000, 0, 0);
  c.get("a", 1);
  c.set("c", "3", 1000, 0, 0);
  assert.ok(c.get("a", 1));
  assert.equal(c.get("b", 1), undefined);
  assert.ok(c.get("c", 1));
});

test("LRU is bounded by bytes and refuses oversized values", () => {
  const c = new LruCache({ maxEntries: 1000, maxBytes: 4000 });
  for (let i = 0; i < 100; i++) c.set("k" + i, "x".repeat(200), 1000, 0, 0);
  assert.ok(c.bytes <= 4000);
  assert.equal(c.set("big", "x".repeat(1000), 1000, 0, 0), false);
});

test("LRU entries expire after their stale window", () => {
  const c = new LruCache({ maxEntries: 10, maxBytes: 1e6 });
  c.set("a", "1", 1000, 500, 0);
  assert.ok(c.get("a", 1000).freshUntil >= 1000);
  assert.ok(c.get("a", 1400).freshUntil < 1400, "stale but kept");
  assert.equal(c.get("a", 1501), undefined);
  assert.equal(c.size, 0);
  assert.equal(c.bytes, 0);
});

test("token bucket: burst, refill, retry-after, per key", () => {
  const r = new RateLimiter({ rate: 10, burst: 20 });
  assert.ok(r.take("a", 20, 0).ok);
  const no = r.take("a", 5, 0);
  assert.equal(no.ok, false);
  assert.equal(no.retryAfter, 1);
  assert.ok(r.take("b", 20, 0).ok, "other key has its own bucket");
  assert.ok(r.take("a", 5, 500).ok, "refilled 5 tokens in 0.5 s");
  assert.equal(r.take("a", 1, 500).ok, false);
  assert.ok(r.take("c", 999, 0).ok, "a cost above burst is capped to burst");
});

test("rate limiter sweep drops refilled buckets", () => {
  const r = new RateLimiter({ rate: 10, burst: 20 });
  r.take("a", 1, 0);
  r.sweep(10_000);
  assert.equal(r.buckets.size, 0);
});
