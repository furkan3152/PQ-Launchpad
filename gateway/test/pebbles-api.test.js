import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress } from "viem";
import { startTest, rpc, fakeUpstream } from "./helpers.js";
import { createPebbles } from "../src/pebbles/service.js";
import { applyEvent } from "../src/pebbles/engine.js";
import { referralCode } from "../src/pebbles/codes.js";
import { referralMessage, adminMessage, issueToken, verifyToken } from "../src/pebbles/sig.js";
import { STORES, CHAIN, VAULT, W, TX, pebblesCfg } from "./pebbles-helpers.js";

// Throwaway test keys (well-known patterns, never funded).
const KEY = (b) => "0x" + b.repeat(32);
const ADMIN = privateKeyToAccount(KEY("a1"));
const OTHER = privateKeyToAccount(KEY("b2"));
const ALICE = privateKeyToAccount(KEY("c3")); // referrer
const BOB = privateKeyToAccount(KEY("d4")); // referred
const CAROL = privateKeyToAccount(KEY("e5"));
const SECRET = "x".repeat(40);
const CUTOFF = 1797537600;
const lc = (a) => a.address.toLowerCase();

async function setup(t, S, env = {}) {
  const store = await S.make();
  const clock = { ms: (CUTOFF - 86400) * 1000 };
  const cfg = pebblesCfg({ ADMIN_WALLETS: ADMIN.address, ADMIN_TOKEN_SECRET: SECRET, ...env });
  const pebbles = createPebbles({ cfg, store, startIndexers: false, now: () => clock.ms, log: () => {} });
  await pebbles.start();
  const up = fakeUpstream(() => ({ result: "0x1" }));
  const s = await startTest({ RATE_LIMIT_RPS: "0" }, { fetchImpl: up.fetchImpl, pebbles });
  t.after(s.close);
  const api = (path, { method = "GET", body, token, origin = "https://qwaddle.app" } = {}) =>
    fetch(s.url + path, {
      method,
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  let block = 1000;
  let n = 0;
  const events = async (list) => {
    await store.indexChunk(CHAIN, ++block, async (tx) => {
      for (const [name, args, ts] of list) await applyEvent(tx, { name, args, txHash: TX(++n), logIndex: 0, block, ts, address: VAULT });
    });
  };
  const open = (id, acct, ts) => ["AccountOpened", { accountId: BigInt(id), cosigner: lc(acct), mainKeyId: "0x" + "00".repeat(16), recoveryKeyId: "0x" + "00".repeat(16) }, ts];
  const mint = (id, qty, ts) => ["NftMinted", { accountId: BigInt(id), collection: W(0xc0), firstTokenId: 1n, quantity: BigInt(qty) }, ts];
  const nowSec = () => Math.floor(clock.ms / 1000);
  return { store, clock, pebbles, s, api, events, open, mint, nowSec };
}

async function login(ctx, signer = ADMIN, nonce = "nonce-" + Math.random().toString(36).slice(2) + "-abcdefgh") {
  const message = adminMessage({ issued: new Date(ctx.clock.ms).toISOString(), nonce });
  const signature = await signer.signMessage({ message });
  return ctx.api("/pebbles/admin/login", { method: "POST", body: { message, signature } });
}

test("without DATABASE_URL, /pebbles/* answers 503 and the RPC proxy still works", async (t) => {
  const up = fakeUpstream(() => ({ result: "0x1237" }));
  const s = await startTest({}, { fetchImpl: up.fetchImpl });
  t.after(s.close);
  const r = await fetch(s.url + "/pebbles/config", { headers: { origin: "https://qwaddle.app" } });
  assert.equal(r.status, 503);
  assert.equal(r.headers.get("access-control-allow-origin"), "https://qwaddle.app");
  assert.equal((await (await s.post(rpc(1, "eth_chainId"))).json()).result, "0x1237");
  assert.equal((await fetch(s.url + "/pebbles/config", { headers: { origin: "https://evil.example" } })).status, 403);
});

test("admin tokens: HMAC, expiry, admin list", () => {
  const admins = new Set(["0xabc"]);
  const { token } = issueToken(SECRET, "0xabc", 1000, 1800);
  assert.equal(verifyToken(SECRET, token, 1001, admins), "0xabc");
  assert.equal(verifyToken(SECRET, token, 2800, admins), null, "expired");
  assert.equal(verifyToken("y".repeat(40), token, 1001, admins), null, "other secret");
  assert.equal(verifyToken(SECRET, token, 1001, new Set()), null, "no longer an admin");
  const [p, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ a: "0xabc", e: 99999 })).toString("base64url");
  assert.equal(verifyToken(SECRET, `${forged}.${sig}`, 1001, admins), null, "payload changed");
  assert.equal(verifyToken(SECRET, `${p}.${sig}.x`, 1001, admins), null);
});

