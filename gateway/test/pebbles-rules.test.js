import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEvent } from "../src/pebbles/engine.js";
import { RULES, dayOf } from "../src/pebbles/rules.js";
import { STORES, CHAIN, VAULT, FACTORY, W, TX } from "./pebbles-helpers.js";

const DAY0 = 1_796_000_000 - (1_796_000_000 % 86400); // a UTC midnight
const ETH = 10n ** 18n;

/** A little chain simulator over a store: each call is one indexed chunk. */
function sim(store) {
  let block = 100;
  let tx = 0;
  const ev = (name, args, ts, extra = {}) => ({ name, args, txHash: TX(++tx), logIndex: 0, block: ++block, ts, address: name === "CollectionCreated" ? FACTORY : VAULT, ...extra });
  return {
    ev,
    async run(events, opts) {
      await store.indexChunk(CHAIN, ++block, async (t) => {
        for (const e of events) await applyEvent(t, e, opts);
      });
    },
    async pebbles(wallet) {
      return (await store.totals(CHAIN, null)).find((r) => r.wallet === wallet)?.pebbles ?? 0;
    },
    async kinds(wallet) {
      return (await store.breakdown(CHAIN, null, [wallet])).get(wallet) ?? {};
    },
  };
}

const open = (s, id, wallet, ts) => s.ev("AccountOpened", { accountId: BigInt(id), cosigner: wallet, mainKeyId: "0x" + "00".repeat(16), recoveryKeyId: "0x" + "00".repeat(16) }, ts);
const mint = (s, id, collection, first, qty, ts) => s.ev("NftMinted", { accountId: BigInt(id), collection, firstTokenId: BigInt(first), quantity: BigInt(qty) }, ts);
const list = (s, listingId, seller, price, ts) => s.ev("Listed", { listingId: BigInt(listingId), seller: BigInt(seller), collection: W(0xc0), tokenId: 1n, price }, ts);
const sold = (s, listingId, buyerAccount, payer, price, ts) => s.ev("Sold", { listingId: BigInt(listingId), buyerAccount: BigInt(buyerAccount), buyer: payer, price }, ts);
const created = (s, collection, creator, ts) => s.ev("CollectionCreated", { collection, creatorAccountId: BigInt(creator), name: "X", symbol: "X" }, ts);

