/**
 * Trait randomness on Robinhood Chain (Arbitrum Orbit). The mock ArbSys from the testkit is
 * installed at 0x...64, so these tests run the Orbit path: target blocks and hashes come from
 * ArbSys (L2 blocks), never from Solidity's block.number / blockhash().
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, parseEther, parseEventLogs, type Hex } from "viem";

import { DL, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";
import { KeyPurpose } from "@qwaddle/pq-signer";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;
type Col = Awaited<ReturnType<typeof traitCollection>>;

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main, rec };
}

async function exec(env: Env, a: Acct, op: OpType, data: Hex) {
  const acct = await env.vault.read.getAccount([a.id]);
  const sig = signOp(a.main, env.vault.address, a.id, BigInt(acct.keyEpoch), Number(acct.nextLeaf), op, data, DL);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: a.w.account });
  return opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
}

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

async function traitCollection(env: Env, creator: Acct, o: { price?: bigint; maxPerWallet?: bigint } = {}) {
  await env.factory.write.createCollection(
    [
      {
        name: "Rand",
        symbol: "RND",
        description: "",
        baseURI: "",
        maxSupply: 10_000n,
        price: o.price ?? 0n,
        maxPerWallet: o.maxPerWallet ?? 10_000n,
        startTime: 0n,
        endTime: 0n,
        royaltyBps: 0,
        creatorAccountId: creator.id,
      },
    ],
    { account: creator.w.account },
  );
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  const col = await env.viem.getContractAt("QwaddleCollection", addr!);
  const as = { account: creator.w.account };
  await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
  await col.write.addCategory(["Background"], as);
  await col.write.addTraits([0n, ["Plain", "Blue", "Gold"], [10, 10, 10], [layer(1), layer(2), layer(3)]], as);
  await col.write.seal(as);
  return col;
}

async function rejectsWith(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: Error) => {
    assert.match(String(e.message), new RegExp(name));
    return true;
  });
}

/** The batch seed the contract must store when it draws from L2 block `src`. */
async function expectedSeed(env: Env, col: Col, batch: bigint, src: bigint): Promise<Hex> {
  const h = await env.arbSys!.read.arbBlockHash([src]);
  return keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [h, col.address, batch]));
}

const ZERO = `0x${"0".repeat(64)}` as Hex;

async function receipt(env: Env, hash: Hex) {
  return env.publicClient.waitForTransactionReceipt({ hash });
}

function revealed(col: Col, logs: readonly unknown[]) {
  return parseEventLogs({ abi: col.abi, eventName: "Revealed", logs: logs as never }) as unknown as {
    args: { batch: bigint; firstId: bigint; sourceBlock: bigint };
  }[];
}

async function setup(label: string, o: Parameters<typeof deploy>[0] = {}) {
  const env = await deploy(o);
  const creator = await open(env, 1, `${label}-creator`);
  const col = await traitCollection(env, creator);
  return { env, creator, col };
}