for (const S of STORES) {
  test(`[${S.name}] public API: config, leaderboard, season cutoff, wallet, CORS`, async (t) => {
    const c = await setup(t, S);
    const A = lc(ALICE);
    const B = lc(BOB);
    await c.events([c.open(1, ALICE, CUTOFF - 1000), c.open(2, BOB, CUTOFF - 900), c.mint(2, 3, CUTOFF - 800), c.mint(1, 30, CUTOFF + 10)]);
    const cfg = await (await c.api("/pebbles/config")).json();
    assert.equal(cfg.name, "Pebbles");
    assert.equal(cfg.seasons.testnet1.endTs, CUTOFF);
    assert.equal(cfg.rules.mintPerItem, 10);
    assert.equal(cfg.rules.referralsPaidPerReferrer, 25);
    assert.ok(!JSON.stringify(cfg).toLowerCase().includes("krill"));
    assert.equal((await c.api("/krill/config")).status, 404, "no old /krill/* alias");
    assert.equal((await c.api("/krill/leaderboard")).status, 404);

    let res = await c.api("/pebbles/leaderboard?chain=46630");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-total-count"), "2");
    assert.deepEqual(await res.json(), [
      { rank: 1, wallet: A, pebbles: 350 },
      { rank: 2, wallet: B, pebbles: 80 },
    ]);
    res = await c.api("/pebbles/leaderboard?chain=46630&season=testnet1");
    assert.deepEqual(await res.json(), [
      { rank: 1, wallet: B, pebbles: 80 },
      { rank: 2, wallet: A, pebbles: 50 },
    ]);
    assert.deepEqual(await (await c.api("/pebbles/leaderboard?season=testnet1&limit=1&offset=1")).json(), [{ rank: 2, wallet: A, pebbles: 50 }]);
    assert.equal((await c.api("/pebbles/leaderboard?chain=4663")).status, 400);
    assert.equal((await c.api("/pebbles/leaderboard?season=constructor")).status, 400);
    assert.equal((await c.api("/pebbles/leaderboard?limit=100000")).status, 400);

    const w = await (await c.api(`/pebbles/wallet/${ALICE.address}?chain=46630`)).json();
    assert.equal(w.pebbles, 350);
    assert.equal(w.rank, 1);
    assert.deepEqual(w.breakdown, { account: 50, mint: 300 });
    assert.equal(w.referralCode, referralCode(A));
    assert.equal(w.recent.length, 2);
    const ws = await (await c.api(`/pebbles/wallet/${A}?season=testnet1`)).json();
    assert.equal(ws.pebbles, 50);
    assert.equal(ws.rank, 2);
    assert.equal((await c.api("/pebbles/wallet/0x123")).status, 400);
    assert.equal((await c.api("/pebbles/nope")).status, 404);
    const pre = await fetch(c.s.url + "/pebbles/admin/wallets", { method: "OPTIONS", headers: { origin: "https://qwaddle.app" } });
    assert.match(pre.headers.get("access-control-allow-headers"), /authorization/);
  });

  test(`[${S.name}] referral bind: EIP-191 signature, freshness, self, cycles, 24 h window`, async (t) => {
    const c = await setup(t, S);
    const A = lc(ALICE);
    const B = lc(BOB);
    const now = c.nowSec();
    await c.events([c.open(1, ALICE, now - 100), c.open(2, CAROL, now - 50)]);
    const codeA = referralCode(A);
    const bind = async (signer, { wallet = lc(signer), code = codeA, issuedMs = c.clock.ms, chainId = CHAIN, sign = signer } = {}) => {
      const message = referralMessage({ chainId, wallet, code, issued: new Date(issuedMs).toISOString() });
      const signature = await sign.signMessage({ message });
      return c.api("/pebbles/referral", { method: "POST", body: { message, signature } });
    };
    assert.equal((await bind(BOB, { sign: CAROL })).status, 401, "signed by another wallet");
    assert.equal((await bind(BOB, { issuedMs: c.clock.ms - 11 * 60_000 })).status, 400, "stale");
    assert.equal((await bind(BOB, { issuedMs: c.clock.ms + 5 * 60_000 })).status, 400, "future");
    assert.equal((await bind(BOB, { code: "ZZZZZZZZ" })).status, 404, "unknown code");
    assert.equal((await bind(ALICE)).status, 400, "self");
    assert.equal((await bind(BOB, { chainId: 4663 })).status, 400, "unknown chain");
    const bad = await c.api("/pebbles/referral", { method: "POST", body: { message: "hello", signature: "0x00" } });
    assert.equal(bad.status, 400);
    // a referrer must have opened a PQ account
    assert.equal((await bind(CAROL, { code: referralCode(B) })).status, 404, "Bob's code is not registered yet");

    let r = await bind(BOB);
    assert.equal(r.status, 200, await r.clone().text());
    assert.deepEqual(await r.json(), { ok: true, chainId: CHAIN, wallet: B, referredBy: A, paid: false });
    assert.equal((await bind(BOB)).status, 409, "only once");

    // Bob opens and mints: Alice +100, Bob +25
    await c.events([c.open(3, BOB, now + 10), c.mint(3, 1, now + 20)]);
    const a = await (await c.api(`/pebbles/wallet/${A}`)).json();
    assert.equal(a.breakdown.referral, 100);
    const b = await (await c.api(`/pebbles/wallet/${B}`)).json();
    assert.equal(b.breakdown.referred, 25);
    assert.equal(b.referredBy, A);

    // cycle: Alice cannot bind Bob (who was referred by Alice)
    assert.equal((await bind(ALICE, { code: referralCode(B) })).status, 400, "cycle");

    // Carol opened 50 s before "now"; after 24 h her window is closed
    c.clock.ms += 25 * 3600 * 1000;
    assert.equal((await bind(CAROL)).status, 409, "window passed");
  });

  test(`[${S.name}] referral paid at bind time when the referred wallet is already active`, async (t) => {
    const c = await setup(t, S);
    const now = c.nowSec();
    await c.events([c.open(1, ALICE, now - 100), c.open(2, BOB, now - 50), c.mint(2, 1, now - 40)]);
    const message = referralMessage({ chainId: CHAIN, wallet: BOB.address, code: referralCode(lc(ALICE)), issued: new Date(c.clock.ms).toISOString() });
    const r = await c.api("/pebbles/referral", { method: "POST", body: { message, signature: await BOB.signMessage({ message }) } });
    assert.equal((await r.json()).paid, true);
    assert.equal((await (await c.api(`/pebbles/wallet/${lc(ALICE)}`)).json()).breakdown.referral, 100);
  });

  test(`[${S.name}] admin login: bad signature, replayed nonce, expired token`, async (t) => {
    const c = await setup(t, S);
    assert.equal((await c.api("/pebbles/admin/me")).status, 401);
    assert.equal((await login(c, OTHER)).status, 401, "not an admin wallet");
    const nonce = "replay-test-nonce-1234";
    const ok = await login(c, ADMIN, nonce);
    assert.equal(ok.status, 200);
    const { token, admin, expiresAt } = await ok.json();
    assert.equal(admin, lc(ADMIN));
    assert.equal(expiresAt, c.nowSec() + 1800);
    assert.equal((await login(c, ADMIN, nonce)).status, 401, "nonce replay");
    const stale = adminMessage({ issued: new Date(c.clock.ms - 20 * 60_000).toISOString(), nonce: "stale-nonce-123456789" });
    assert.equal((await c.api("/pebbles/admin/login", { method: "POST", body: { message: stale, signature: await ADMIN.signMessage({ message: stale }) } })).status, 401);
    const wrongSig = adminMessage({ issued: new Date(c.clock.ms).toISOString(), nonce: "wrong-sig-nonce-12345" });
    assert.equal((await c.api("/pebbles/admin/login", { method: "POST", body: { message: wrongSig, signature: "0x" + "ab".repeat(65) } })).status, 401);
    assert.equal((await c.api("/pebbles/admin/me", { token })).status, 200);
    assert.equal((await c.api("/pebbles/admin/me", { token: token.slice(0, -2) + "AA" })).status, 401);
    c.clock.ms += 31 * 60_000;
    assert.equal((await c.api("/pebbles/admin/me", { token })).status, 401, "expired");
  });

  test(`[${S.name}] admin off without ADMIN_TOKEN_SECRET`, async (t) => {
    const c = await setup(t, S, { ADMIN_TOKEN_SECRET: "" });
    assert.equal((await login(c)).status, 503);
    assert.equal((await c.api("/pebbles/admin/me", { token: "x.y" })).status, 503);
  });

  test(`[${S.name}] admin: adjust, ban, export, event lists, claim list with an OpenZeppelin Merkle root`, async (t) => {
    const c = await setup(t, S);
    const { token } = await (await login(c)).json();
    const wallets = Array.from({ length: 6 }, (_, i) => privateKeyToAccount(KEY((0x10 + i).toString(16))));
    await c.events(wallets.map((w, i) => c.open(i + 1, w, CUTOFF - 5000 + i)));
    await c.events(wallets.map((w, i) => c.mint(i + 1, i + 1, CUTOFF - 4000)));
    const [w0, w1, w2, w3, w4, w5] = wallets.map(lc);
    // after the cutoff: counts all-time, not in the season
    await c.events([c.mint(1, 20, CUTOFF + 100)]);

    let r = await c.api("/pebbles/admin/adjust", { method: "POST", token, body: { chain: CHAIN, wallet: w0, points: 5, reason: "event bonus", inSeason: true } });
    assert.equal(r.status, 200);
    assert.equal((await c.api("/pebbles/admin/adjust", { method: "POST", token, body: { chain: CHAIN, wallet: w0, points: 5 } })).status, 400, "reason required");
    r = await c.api("/pebbles/admin/ban", { method: "POST", token, body: { wallet: w5, reason: "sybil" } });
    assert.equal(r.status, 200);
    const board = await (await c.api("/pebbles/leaderboard?season=testnet1")).json();
    assert.deepEqual(
      board.map((x) => x.wallet),
      [w4, w3, w2, w1, w0],
    );
    assert.equal(board.at(-1).pebbles, 50 + 10 + 5);
    const list = await (await c.api("/pebbles/admin/wallets?season=testnet1&banned=only", { token })).json();
    assert.equal(list.total, 1);
    assert.equal(list.rows[0].wallet, w5);
    assert.equal(list.rows[0].rank, null);
    const search = await (await c.api(`/pebbles/admin/wallets?q=${w2.slice(2, 12)}`, { token })).json();
    assert.equal(search.rows[0].wallet, w2);
    const csv = await (await c.api("/pebbles/admin/export.csv?season=testnet1", { token })).text();
    assert.ok(csv.startsWith("rank,wallet,pebbles,account,mint"));
    assert.ok(!csv.includes(w5), "banned wallets are not exported");
    assert.equal(csv.trim().split("\n").length, 6);

    // event winners (one overlaps the leaderboard, one is banned, one is new)
    const outsider = "0x" + "ee".repeat(20);
    r = await c.api("/pebbles/admin/lists", { method: "POST", token, body: { chain: CHAIN, label: "art contest", addresses: [w4, w5, outsider, outsider.toUpperCase().replace("0X", "0x")] } });
    assert.equal((await r.json()).count, 3);
    // default without an "event" list: the top N only
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "top-only" } });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).addresses, [w4, w3]);
    // excludeLabels: event winners are skipped on the leaderboard, not added
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "top-skip", excludeLabels: ["art contest"] } });
    assert.deepEqual((await r.json()).addresses, [w3, w2]);
    assert.equal((await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { labels: ["nope"] } })).status, 400);
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "wl-test", labels: ["art contest"] } });
    assert.equal(r.status, 200);
    const snap = await r.json();
    // winners first (w4, outsider), then the 2 best leaderboard wallets not already in: w3, w2
    assert.deepEqual(new Set(snap.addresses), new Set([w4, outsider, w3, w2]));
    assert.equal(snap.count, 4);
    const tree = StandardMerkleTree.of(
      snap.addresses.map((a) => [getAddress(a)]),
      ["address"],
    );
    assert.equal(snap.root, tree.root);
    for (const a of snap.addresses) assert.ok(StandardMerkleTree.verify(snap.root, ["address"], [getAddress(a)], snap.proofs[a]));

    // The default adds no list: top N only. A list labelled "event" is added when asked, deduplicated.
    const ev1 = "0x" + "e1".repeat(20);
    r = await c.api("/pebbles/admin/lists", { method: "POST", token, body: { chain: CHAIN, label: "event", addresses: [w3, w5, ev1] } });
    assert.equal(r.status, 200);
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "default-top-only" } });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).params.labels, [], "default: no event list");
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "default-event", labels: ["event"] } });
    assert.equal(r.status, 200);
    let def = await r.json();
    // event winners w3 and ev1 (w5 is banned), then the 2 best leaderboard wallets not already in: w4, w2
    assert.deepEqual(new Set(def.addresses), new Set([w3, ev1, w4, w2]));
    assert.equal(def.count, 4);
    assert.equal(def.params.fromBoard, 2);
    assert.equal(def.params.winners, 2);
    assert.deepEqual(def.params.labels, ["event"]);
    // excludeLabels still applies to the leaderboard part
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "default-event-skip", labels: ["event"], excludeLabels: ["art contest"] } });
    def = await r.json();
    assert.deepEqual(new Set(def.addresses), new Set([w3, ev1, w2, w1]), "w4 is on the excluded list");
    // labels: [] turns the default off
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "no-event", labels: [] } });
    assert.deepEqual((await r.json()).addresses, [w4, w3]);
    // excludeLabels: ["event"] also turns the default off, and skips the winners on the leaderboard
    r = await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { top: 2, name: "event-excluded", excludeLabels: ["event"] } });
    def = await r.json();
    assert.deepEqual(def.params.labels, []);
    assert.deepEqual(def.addresses, [w4, w2], "w3 is an event winner, so it is skipped, not added");
    // a list cannot be both added and excluded
    assert.equal((await c.api("/pebbles/admin/claimlist", { method: "POST", token, body: { labels: ["event"], excludeLabels: ["event"] } })).status, 400);

    // public claim proofs only for finalized snapshots; finalized ones cannot be deleted
    assert.equal((await c.api(`/pebbles/claim/${snap.id}/${w3}`)).status, 404);
    r = await c.api(`/pebbles/admin/snapshots/${snap.id}/finalize`, { method: "POST", token });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).finalized, true);
    assert.equal((await c.api(`/pebbles/admin/snapshots/${snap.id}/finalize`, { method: "POST", token })).status, 409);
    assert.equal((await c.api(`/pebbles/admin/snapshots/${snap.id}/delete`, { method: "POST", token })).status, 409);
    const claim = await (await c.api(`/pebbles/claim/${snap.id}/${w3}`)).json();
    assert.equal(claim.eligible, true);
    assert.equal(claim.root, tree.root);
    assert.ok(StandardMerkleTree.verify(claim.root, ["address"], [getAddress(w3)], claim.proof));
    assert.equal((await (await c.api(`/pebbles/claim/${snap.id}/${w0}`)).json()).eligible, false);
    const full = await (await c.api(`/pebbles/admin/snapshots/${snap.id}?proofs=1`, { token })).json();
    assert.deepEqual(full.proofs[w3], claim.proof);
    if (S.name === "postgres") {
      await assert.rejects(c.store.pool.query("UPDATE pebbles_snapshots SET root='0x00' WHERE id=$1", [snap.id]), /finalized/);
      await assert.rejects(c.store.pool.query("DELETE FROM pebbles_snapshots WHERE id=$1", [snap.id]), /finalized/);
    }
    const audit = await (await c.api("/pebbles/admin/audit", { token })).json();
    assert.ok(["login", "adjust", "ban", "export", "list", "snapshot", "finalize"].every((a) => audit.some((x) => x.action === a)));
    assert.equal((await c.api("/pebbles/admin/unban", { method: "POST", token, body: { wallet: w5 } })).status, 200);
    assert.equal((await (await c.api("/pebbles/leaderboard?season=testnet1")).json()).length, 6);
  });
}
