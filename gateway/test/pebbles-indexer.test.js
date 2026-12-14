import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAbi } from "viem";
import { createIndexer } from "../src/pebbles/indexer.js";
import { VAULT_ABI, FACTORY_ABI, COLLECTION_ABI } from "../src/pebbles/abi.js";
import { STORES, CHAIN, VAULT, FACTORY, W, TX, pebblesCfg, encodeLog, fakeChain } from "./pebbles-helpers.js";

const COL = W(0xc0);
/** Paid GTD mint event (QwaddleCollection.claimMint); the indexer does not read it. */
const GTD_ABI = parseAbi(["event ClaimMinted(address indexed wallet, uint256 indexed firstId, uint256 quantity, uint256 accountId)"]);
const K16 = "0x" + "11".repeat(16);

function chainLogs() {
  return [
    encodeLog(VAULT_ABI, "AccountOpened", { accountId: 1n, cosigner: W(1), mainKeyId: K16, recoveryKeyId: K16 }, { address: VAULT, block: 150, logIndex: 0, txHash: TX(1) }),
    encodeLog(VAULT_ABI, "AccountOpened", { accountId: 2n, cosigner: W(2), mainKeyId: K16, recoveryKeyId: K16 }, { address: VAULT, block: 151, logIndex: 3, txHash: TX(2) }),
    encodeLog(FACTORY_ABI, "CollectionCreated", { collection: COL, creatorAccountId: 1n, name: "Frost", symbol: "FRST" }, { address: FACTORY, block: 2500, logIndex: 0, txHash: TX(3) }),
    // team reserve mint: ReserveMinted (collection) then NftMinted (vault), same tx
    encodeLog(COLLECTION_ABI, "ReserveMinted", { firstId: 1n, quantity: 5n }, { address: COL, block: 2600, logIndex: 0, txHash: TX(4) }),
    encodeLog(VAULT_ABI, "NftMinted", { accountId: 1n, collection: COL, firstTokenId: 1n, quantity: 5n }, { address: VAULT, block: 2600, logIndex: 1, txHash: TX(4) }),
    // public mint by wallet 2
    encodeLog(VAULT_ABI, "NftMinted", { accountId: 2n, collection: COL, firstTokenId: 6n, quantity: 2n }, { address: VAULT, block: 2601, logIndex: 0, txHash: TX(5) }),
    // reserve claim (new collections): NftMinted then ReserveClaimed, same tx: no mint Pebbles
    encodeLog(VAULT_ABI, "NftMinted", { accountId: 2n, collection: COL, firstTokenId: 9n, quantity: 1n }, { address: VAULT, block: 2602, logIndex: 0, txHash: TX(8) }),
    encodeLog(COLLECTION_ABI, "ReserveClaimed", { wallet: W(2), tokenId: 9n, accountId: 2n }, { address: COL, block: 2602, logIndex: 1, txHash: TX(8) }),
    // close to the head: not final yet
    encodeLog(VAULT_ABI, "NftMinted", { accountId: 2n, collection: COL, firstTokenId: 8n, quantity: 1n }, { address: VAULT, block: 9990, logIndex: 0, txHash: TX(6) }),
    // another contract's log with the same topic is ignored
    encodeLog(VAULT_ABI, "AccountOpened", { accountId: 9n, cosigner: W(9), mainKeyId: K16, recoveryKeyId: K16 }, { address: W(0xbad), block: 160, logIndex: 0, txHash: TX(7) }),
  ];
}

async function drain(ix, max = 100) {
  for (let i = 0; i < max; i++) if ((await ix.step()) === "idle") return i;
  throw new Error("indexer never caught up");
}

const pebblesOf = async (store, w) => (await store.totals(CHAIN, null)).find((r) => r.wallet === w)?.pebbles ?? 0;