for (const S of STORES) {
  test(`[${S.name}] account: +50 once per wallet per chain`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    await s.run([open(s, 1, W(1), DAY0), open(s, 2, W(1), DAY0 + 5), open(s, 3, W(2), DAY0 + 6)]);
    assert.equal(await s.pebbles(W(1)), RULES.accountOpen);
    assert.equal(await s.pebbles(W(2)), RULES.accountOpen);
  });

  test(`[${S.name}] mint: +10 per item, 30 items a UTC day; reserve mints earn nothing`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const C = W(0xc0);
    await s.run([open(s, 1, W(1), DAY0)]);
    await s.run([mint(s, 1, C, 1, 25, DAY0 + 10), mint(s, 1, C, 26, 10, DAY0 + 20)]);
    assert.deepEqual(await s.kinds(W(1)), { account: 50, mint: 300 });
    await s.run([mint(s, 1, C, 36, 5, DAY0 + 86400)]);
    assert.equal((await s.kinds(W(1))).mint, 350);
    // A reserve mint (ReserveMinted in the same tx with the same first id) is skipped.
    const r = mint(s, 1, C, 41, 5, DAY0 + 86400 + 5);
    await s.run([r], { reserveKeys: new Set([`${r.txHash}|${C}|41`]) });
    assert.equal((await s.kinds(W(1))).mint, 350);
  });

  test(`[${S.name}] list: +2 per listing, 10 a day`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    await s.run([open(s, 1, W(1), DAY0)]);
    await s.run(Array.from({ length: 13 }, (_, i) => list(s, i + 1, 1, ETH, DAY0 + i)));
    assert.equal((await s.kinds(W(1))).list, 20);
  });

  test(`[${S.name}] trades: +15/+15; anti-wash (same wallet, same account, seller pays, tiny price)`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const A = W(0xa);
    const B = W(0xb);
    await s.run([open(s, 1, A, DAY0), open(s, 2, B, DAY0), open(s, 3, A, DAY0)]); // A owns accounts 1 and 3
    const p = 10n ** 15n;
    await s.run([list(s, 1, 1, p, DAY0 + 1), sold(s, 1, 2, B, p, DAY0 + 2)]); // A -> B: counts
    assert.equal((await s.kinds(A)).sell, 15);
    assert.equal((await s.kinds(B)).buy, 15);
    await s.run([list(s, 2, 1, p, DAY0 + 3), sold(s, 2, 3, A, p, DAY0 + 4)]); // A's two accounts
    await s.run([list(s, 3, 1, p, DAY0 + 5), sold(s, 3, 1, A, p, DAY0 + 6)]); // same account
    await s.run([list(s, 4, 1, p, DAY0 + 7), sold(s, 4, 2, A, p, DAY0 + 8)]); // seller A pays for B
    await s.run([list(s, 5, 1, 10n ** 13n, DAY0 + 9), sold(s, 5, 2, B, 10n ** 13n, DAY0 + 10)]); // below 0.0001 ETH
    assert.equal((await s.kinds(A)).sell, 15);
    assert.equal((await s.kinds(B)).buy, 15);
    assert.equal((await s.kinds(A)).buy, undefined);
  });

  test(`[${S.name}] trades: 3 per wallet pair a day, 300 trade Pebbles per wallet a day`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const A = W(0xa);
    const B = W(0xb);
    const evs = [open(s, 1, A, DAY0), open(s, 2, B, DAY0)];
    for (let i = 0; i < 30; i++) evs.push(open(s, 100 + i, W(0x1000 + i), DAY0));
    await s.run(evs);
    const p = 10n ** 15n;
    let id = 0;
    const trades = [];
    for (let i = 0; i < 5; i++) trades.push(list(s, ++id, 1, p, DAY0 + 100 + i), sold(s, id, 2, B, p, DAY0 + 100 + i));
    await s.run(trades);
    assert.equal((await s.kinds(A)).sell, 45, "A-B pair: only 3 trades count");
    // next day the pair counts again
    await s.run([list(s, ++id, 2, p, DAY0 + 86400), sold(s, id, 1, A, p, DAY0 + 86401)]);
    assert.equal((await s.kinds(A)).buy, 15);
    // A sells to 30 different wallets in one day: 300 trade Pebbles max
    const many = [];
    for (let i = 0; i < 30; i++) many.push(list(s, ++id, 1, p, DAY0 + 2 * 86400 + i), sold(s, id, 100 + i, W(0x1000 + i), p, DAY0 + 2 * 86400 + i));
    await s.run(many);
    const k = await s.kinds(A);
    assert.equal(k.sell - 45, 300);
    assert.equal(dayOf(DAY0 + 2 * 86400), dayOf(DAY0) + 2);
  });

  test(`[${S.name}] launch +200 (3 counted), creator +2/item minted by others (500 cap), burn +20`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const C = W(0xc);
    const M = W(0xd);
    await s.run([open(s, 1, C, DAY0), open(s, 2, M, DAY0), open(s, 3, C, DAY0)]);
    const cols = [W(0xc1), W(0xc2), W(0xc3), W(0xc4)];
    await s.run(cols.map((col) => created(s, col, 1, DAY0 + 1)));
    assert.equal((await s.kinds(C)).launch, 600);
    // creator mints its own collection: nothing for the creator side (account 1 and account 3 are both C)
    await s.run([mint(s, 3, cols[0], 1, 5, DAY0 + 2)]);
    assert.equal((await s.kinds(C)).creator_mint, undefined);
    // others mint: +2 per item, up to 500 per collection (over days so the minter cap does not matter)
    const evs = [];
    for (let d = 0; d < 10; d++) evs.push(mint(s, 2, cols[0], 100 + d * 30, 30, DAY0 + d * 86400 + 3));
    await s.run(evs);
    assert.equal((await s.kinds(C)).creator_mint, 500);
    await s.run([s.ev("LaunchCreditEarned", { accountId: 2n, collection: cols[1], tokenId: 7n, credits: 1n }, DAY0 + 4)]);
    assert.equal((await s.kinds(M)).burn, 20);
  });

  test(`[${S.name}] cosigner change: later awards go to the new wallet`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    await s.run([open(s, 1, W(1), DAY0), s.ev("CosignerChanged", { accountId: 1n, cosigner: W(2) }, DAY0 + 1), mint(s, 1, W(0xc0), 1, 1, DAY0 + 2)]);
    assert.equal((await s.kinds(W(1))).mint, undefined);
    assert.equal((await s.kinds(W(2))).mint, 10);
  });

  test(`[${S.name}] referral: paid once when the referred wallet has an account and a mint`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const R = W(0x77);
    const N = W(0x88);
    await s.run([open(s, 1, R, DAY0)]);
    await store.tx(CHAIN, (tx) => tx.bindReferral(N, R, DAY0 + 10));
    await s.run([open(s, 2, N, DAY0 + 20)]);
    assert.equal((await s.kinds(R)).referral, undefined, "no mint or trade yet");
    await s.run([mint(s, 2, W(0xc0), 1, 1, DAY0 + 30), mint(s, 2, W(0xc0), 2, 1, DAY0 + 40)]);
    assert.equal((await s.kinds(R)).referral, RULES.referrer);
    assert.equal((await s.kinds(N)).referred, RULES.referred);
    const rows = (await store.recentAwards(CHAIN, N, 10)).filter((r) => r.kind === "referred");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ts, DAY0 + 30);
  });

  test(`[${S.name}] referral: a referrer is paid for its first ${RULES.referralsPaidPerReferrer} qualifying referred wallets per chain only`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const cap = RULES.referralsPaidPerReferrer;
    assert.equal(cap, 25);
    const R = W(0x77);
    await s.run([open(s, 1, R, DAY0)]);
    const referred = Array.from({ length: cap + 3 }, (_, i) => W(0x1000 + i));
    for (const N of referred) await store.tx(CHAIN, (tx) => tx.bindReferral(N, R, DAY0 + 10));
    // one chunk per referred wallet: open + mint
    for (const [i, N] of referred.entries()) await s.run([open(s, 100 + i, N, DAY0 + 20 + i), mint(s, 100 + i, W(0xc0), 1 + i, 1, DAY0 + 20 + i)]);
    assert.equal((await s.kinds(R)).referral, cap * RULES.referrer, "capped");
    const paidFor = (await store.recentAwards(CHAIN, R, 100)).filter((r) => r.kind === "referral").map((r) => r.note);
    assert.deepEqual(new Set(paidFor), new Set(referred.slice(0, cap)), "the first ones to qualify");
    for (const N of referred) assert.equal((await s.kinds(N)).referred, RULES.referred, "every referred wallet still gets its bonus");
    // the cap is per chain: another chain starts from zero
    const OTHER = CHAIN + 1;
    await store.indexChunk(OTHER, 1000, async (tx) => {
      await applyEvent(tx, { ...open(s, 1, R, DAY0), txHash: TX(9001) });
    });
    const N2 = W(0x2000);
    await store.tx(OTHER, (tx) => tx.bindReferral(N2, R, DAY0 + 10));
    await store.indexChunk(OTHER, 1001, async (tx) => {
      await applyEvent(tx, { ...open(s, 2, N2, DAY0 + 20), txHash: TX(9002) });
      await applyEvent(tx, { ...mint(s, 2, W(0xc0), 1, 1, DAY0 + 30), txHash: TX(9003) });
    });
    assert.equal((await store.breakdown(OTHER, null, [R])).get(R)?.referral, RULES.referrer);
  });

  test(`[${S.name}] referral: a bind made after the 24 h window (indexer lag) never pays`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const R = W(0x77);
    const N = W(0x88);
    await s.run([open(s, 1, R, DAY0)]);
    // The API accepted the bind because the indexer had not seen N's account yet.
    await store.tx(CHAIN, (tx) => tx.bindReferral(N, R, DAY0 + 20 + RULES.referralBindWindowSec + 1));
    await s.run([open(s, 2, N, DAY0 + 20), mint(s, 2, W(0xc0), 1, 1, DAY0 + 30)]);
    assert.equal((await s.kinds(R)).referral, undefined);
    assert.equal((await s.kinds(N)).referred, undefined);
  });

  test(`[${S.name}] idempotent: an event applied twice counts once; a failed chunk leaves nothing`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const s = sim(store);
    const e = open(s, 1, W(1), DAY0);
    const m = mint(s, 1, W(0xc0), 1, 3, DAY0 + 1);
    await s.run([e, m]);
    await s.run([e, m]);
    assert.deepEqual(await s.kinds(W(1)), { account: 50, mint: 30 });
    const m2 = mint(s, 1, W(0xc0), 4, 3, DAY0 + 2);
    await assert.rejects(
      store.indexChunk(CHAIN, 10_000, async (tx) => {
        await applyEvent(tx, m2);
        throw new Error("crash");
      }),
      /crash/,
    );
    assert.equal((await s.kinds(W(1))).mint, 30, "rolled back");
    assert.ok((await store.getCursor(CHAIN)) < 10_000, "cursor not moved");
    await s.run([m2]);
    assert.equal((await s.kinds(W(1))).mint, 60, "applies after the retry (it was not marked seen)");
  });
}