describe("Trait randomness (Orbit path)", () => {
  it("targets the next L2 block from ArbSys, not Solidity's block.number", async () => {
    const { env, creator, col } = await setup("rnd-target");
    assert.equal(await col.read.localBlocks(), false);
    const r = await receipt(env, await col.write.mint([1n, creator.id], { account: creator.w.account }));
    const [firstId, target, seed] = await col.read.commitOf([0n]);
    assert.equal(firstId, 1n);
    assert.equal(target, r.blockNumber + (await env.arbSys!.read.OFFSET()) + 1n);
    assert.equal(seed, "0x" + "0".repeat(64));
  });

  it("nothing can read or store the seed before the target block exists", async () => {
    const { env, creator, col } = await setup("rnd-early");
    await env.networkHelpers.mine(5);
    await col.write.mint([1n, creator.id], { account: creator.w.account });
    // This reveal lands in the target block itself, whose hash does not exist yet.
    const r = await receipt(env, await col.write.reveal([10n]));
    assert.equal(revealed(col, r.logs).length, 0);
    assert.equal(await col.read.revealedBatches(), 0n);
    await rejectsWith(col.read.seedOf([1n]), "NotRevealed");
    await rejectsWith(col.read.tokenURI([1n]), "NotRevealed");
  });

  it("no one can change a seed after the mint by adding blocks or transactions", async () => {
    const { env, creator, col } = await setup("rnd-grind");
    const other = await open(env, 2, "rnd-grind-other");
    await col.write.mint([3n, creator.id], { account: creator.w.account });
    await env.networkHelpers.mine(2); // the target block exists; its hash is final
    const [, target] = await col.read.commitOf([0n]);
    const fixed = await expectedSeed(env, col, 0n, target);
    const snap = await env.networkHelpers.takeSnapshot();

    // Path A: stored right away.
    await col.write.reveal([1n]);
    const a = await Promise.all([1n, 2n, 3n].map((id) => col.read.seedOf([id])));
    assert.equal((await col.read.commitOf([0n]))[2], fixed);

    // Path B: others add many transactions and blocks first (as cheap L2 txs could on
    // Orbit), mint more, deposit ETH, then store. The seed is the same.
    await snap.restore();
    for (let i = 0; i < 12; i++) {
      await env.vault.write.depositETH([other.id], { value: 1n, account: other.w.account });
    }
    await env.networkHelpers.mine(150);
    await col.write.mint([1n, other.id], { account: other.w.account }); // stores batch 0
    await env.networkHelpers.mine(50);
    await col.write.reveal([5n]);
    const b = await Promise.all([1n, 2n, 3n].map((id) => col.read.seedOf([id])));
    assert.deepEqual(b, a);
    assert.equal((await col.read.commitOf([0n]))[2], fixed);
  });

  it("a stored seed never changes and reveal() is idempotent", async () => {
    const { env, creator, col } = await setup("rnd-idem");
    await col.write.mint([2n, creator.id], { account: creator.w.account });
    await env.networkHelpers.mine(1);
    const r1 = await receipt(env, await col.write.reveal([5n]));
    assert.equal(revealed(col, r1.logs).length, 1);
    const seed = await col.read.seedOf([2n]);
    const traits = await col.read.traitsOf([2n]);
    for (let i = 0; i < 3; i++) {
      const r = await receipt(env, await col.write.reveal([5n]));
      assert.equal(revealed(col, r.logs).length, 0, "a second reveal stores nothing");
    }
    await env.networkHelpers.mine(1000); // far past the 256-block window
    await col.write.reveal([5n]);
    assert.equal(await col.read.seedOf([2n]), seed);
    assert.deepEqual(await col.read.traitsOf([2n]), traits);
    assert.equal(await col.read.revealedBatches(), 1n);
  });

  it("a batch never stored in its window gets the fallback traits, never a second draw", async () => {
    const { env, creator, col } = await setup("rnd-lapse");
    await col.write.mint([1n, creator.id], { account: creator.w.account });
    const [, target] = await col.read.commitOf([0n]);
    const l2 = async () => env.arbSys!.read.arbBlockNumber();

    // Last block of the window: the target is still served and the batch is still pending.
    await env.networkHelpers.mine(Number(target + 256n - (await l2())));
    assert.equal(await l2(), target + 256n);
    await env.arbSys!.read.arbBlockHash([target]);
    await rejectsWith(col.read.seedOf([1n]), "NotRevealed"); // never shown
    assert.equal((await col.read.commitOf([0n]))[3], false);

    // One block later the window is over: the token has the fallback, with or without a store.
    await env.networkHelpers.mine(1);
    assert.equal((await col.read.commitOf([0n]))[3], true);
    assert.equal(await col.read.seedOf([1n]), ZERO);
    assert.deepEqual(await col.read.traitsOf([1n]), [0n]);
    const before = await col.read.tokenURI([1n]);
    await env.networkHelpers.mine(300);
    const r = await receipt(env, await col.write.reveal([1n]));
    const ev = revealed(col, r.logs);
    assert.equal(ev.length, 1);
    assert.equal(ev[0]!.args.sourceBlock, 0n);
    assert.equal((await col.read.commitOf([0n]))[2], ZERO);
    assert.equal(await col.read.revealedBatches(), 1n);
    await env.networkHelpers.mine(700);
    await col.write.reveal([1n]);
    assert.equal(await col.read.tokenURI([1n]), before, "the fallback never changes");
  });

  it("the fallback is the most common trait of each category, first on a tie", async () => {
    const { env, creator } = await setup("rnd-fb");
    await env.factory.write.createCollection(
      [
        {
          name: "Fb", symbol: "FB", description: "", baseURI: "", maxSupply: 10n, price: 0n,
          maxPerWallet: 10n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: creator.id,
        },
      ],
      { account: creator.w.account },
    );
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    const as = { account: creator.w.account };
    await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
    await col.write.addCategory(["A"], as);
    await col.write.addCategory(["B"], as);
    await col.write.addTraits([0n, ["x", "y", "z"], [5, 40, 3], [layer(1), layer(2), layer(3)]], as);
    await col.write.addTraits([1n, ["p", "q", "r"], [7, 9, 9], [layer(1), layer(2), layer(3)]], as);
    await col.write.seal(as);
    await col.write.mint([1n, creator.id], as);
    await env.networkHelpers.mine(300);
    assert.deepEqual(await col.read.traitsOf([1n]), [1n, 1n]);
  });

  it("the stored seed does not depend on who reveals or when inside the window", async () => {
    const { env, creator, col } = await setup("rnd-when");
    await col.write.mint([1n, creator.id], { account: creator.w.account });
    const [, target] = await col.read.commitOf([0n]);
    await env.networkHelpers.mine(2);
    const snap = await env.networkHelpers.takeSnapshot();
    await col.write.reveal([1n], { account: env.wallets[7]!.account });
    const early = (await col.read.commitOf([0n]))[2];
    await snap.restore();
    await env.networkHelpers.mine(250); // late in the window, another caller
    await col.write.reveal([1n], { account: env.wallets[8]!.account });
    assert.equal((await col.read.commitOf([0n]))[2], early);
    assert.equal(early, await expectedSeed(env, col, 0n, target));
  });

  it("mints, vault transfers, listings, sales and withdrawals store pending seeds", async () => {
    const { env, creator, col } = await setup("rnd-touch");
    const buyer = await open(env, 2, "rnd-touch-buyer");
    const as = { account: creator.w.account };
    // Each step mints a batch, lets its target block pass, then checks that the action
    // alone stores it (the action's own mint, if any, adds a new pending batch).
    const step = async (label: string, act: () => Promise<unknown>) => {
      await col.write.mint([1n, creator.id], as);
      const batch = (await col.read.commitCount()) - 1n;
      await env.networkHelpers.mine(1);
      assert.equal(await col.read.revealedBatches(), batch, `${label}: pending before`);
      await act();
      assert.equal(await col.read.revealedBatches(), batch + 1n, `${label}: stored`);
    };
    await step("mint", () => col.write.mint([1n, buyer.id], { account: buyer.w.account }));
    // ids: 1 creator, 2 buyer. The buyer's batch is pending; a vault transfer stores it.
    await env.networkHelpers.mine(1);
    assert.equal(await exec(env, creator, OpType.TransferNft, enc.transfer(col.address, 1n, buyer.id)), null);
    assert.equal(await col.read.revealedBatches(), await col.read.commitCount(), "vault transfer: stored");
    await step("list", async () => assert.equal(await exec(env, creator, OpType.List, enc.list(col.address, 3n, 5n)), null));
    const listingId = await env.vault.read.listingCount();
    await step("buy", () => env.vault.write.buy([listingId, buyer.id], { value: 5n, account: buyer.w.account }));
    await step("unvault", async () =>
      assert.equal(await exec(env, creator, OpType.UnvaultNft, enc.nft(col.address, 4n, creator.w.account.address)), null),
    );
    await step("wallet transfer", () =>
      col.write.transferFrom([creator.w.account.address, env.wallets[9]!.account.address, 4n], as),
    );
    for (let id = 1n; id <= (await col.read.totalMinted()); id++) await col.read.seedOf([id]);
  });

  it("limits and payments still work; reports gas per mint", async () => {
    const env = await deploy();
    const creator = await open(env, 1, "rnd-gas-creator");
    const price = parseEther("0.001");
    const col = await traitCollection(env, creator, { price, maxPerWallet: 25n });
    const u = { account: env.wallets[3]!.account };
    const gas = async (hash: Hex) => (await receipt(env, hash)).gasUsed;

    const first = await gas(await col.write.mint([1n, creator.id], { ...u, value: price }));
    // Next block: the previous target is this very block, so nothing can be stored yet.
    const noPending = await gas(await col.write.mint([1n, creator.id], { ...u, value: price }));
    await env.networkHelpers.mine(1);
    const firstStore = await gas(await col.write.mint([1n, creator.id], { ...u, value: price })); // stores two batches
    await env.networkHelpers.mine(1);
    const storesOne = await gas(await col.write.mint([1n, creator.id], { ...u, value: price }));
    // Four mints from four senders in one block share one batch.
    const tc = await env.viem.getTestClient();
    await tc.setAutomine(false);
    for (const i of [4, 5, 6, 7]) await col.write.mint([1n, creator.id], { account: env.wallets[i]!.account, value: price });
    await tc.mine({ blocks: 1 });
    await tc.setAutomine(true);
    await env.networkHelpers.mine(1);
    assert.equal((await col.read.commitCount()) - (await col.read.revealedBatches()), 2n); // that batch plus the previous one
    const storesTwo = await gas(await col.write.mint([1n, creator.id], { ...u, value: price }));
    await env.networkHelpers.mine(1);
    const twenty = await gas(await col.write.mint([20n, creator.id], { ...u, value: price * 20n }));
    await env.networkHelpers.mine(1);
    const rev = await gas(await col.write.reveal([1n]));
    console.log(
      `      mint gas (1 token): first mint ${first}; nothing to store ${noPending}; first store ${firstStore}; ` +
        `storing 1 batch ${storesOne}; storing 2 ${storesTwo}; 20 tokens ${twenty}; reveal() of 1 batch ${rev}`,
    );
    assert.ok(storesOne - noPending < 40_000n, "storing one batch adds under 40k gas");
    assert.ok(storesTwo - noPending < 2n * 40_000n, "storing two adds under 80k gas");

    assert.equal(await col.read.mintedBy([env.wallets[3]!.account.address]), 25n);
    await rejectsWith(col.write.mint([1n, creator.id], { ...u, value: price }), "WalletLimit");
    const v = { account: env.wallets[8]!.account };
    await rejectsWith(col.write.mint([1n, creator.id], { ...v, value: price - 1n }), "WrongPayment");
    await col.write.mint([1n, creator.id], { ...v, value: price });
    assert.equal(await env.vault.read.ownerAccount([col.address, 30n]), creator.id);
  });
});

