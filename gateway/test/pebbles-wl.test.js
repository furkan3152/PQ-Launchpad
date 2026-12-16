import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { startTest, fakeUpstream } from "./helpers.js";
import { createPebbles, WL_APPLY_PER_HOUR } from "../src/pebbles/service.js";
import { applyEvent } from "../src/pebbles/engine.js";
import { adminMessage, wlMessage, parseWl } from "../src/pebbles/sig.js";
import { loadPebblesConfig } from "../src/pebbles/config.js";
import { STORES, CHAIN, VAULT, TX, pebblesCfg, PG_URL } from "./pebbles-helpers.js";

// Throwaway test keys (well-known patterns, never funded).
const KEY = (b) => "0x" + b.repeat(32);
const ADMIN = privateKeyToAccount(KEY("a1"));
const ALICE = privateKeyToAccount(KEY("c3"));
const BOB = privateKeyToAccount(KEY("d4"));
const CAROL = privateKeyToAccount(KEY("e5"));
const SECRET = "x".repeat(40);
const CLOSE = 1797537600;
const lc = (a) => a.address.toLowerCase();

async function setup(t, S, env = {}, startSec = CLOSE - 86400) {
  const store = await S.make();
  const clock = { ms: startSec * 1000 };
  const cfg = pebblesCfg({ ADMIN_WALLETS: ADMIN.address, ADMIN_TOKEN_SECRET: SECRET, ...env });
  const pebbles = createPebbles({ cfg, store, startIndexers: false, now: () => clock.ms, log: () => {} });
  await pebbles.start();
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: fakeUpstream(() => ({ result: "0x1" })).fetchImpl, pebbles });
  t.after(s.close);
  let ipN = 0;
  const api = (path, { method = "GET", body, token, ip = `10.0.0.${++ipN % 250}` } = {}) =>
    fetch(s.url + path, {
      method,
      headers: { origin: "https://qwaddle.app", "x-forwarded-for": ip, ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const iso = (dSec = 0) => new Date(clock.ms + dSec * 1000).toISOString();
  /** Posts an application without a signature (the wallet is typed in); every field can be overridden. */
  const apply = (who, o = {}) => {
    const handle = o.handle ?? "alice_pq";
    const body = { wallet: o.wallet ?? (typeof who === "string" ? who : who.address), xHandle: o.xHandle ?? handle, shareUrl: o.shareUrl ?? `https://x.com/${handle}/status/111`, replyUrl: o.replyUrl ?? `https://twitter.com/${handle}/status/222?s=20` };
    if ("omitWallet" in o) delete body.wallet;
    return api("/pebbles/wl/apply", { method: "POST", ip: o.ip, body });
  };
  /** Legacy client: signs a WL message and posts it; every field can be overridden. */
  const applySigned = async (signer, o = {}) => {
    const handle = o.handle ?? "alice_pq";
    const message = o.message ?? wlMessage({ wallet: o.wallet ?? lc(signer), handle: o.msgHandle ?? handle, issued: o.issued ?? iso() });
    const signature = o.signature ?? (await (o.sign ?? signer).signMessage({ message }));
    return api("/pebbles/wl/apply", {
      method: "POST",
      ip: o.ip,
      body: { message, signature, xHandle: o.xHandle ?? handle, shareUrl: o.shareUrl ?? `https://x.com/${handle}/status/111`, replyUrl: o.replyUrl ?? `https://twitter.com/${handle}/status/222?s=20` },
    });
  };
  const login = async () => {
    const message = adminMessage({ issued: iso(), nonce: "nonce-" + Math.random().toString(36).slice(2) + "-abcdefgh" });
    const r = await api("/pebbles/admin/login", { method: "POST", body: { message, signature: await ADMIN.signMessage({ message }) } });
    return (await r.json()).token;
  };
  return { store, clock, api, apply, applySigned, login, iso };
}

test("WL config: defaults, overrides and validation", () => {
  const d = loadPebblesConfig({});
  assert.deepEqual(d.wl, { opensAt: null, closesAt: 1797537600, account: "QwaddlePad", tweetId: "2131776913291063634", disabled: null });
  assert.deepEqual(d.errors, []);
  const o = loadPebblesConfig({ WL_OPEN_TS: "1797000000", WL_CLOSE_TS: "1797100000", WL_X_ACCOUNT: "@Other_1", WL_TWEET_ID: "123" });
  assert.deepEqual(o.wl, { opensAt: 1797000000, closesAt: 1797100000, account: "Other_1", tweetId: "123", disabled: null });
  for (const env of [{ WL_OPEN_TS: "soon" }, { WL_CLOSE_TS: "-5" }, { WL_CLOSE_TS: "1.5" }, { WL_OPEN_TS: "1797100000", WL_CLOSE_TS: "1797000000" }, { WL_X_ACCOUNT: "bad handle!" }, { WL_TWEET_ID: "12ab" }]) {
    const c = loadPebblesConfig(env);
    assert.ok(c.wl.disabled, JSON.stringify(env));
    assert.equal(c.errors.length, 1, JSON.stringify(env));
  }
});

test("WL message: strict format", () => {
  const w = "0x" + "ab".repeat(20);
  const m = wlMessage({ wallet: w, handle: "Qelvin_1", issued: "2026-12-12T10:00:00.000Z" });
  assert.equal(m, `Qwaddle Genesis WL\nWallet: ${w}\nX: @Qelvin_1\nIssued: 2026-12-12T10:00:00.000Z`);
  assert.deepEqual(parseWl(m), { wallet: w, handle: "Qelvin_1", issued: "2026-12-12T10:00:00.000Z" });
  assert.equal(parseWl(m.replace(w, w.toUpperCase().replace("0X", "0x"))), null, "uppercase wallet");
  assert.equal(parseWl(m.replace("@Qelvin_1", "Qelvin_1")), null, "no @");
  assert.equal(parseWl(m.replace("@Qelvin_1", "@" + "a".repeat(16))), null, "handle too long");
  assert.equal(parseWl(m + "\n"), null);
  assert.equal(parseWl("x" + m), null);
  assert.equal(parseWl(null), null);
});

for (const S of STORES) {
  test(`[${S.name}] WL apply: happy path, status, config`, async (t) => {
    const c = await setup(t, S);
    const cfg = await (await c.api("/pebbles/wl/config")).json();
    assert.deepEqual(cfg, { open: true, opensAt: null, closesAt: CLOSE, account: "QwaddlePad", tweetId: "2131776913291063634", message: "Qwaddle Genesis WL\nWallet: <wallet>\nX: @<handle>\nIssued: <ISO 8601 UTC>" });
    assert.equal((await c.api(`/pebbles/wl/application/${lc(ALICE)}`)).status, 404);
    assert.equal((await (await c.api(`/pebbles/wl/application/${lc(ALICE)}`)).json()).error, "no application");
    assert.equal((await c.api("/pebbles/wl/application/0x12")).status, 400);

    const r = await c.apply(ALICE, { handle: "Alice_PQ", shareUrl: "https://mobile.twitter.com/alice_pq/status/111/photo/1", replyUrl: "https://www.x.com/ALICE_PQ/status/222?s=46&t=abc" });
    assert.equal(r.status, 200, await r.clone().text());
    const now = Math.floor(c.clock.ms / 1000);
    const want = { wallet: lc(ALICE), xHandle: "Alice_PQ", status: "pending", createdAt: now, updatedAt: now };
    assert.deepEqual(await r.json(), { ok: true, application: want });
    assert.deepEqual(await (await c.api(`/pebbles/wl/application/${ALICE.address}`)).json(), want);
    const row = await c.store.wlGet(lc(ALICE));
    assert.equal(row.shareUrl, "https://x.com/alice_pq/status/111", "normalized");
    assert.equal(row.replyUrl, "https://x.com/ALICE_PQ/status/222");
    assert.match(row.ipHash, /^[0-9a-f]{12}$/);
    assert.equal(row.message ?? "", "", "no signed message");
    assert.equal(row.signature ?? "", "");
    assert.ok(!JSON.stringify(row).includes("10.0.0."), "raw IP never stored");
    assert.equal((await c.store.wlHistory(lc(ALICE)))[0].action, "apply");
  });

  test(`[${S.name}] WL apply without a wallet connection: typed address, refusals, anti-hijack`, async (t) => {
    const c = await setup(t, S);
    const err = async (res, status, re) => {
      const body = await res.json();
      assert.equal(res.status, status, JSON.stringify(body));
      assert.match(body.error, re);
    };
    // Wallet format is checked server-side.
    await err(await c.apply(ALICE, { omitWallet: true }), 400, /wallet must be a 0x address/);
    for (const w of ["", "0x12", "0x" + "g".repeat(40), "0x" + "ab".repeat(21), "ab".repeat(20), 42]) await err(await c.apply(ALICE, { wallet: w }), 400, /wallet must be a 0x address/);
    await err(await c.apply(ALICE, { wallet: "0x" + "0".repeat(40) }), 400, /zero address/);
    await err(await c.apply(ALICE, { handle: "bad handle!" }), 400, /xHandle/);
    await err(await c.apply(ALICE, { shareUrl: "https://x.com/someone_else/status/111" }), 400, /shareUrl must be a post of @alice_pq/);
    await err(await c.apply(ALICE, { replyUrl: "https://x.com/alice_pq/status/111" }), 400, /two different posts/);
    assert.equal((await c.store.wlList()).total, 0);

    // Mixed-case and padded addresses are stored lowercase.
    let r = await c.apply(ALICE, { wallet: `  ${ALICE.address}  ` });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal((await r.json()).application.wallet, lc(ALICE));

    // Re-applying with the same handle (any case) updates the links.
    c.clock.ms += 60_000;
    r = await c.apply(lc(ALICE), { handle: "ALICE_pq", shareUrl: "https://x.com/ALICE_pq/status/555", replyUrl: "https://x.com/ALICE_pq/status/666" });
    assert.equal(r.status, 200, await r.clone().text());
    const app = (await r.json()).application;
    assert.equal(app.xHandle, "ALICE_pq");
    assert.equal(app.updatedAt, app.createdAt + 60);
    assert.equal((await c.store.wlGet(lc(ALICE))).shareUrl, "https://x.com/ALICE_pq/status/555");

    // Someone else typing Alice's wallet with another handle cannot take it over.
    r = await c.apply(ALICE, { handle: "mallory" });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, "this wallet already applied with another X account");
    assert.equal((await c.store.wlGet(lc(ALICE))).xHandle, "ALICE_pq", "unchanged");

    // One live application per X handle.
    r = await c.apply(BOB, { handle: "alice_PQ" });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, "this X account already applied with another wallet");
    assert.equal((await c.apply(BOB, { handle: "bob_pq" })).status, 200);

    // A signed (legacy) re-apply proves the wallet, so it may still change the handle.
    r = await c.applySigned(BOB, { handle: "bob_new" });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal((await r.json()).application.xHandle, "bob_new");
    assert.ok((await c.store.wlGet(lc(BOB))).signature.startsWith("0x"));
    // A signed body that names another wallet is refused.
    {
      const message = wlMessage({ wallet: lc(BOB), handle: "bob_new", issued: c.iso() });
      const body = { message, signature: await BOB.signMessage({ message }), wallet: CAROL.address, xHandle: "bob_new", shareUrl: "https://x.com/bob_new/status/1", replyUrl: "https://x.com/bob_new/status/2" };
      await err(await c.api("/pebbles/wl/apply", { method: "POST", body }), 400, /wallet does not match the signed message/);
    }

    // Reviewed applications are final.
    const token = await c.login();
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "rejected" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 1 });
    for (const h of ["ALICE_pq", "someone"]) {
      r = await c.apply(ALICE, { handle: h });
      assert.equal(r.status, 409);
      assert.equal((await r.json()).error, "already reviewed");
    }
    assert.deepEqual((await c.store.wlHistory(lc(ALICE))).map((h) => h.action), ["apply", "update", "review"]);
  });

  test(`[${S.name}] WL apply (legacy signed body): refusals`, async (t) => {
    const c = await setup(t, S);
    const err = async (res, status, re) => {
      const body = await res.json();
      assert.equal(res.status, status, JSON.stringify(body));
      assert.match(body.error, re);
    };
    await err(await c.applySigned(ALICE, { sign: BOB }), 401, /signature/);
    await err(await c.applySigned(ALICE, { signature: "0x1234" }), 401, /signature/);
    await err(await c.applySigned(ALICE, { issued: c.iso(-11 * 60) }), 400, /stale/);
    await err(await c.applySigned(ALICE, { issued: c.iso(10 * 60) }), 400, /future/);
    await err(await c.applySigned(ALICE, { issued: "yesterday" }), 400, /bad/);
    await err(await c.applySigned(ALICE, { message: "hello" }), 400, /not a Qwaddle Genesis WL message/);
    await err(await c.applySigned(ALICE, { wallet: ALICE.address }), 400, /not a Qwaddle/, "checksummed wallet in message");
    await err(await c.applySigned(ALICE, { msgHandle: "someone_else" }), 400, /does not match the signed message/);
    await err(await c.applySigned(ALICE, { handle: "bad handle!" }), 400, /not a Qwaddle|xHandle/);
    await err(await c.applySigned(ALICE, { shareUrl: "https://x.com/someone_else/status/111" }), 400, /shareUrl must be a post of @alice_pq/);
    await err(await c.applySigned(ALICE, { replyUrl: "https://x.com/QwaddlePad/status/2131776913291063634" }), 400, /replyUrl must be a post of/);
    await err(await c.applySigned(ALICE, { shareUrl: "http://x.com/alice_pq/status/111" }), 400, /shareUrl must be a link/);
    await err(await c.applySigned(ALICE, { shareUrl: "https://x.com.evil.io/alice_pq/status/111" }), 400, /shareUrl must be a link/);
    await err(await c.applySigned(ALICE, { replyUrl: "https://x.com/alice_pq/status/111?ref=2" }), 400, /two different posts/);
    const big = await c.api("/pebbles/wl/apply", { method: "POST", body: { message: "x".repeat(9000) } });
    assert.equal(big.status, 413);
    assert.equal((await c.store.wlList()).total, 0);
  });

  test(`[${S.name}] WL apply: window`, async (t) => {
    const c = await setup(t, S, { WL_OPEN_TS: String(CLOSE - 3600) }, CLOSE - 7200);
    assert.equal((await (await c.api("/pebbles/wl/config")).json()).open, false);
    let r = await c.applySigned(ALICE);
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, "WL applications are closed");
    c.clock.ms = (CLOSE - 3600) * 1000;
    assert.equal((await (await c.api("/pebbles/wl/config")).json()).open, true);
    assert.equal((await c.applySigned(ALICE)).status, 200);
    c.clock.ms = CLOSE * 1000;
    assert.equal((await (await c.api("/pebbles/wl/config")).json()).open, false);
    r = await c.applySigned(ALICE);
    assert.equal(r.status, 403);
    // A bad WL setting never opens applications.
    const d = await setup(t, S, { WL_CLOSE_TS: "tomorrow" });
    assert.equal((await (await d.api("/pebbles/wl/config")).json()).open, false);
    assert.equal((await d.applySigned(ALICE)).status, 503);
  });

  test(`[${S.name}] WL apply (legacy signed body): one X account per wallet, re-apply while pending, 409 after review`, async (t) => {
    const c = await setup(t, S);
    assert.equal((await c.applySigned(ALICE, { handle: "alice_pq" })).status, 200);
    let r = await c.applySigned(BOB, { handle: "ALICE_pq" });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, "this X account already applied with another wallet");

    c.clock.ms += 60_000;
    r = await c.applySigned(ALICE, { handle: "alice_new", shareUrl: "https://x.com/alice_new/status/333", replyUrl: "https://x.com/alice_new/status/444" });
    assert.equal(r.status, 200);
    const app = (await r.json()).application;
    assert.equal(app.xHandle, "alice_new");
    assert.equal(app.updatedAt, app.createdAt + 60);
    assert.equal((await c.store.wlGet(lc(ALICE))).shareUrl, "https://x.com/alice_new/status/333");
    // The old handle is free again.
    assert.equal((await c.applySigned(BOB, { handle: "alice_pq" })).status, 200);
    assert.equal((await c.store.wlList()).total, 2);

    const token = await c.login();
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "approved" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 1 });
    r = await c.applySigned(ALICE, { handle: "alice_new", shareUrl: "https://x.com/alice_new/status/333", replyUrl: "https://x.com/alice_new/status/444" });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, "already reviewed");
    assert.deepEqual((await c.store.wlHistory(lc(ALICE))).map((h) => h.action), ["apply", "update", "review"]);
  });

  test(`[${S.name}] WL apply: rejecting a handle squatter frees the handle; un-rejecting a duplicate is refused`, async (t) => {
    const c = await setup(t, S);
    // Bob squats Alice's X handle (any two of her public posts pass the URL checks).
    assert.equal((await c.applySigned(BOB, { handle: "alice_pq" })).status, 200);
    assert.equal((await c.applySigned(ALICE, { handle: "alice_pq" })).status, 409);
    const token = await c.login();
    let r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(BOB)], status: "rejected", note: "squatter" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 1 });
    // Rows are never deleted, so a rejected row must not hold the handle forever.
    assert.equal((await c.applySigned(ALICE, { handle: "alice_pq" })).status, 200);
    // Un-rejecting Bob now would put two live applications on one handle: refused, nothing changed.
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(BOB)], status: "approved" } });
    assert.equal(r.status, 409, await r.clone().text());
    assert.equal((await c.store.wlGet(lc(BOB))).status, "rejected");
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE), lc(BOB)], status: "approved" } });
    assert.equal(r.status, 409);
    assert.equal((await c.store.wlGet(lc(ALICE))).status, "pending", "the whole batch is refused");
    // Approving Alice alone works (Bob stays rejected).
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "approved" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 1 });
  });

  test(`[${S.name}] WL apply: per-IP limit`, async (t) => {
    const c = await setup(t, S);
    for (let i = 0; i < WL_APPLY_PER_HOUR; i++) assert.equal((await c.apply(ALICE, { ip: "203.0.113.9", wallet: "0x12" })).status, 400);
    let r = await c.apply(ALICE, { ip: "203.0.113.9" });
    assert.equal(r.status, 429);
    assert.equal((await c.apply(ALICE, { ip: "203.0.113.10" })).status, 200, "another IP");
    c.clock.ms += 3600_000;
    // An hour later the limit has rolled over.
    r = await c.apply(ALICE, { ip: "203.0.113.9" });
    assert.equal(r.status, 200);
  });

  test(`[${S.name}] WL admin: auth, list, review, sync-list, export`, async (t) => {
    const c = await setup(t, S);
    // Testnet Pebbles for context: Alice opened a PQ account in season.
    await c.store.indexChunk(CHAIN, 1001, async (tx) => {
      await applyEvent(tx, { name: "AccountOpened", args: { accountId: 1n, cosigner: lc(ALICE), mainKeyId: "0x" + "00".repeat(16), recoveryKeyId: "0x" + "00".repeat(16) }, txHash: TX(1), logIndex: 0, block: 1001, ts: CLOSE - 90000, address: VAULT });
    });
    const ip = "198.51.100.7";
    assert.equal((await c.apply(ALICE, { handle: "alice_pq", ip })).status, 200);
    c.clock.ms += 1000;
    assert.equal((await c.applySigned(BOB, { handle: "bob_pq", ip })).status, 200);
    c.clock.ms += 1000;
    assert.equal((await c.apply(CAROL, { handle: "carol_pq" })).status, 200);

    for (const [method, path, body] of [
      ["GET", "/pebbles/admin/wl"],
      ["POST", "/pebbles/admin/wl/review", { wallets: [lc(BOB)], status: "approved" }],
      ["GET", "/pebbles/admin/wl/export.csv"],
      ["POST", "/pebbles/admin/wl/sync-list", {}],
    ]) {
      assert.equal((await c.api(path, { method, body })).status, 401, path);
      assert.equal((await c.api(path, { method, body, token: "nope.nope" })).status, 401, path);
    }
    const token = await c.login();
    await c.api("/pebbles/admin/ban", { method: "POST", token, body: { wallet: lc(BOB), reason: "sybil" } });

    let page = await (await c.api("/pebbles/admin/wl", { token })).json();
    assert.equal(page.total, 3);
    assert.deepEqual(page.counts, { pending: 3, approved: 0, rejected: 0 });
    assert.deepEqual(page.rows.map((r) => r.wallet), [lc(ALICE), lc(BOB), lc(CAROL)], "oldest first");
    const [a, b, cr] = page.rows;
    assert.equal(a.pebbles, 50);
    assert.equal(b.pebbles, null);
    assert.equal(a.banned, false);
    assert.equal(b.banned, true);
    assert.equal(a.sameIp, 2);
    assert.equal(b.sameIp, 2);
    assert.equal(cr.sameIp, 1);
    assert.equal(a.ipHash, b.ipHash);
    assert.deepEqual(Object.keys(a).sort(), ["banned", "createdAt", "ipHash", "note", "pebbles", "replyUrl", "reviewedAt", "reviewedBy", "sameIp", "shareUrl", "status", "updatedAt", "wallet", "xHandle"]);
    assert.ok(!("message" in a) && !("signature" in a));

    page = await (await c.api("/pebbles/admin/wl?q=@BOB", { token })).json();
    assert.deepEqual(page.rows.map((r) => r.wallet), [lc(BOB)]);
    page = await (await c.api(`/pebbles/admin/wl?q=${lc(CAROL).slice(2, 12)}`, { token })).json();
    assert.deepEqual(page.rows.map((r) => r.wallet), [lc(CAROL)]);
    page = await (await c.api("/pebbles/admin/wl?limit=1&offset=1", { token })).json();
    assert.equal(page.total, 3);
    assert.deepEqual(page.rows.map((r) => r.wallet), [lc(BOB)]);
    assert.equal((await c.api("/pebbles/admin/wl?status=maybe", { token })).status, 400);
    assert.equal((await c.api("/pebbles/admin/wl?q=%25", { token })).status, 400);

    // Review
    assert.equal((await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [], status: "approved" } })).status, 400);
    assert.equal((await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "maybe" } })).status, 400);
    assert.equal((await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "approved", note: "x".repeat(201) } })).status, 400);
    assert.equal((await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: Array(501).fill(lc(ALICE)), status: "approved" } })).status, 400);
    let r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE), lc(CAROL), "0x" + "99".repeat(20)], status: "approved", note: "=looks good, \"ok\"" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 2 });
    r = await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(BOB)], status: "rejected" } });
    assert.deepEqual(await r.json(), { ok: true, updated: 1 });
    page = await (await c.api("/pebbles/admin/wl?status=approved", { token })).json();
    assert.equal(page.total, 2);
    assert.deepEqual(page.counts, { pending: 0, approved: 2, rejected: 1 });
    assert.equal(page.rows[0].reviewedBy, lc(ADMIN));
    assert.equal(page.rows[0].reviewedAt, Math.floor(c.clock.ms / 1000));
    assert.equal(page.rows[0].note, '=looks good, "ok"');
    // A review without a note keeps the note.
    await c.api("/pebbles/admin/wl/review", { method: "POST", token, body: { wallets: [lc(ALICE)], status: "approved" } });
    assert.equal((await c.store.wlGet(lc(ALICE))).note, '=looks good, "ok"');
    assert.equal((await (await c.api(`/pebbles/wl/application/${lc(BOB)}`)).json()).status, "rejected");

    // Sync to the claims list "wl" of the testnet season chain.
    r = await c.api("/pebbles/admin/wl/sync-list", { method: "POST", token, body: {} });
    assert.deepEqual(await r.json(), { ok: true, label: "wl", chainId: CHAIN, count: 2 });
    const lists = await (await c.api(`/pebbles/admin/lists?chain=${CHAIN}`, { token })).json();
    assert.deepEqual(lists.find((l) => l.label === "wl").addresses, [lc(ALICE), lc(CAROL)]);

    // Export
    r = await c.api("/pebbles/admin/wl/export.csv", { token });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/csv/);
    assert.match(r.headers.get("content-disposition"), /wl-applications\.csv/);
    const lines = (await r.text()).trim().split("\n");
    assert.equal(lines[0], "wallet,xHandle,status,createdAt,updatedAt,shareUrl,replyUrl,note,reviewedBy,reviewedAt,ipHash,sameIp,pebbles,banned");
    assert.equal(lines.length, 4);
    assert.ok(lines[1].startsWith(`${lc(ALICE)},alice_pq,approved,`));
    assert.ok(lines[1].includes(`"'=looks good, ""ok"""`), lines[1]);
    assert.ok(lines[2].endsWith(",2,,true"), lines[2]);

    const audit = await (await c.api("/pebbles/admin/audit", { token })).json();
    const actions = audit.map((x) => x.action);
    for (const want of ["wl-review", "wl-sync-list", "wl-export"]) assert.ok(actions.includes(want), want);
  });
}