for (const S of STORES) {
  test(`[${S.name}] indexer: scans in chunks to head-20, skips reserve mints, timestamps blocks`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = pebblesCfg();
    const chain = fakeChain({ head: 10_000, logs: chainLogs() });
    const ix = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    await drain(ix);
    assert.equal(ix.status().cursor, 9980);
    assert.equal(await pebblesOf(store, W(1)), 50 + 200 + 4, "account + launch + creator 2x2 (reserve mints and claims earn nothing)");
    assert.equal(await pebblesOf(store, W(2)), 50 + 20);
    assert.equal(await pebblesOf(store, W(9)), 0, "logs of other contracts are ignored");
    const mint = (await store.recentAwards(CHAIN, W(2), 5)).find((r) => r.kind === "mint");
    assert.equal(mint.ts, 1_796_000_000 + 2601);
    // getLogs ranges never exceed the chunk and never pass head - 20
    for (const c of chain.st.calls.filter((c) => c.method === "eth_getLogs")) {
      const f = c.params[0];
      assert.ok(Number(f.toBlock) - Number(f.fromBlock) < 2000);
      assert.ok(Number(f.toBlock) <= 9980);
    }
    // the head moves: the late mint becomes final
    chain.st.head = 10_020;
    await drain(ix);
    assert.equal(await pebblesOf(store, W(2)), 50 + 30);
  });

  test(`[${S.name}] indexer: a paid GTD mint (claimMint / ClaimMinted) earns mint Pebbles like a public mint`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = pebblesCfg();
    const logs = [
      ...chainLogs(),
      // NftMinted then ClaimMinted, same tx: not a reserve mint
      encodeLog(VAULT_ABI, "NftMinted", { accountId: 2n, collection: COL, firstTokenId: 10n, quantity: 2n }, { address: VAULT, block: 2603, logIndex: 0, txHash: TX(9) }),
      encodeLog(GTD_ABI, "ClaimMinted", { wallet: W(2), firstId: 10n, quantity: 2n, accountId: 2n }, { address: COL, block: 2603, logIndex: 1, txHash: TX(9) }),
    ];
    const chain = fakeChain({ head: 10_000, logs });
    const ix = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    await drain(ix);
    assert.equal(await pebblesOf(store, W(2)), 50 + 20 + 20, "public 2 + paid GTD 2");
    assert.equal(await pebblesOf(store, W(1)), 50 + 200 + 4 + 4, "the creator earns on the GTD mint too");
  });

  test(`[${S.name}] indexer: two instances on one range (deploy overlap) count once; restart resumes`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = pebblesCfg();
    const chain = fakeChain({ head: 10_000, logs: chainLogs() });
    const a = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    const b = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    for (let i = 0; i < 8; i++) await Promise.all([a.step(), b.step()]);
    assert.equal(await pebblesOf(store, W(1)), 254);
    assert.equal(await pebblesOf(store, W(2)), 70);
    await a.stop();
    await b.stop();
    const c = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    chain.st.calls.length = 0;
    await drain(c);
    assert.ok((await store.getCursor(CHAIN)) >= 9980 || c.status().cursor >= 9980);
    assert.equal(await pebblesOf(store, W(2)), 70);
  });

  test(`[${S.name}] indexer: halves the range when the RPC refuses it; survives RPC errors; checks the chain id`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = pebblesCfg();
    const chain = fakeChain({ head: 10_000, logs: chainLogs() });
    chain.st.rangeLimit = 400;
    const ix = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: chain.fetchImpl });
    await ix.step(); // resolves and halves
    chain.st.failNext = 1;
    await assert.rejects(ix.step());
    await drain(ix, 400);
    assert.equal(await pebblesOf(store, W(1)), 254);
    const wrong = fakeChain({ head: 10_000, chainId: 4663 });
    const bad = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl: wrong.fetchImpl });
    await assert.rejects(bad.step(), /serves chain 4663/);
  });

  test(`[${S.name}] indexer: reads addresses from the deployment file`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = pebblesCfg({ PEBBLES_CHAINS: JSON.stringify([{ chainId: CHAIN, name: "testnet", rpc: "http://fake-rpc.local/", deployment: "https://site.local/deployments/46630.json" }]) });
    const chain = fakeChain({ head: 10_000, logs: chainLogs() });
    const fetchImpl = async (url, init) => {
      if (String(url).endsWith("/46630.json")) return new Response(JSON.stringify({ chainId: CHAIN, vault: VAULT, factory: FACTORY, deployBlock: 140 }));
      return chain.fetchImpl(url, init);
    };
    const ix = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl });
    await drain(ix);
    assert.equal(ix.status().vault, VAULT);
    assert.equal(await pebblesOf(store, W(1)), 254);
  });

  test(`[${S.name}] indexer: a redeploy (new vault in the deployment file) is scanned from its own deployBlock`, async (t) => {
    const store = await S.make();
    t.after(() => store.close());
    const cfg = { ...pebblesCfg({ PEBBLES_CHAINS: JSON.stringify([{ chainId: CHAIN, name: "testnet", rpc: "http://fake-rpc.local/", deployment: "https://site.local/deployments/46630.json" }]) }), deploymentRecheckMs: 0 };
    const VAULT2 = W(0xab);
    const FACTORY2 = W(0xfb);
    const logs = chainLogs();
    const chain = fakeChain({ head: 10_000, logs });
    let dep = { chainId: CHAIN, vault: VAULT, factory: FACTORY, deployBlock: 140 };
    const fetchImpl = async (url, init) => {
      if (String(url).endsWith("/46630.json")) return new Response(JSON.stringify(dep));
      return chain.fetchImpl(url, init);
    };
    const ix = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl });
    await drain(ix);
    assert.equal(ix.status().cursor, 9980);
    // Redeployed at block 5000, below the old cursor; its first account opens at 5001.
    logs.push(encodeLog(VAULT_ABI, "AccountOpened", { accountId: 1n, cosigner: W(3), mainKeyId: K16, recoveryKeyId: K16 }, { address: VAULT2, block: 5001, logIndex: 0, txHash: TX(0x51) }));
    dep = { chainId: CHAIN, vault: VAULT2, factory: FACTORY2, deployBlock: 5000 };
    await drain(ix);
    assert.equal(ix.status().vault, VAULT2);
    assert.equal(await pebblesOf(store, W(3)), 50);
    assert.equal(await pebblesOf(store, W(1)), 254, "old awards stay, nothing counted twice");
    // a restart resumes the new deployment's cursor
    const again = createIndexer({ store, chain: cfg.chains[0], cfg, fetchImpl });
    await drain(again);
    assert.equal(await pebblesOf(store, W(3)), 50);
  });
}