/**
 * Regressions for two attacks on the earlier design, where a batch that missed its window
 * was drawn again from a later 256-block checkpoint and each interaction stored only a few
 * batches in order.
 */
describe("Trait randomness: no re-roll by holding back", () => {
  it("a queue of cheap mints cannot shield a batch from the next honest interaction", async () => {
    const { env, creator, col } = await setup("rnd-backlog");
    const attacker = await open(env, 3, "rnd-backlog-attacker");
    const honest = await open(env, 4, "rnd-backlog-honest");
    const tc = await env.viem.getTestClient();

    // (a) 40 one-token mints and a 20-token "prize" mint in one L2 block form one batch.
    await tc.setAutomine(false);
    for (let i = 0; i < 40; i++) await col.write.mint([1n, attacker.id], { account: attacker.w.account, gas: 400_000n });
    await col.write.mint([20n, attacker.id], { account: attacker.w.account, gas: 3_000_000n });
    await env.networkHelpers.mine(1);
    await tc.setAutomine(true);
    assert.equal(await col.read.commitCount(), 1n);

    // (b) One mint per L2 block: every mint settles all earlier batches, so no queue builds up.
    for (let i = 0; i < 40; i++) await col.write.mint([1n, attacker.id], { account: attacker.w.account });
    assert.equal(await col.read.commitCount(), 41n);
    assert.ok((await col.read.commitCount()) - (await col.read.revealedBatches()) <= 2n);
    // A mint sent with too little gas reverts as a whole; it cannot leave the batch unstored.
    await env.networkHelpers.mine(1);
    const pending = await col.read.revealedBatches();
    await assert.rejects(col.write.mint([1n, attacker.id], { account: attacker.w.account, gas: 120_000n }));
    assert.equal(await col.read.revealedBatches(), pending);

    await col.write.mint([20n, attacker.id], { account: attacker.w.account });
    const prize = (await col.read.commitCount()) - 1n;
    const [, target] = await col.read.commitOf([prize]);
    await env.networkHelpers.mine(2);
    const candidate = await expectedSeed(env, col, prize, target);
    // The attacker does not like it and does nothing. One honest mint later it is stored.
    await col.write.mint([1n, honest.id], { account: honest.w.account });
    assert.equal((await col.read.commitOf([prize]))[2], candidate);
    assert.equal(await col.read.revealedBatches(), prize + 1n);
  });

  it("after a missed window the minter gets the fallback, not a fresh draw", async () => {
    const { env, creator, col } = await setup("rnd-backlog2");
    const attacker = await open(env, 3, "rnd-backlog2-attacker");
    await col.write.mint([20n, attacker.id], { account: attacker.w.account });
    await env.networkHelpers.mine(300); // nobody touches the collection
    const r = await receipt(env, await col.write.reveal([100n], { account: attacker.w.account }));
    const ev = revealed(col, r.logs);
    assert.equal(ev.length, 1);
    assert.equal(ev[0]!.args.sourceBlock, 0n);
    for (let id = 1n; id <= 20n; id++) assert.deepEqual(await col.read.traitsOf([id]), [0n]);
  });

  it("in a quiet collection, skipping windows never yields a rarer trait", async () => {
    const env = await deploy();
    const w = env.wallets[1]!;
    const creator = await open(env, 1, "rnd-grind2");
    await env.factory.write.createCollection(
      [
        {
          name: "Grind", symbol: "GRD", description: "", baseURI: "", maxSupply: 100n, price: 0n,
          maxPerWallet: 100n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: creator.id,
        },
      ],
      { account: w.account },
    );
    const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    const as = { account: w.account };
    await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
    await col.write.addCategory(["Background"], as);
    // "Grail" has weight 1 out of 100.
    await col.write.addTraits([0n, ["Plain", "Grail"], [99, 1], [layer(1), layer(2)]], as);
    await col.write.seal(as);

    const GRAIL = 1n;
    let grails = 0;
    for (let t = 1; t <= 3; t++) {
      await col.write.mint([1n, creator.id], as);
      const id = BigInt(t);
      await env.networkHelpers.mine(1);
      // The minter previews the draw (as an eth_call bundle would) and holds back.
      const snap = await env.networkHelpers.takeSnapshot();
      await col.write.reveal([1n]);
      const first = (await col.read.traitsOf([id]))[0];
      await snap.restore();
      // Skipping windows: every later preview is the fallback, never a new draw.
      for (let k = 0; k < 5; k++) {
        await env.networkHelpers.mine(256);
        const s = await env.networkHelpers.takeSnapshot();
        await col.write.reveal([1n]);
        assert.equal((await col.read.traitsOf([id]))[0], 0n, "a skipped window gives the most common trait");
        await s.restore();
      }
      await col.write.reveal([1n]);
      const got = (await col.read.traitsOf([id]))[0];
      assert.equal(got, 0n, `first draw was ${first}; holding back only ever leads to the most common trait`);
      if (got === GRAIL) grails++;
    }
    assert.equal(grails, 0, "holding back never buys the 1% trait");
  });
});

describe("Trait randomness (dev chain fallback)", () => {
  it("without ArbSys on 31337 the collection uses block.number and blockhash", async () => {
    const env = await deploy({ arbSys: false });
    const creator = await open(env, 1, "rnd-local");
    const col = await traitCollection(env, creator);
    assert.equal(await col.read.localBlocks(), true);
    const r = await receipt(env, await col.write.mint([2n, creator.id], { account: creator.w.account }));
    const [, target] = await col.read.commitOf([0n]);
    assert.equal(target, r.blockNumber + 1n);
    await env.networkHelpers.mine(1);
    await col.write.reveal([1n]);
    const block = await env.publicClient.getBlock({ blockNumber: target });
    const want = keccak256(
      encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [block.hash, col.address, 0n]),
    );
    assert.equal((await col.read.commitOf([0n]))[2], want);
    assert.equal((await col.read.traitsOf([2n])).length, 1);
  });
});