if (PG_URL)
  test("[postgres] WL rows can be neither deleted nor truncated, history is append-only", async () => {
    const S = STORES.find((x) => x.name === "postgres");
    const store = await S.make();
    try {
      const r = await store.wlApply({ wallet: lc(ALICE), xHandle: "a", shareUrl: "https://x.com/a/status/1", replyUrl: "https://x.com/a/status/2", message: "m", signature: "s", ipHash: null, ts: 1 });
      assert.ok(r.row);
      await assert.rejects(store.pool.query("DELETE FROM pebbles_wl"), /kept forever/);
      await assert.rejects(store.pool.query("TRUNCATE pebbles_wl"), /kept forever/);
      await assert.rejects(store.pool.query("DELETE FROM pebbles_wl_history"), /kept forever/);
      await assert.rejects(store.pool.query("UPDATE pebbles_wl_history SET action='x'"), /kept forever/);
      await assert.rejects(store.pool.query("TRUNCATE pebbles_wl_history"), /kept forever/);
      assert.equal((await store.wlList()).total, 1);
      // Concurrent applies with the same handle from two wallets: exactly one wins.
      const both = await Promise.all(
        [BOB, CAROL].map((w) => store.wlApply({ wallet: lc(w), xHandle: "Same", shareUrl: "https://x.com/Same/status/1", replyUrl: "https://x.com/Same/status/2", message: "m", signature: "s", ipHash: null, ts: 2 })),
      );
      assert.deepEqual(both.map((x) => (x.row ? "ok" : x.conflict)).sort(), ["handle", "ok"]);
      // Concurrent unsigned applies for the same new wallet with two handles: exactly one wins,
      // the other sees the committed row and gets "wallet" (no hijack through the race).
      const DAVE = "0x" + "d0".repeat(20);
      const race = await Promise.all(
        ["first_h", "second_h"].map((h) => store.wlApply({ wallet: DAVE, xHandle: h, shareUrl: `https://x.com/${h}/status/1`, replyUrl: `https://x.com/${h}/status/2`, message: "", signature: "", sameHandleOnly: true, ipHash: null, ts: 3 })),
      );
      assert.deepEqual(race.map((x) => (x.row ? "ok" : x.conflict)).sort(), ["ok", "wallet"]);
      const winner = race.find((x) => x.row).row.xHandle;
      assert.equal((await store.wlGet(DAVE)).xHandle, winner);
    } finally {
      await store.close();
    }
  });
