/**
 * Team reserve (QwaddleCollection.setReserve / reserveMint). Genesis keeps 333 of its 3333
 * tokens for the team, minted free by the house account's cosigner, always into the house
 * account PQ #1 (handing them out is an LMS-signed transfer). Only house collections can have
 * a reserve. Reserve tokens go through the same commit-reveal draw as public mints, and the
 * public mint always leaves room for the unminted part of the reserve.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, maxUint256, parseEther, parseEventLogs, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { DL, LAUNCH_BURN_COST, PROTOCOL_PAYOUT, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

const PRICE = parseEther("0.001");
const PAYOUT = "0x000000000000000000000000000000000000beef" as const;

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

/**
 * Genesis-like collection created by the house (account 1, cosigner = wallets[0]) in trait
 * mode, with `reserve` set before the seal. Revenue goes to PAYOUT.
 */
async function setup(o: { maxSupply?: bigint; reserve?: bigint; maxPerWallet?: bigint; launchBurnCost?: bigint } = {}) {
  const env = await deploy({ launchBurnCost: o.launchBurnCost });
  const house = env.wallets[0]!;
  await env.factory.write.createCollection([
    {
      name: "Qwaddle Genesis",
      symbol: "QWG",
      description: "",
      baseURI: "",
      maxSupply: o.maxSupply ?? 3333n,
      price: PRICE,
      maxPerWallet: o.maxPerWallet ?? 3n,
      startTime: 0n,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: 1n,
    },
  ]);
  const [addr] = await env.factory.read.collections([0n, 1n]);
  const col = await env.viem.getContractAt("QwaddleCollection", addr!);
  await env.vault.write.setCollectionPayout([col.address, PAYOUT]);
  await col.write.setPalette(["0x0a0e241c2b5eff9a3c"]);
  await col.write.addCategory(["Background"]);
  await col.write.addTraits([0n, ["Plain", "Blue", "Gold"], [10, 10, 10], [layer(1), layer(2), layer(3)]]);
  if (o.reserve !== undefined) await col.write.setReserve([o.reserve]);
  await col.write.seal();
  const alice = await open(env, 1, "res-alice");
  const bob = await open(env, 2, "res-bob");
  return { env, col, house, alice, bob };
}

async function rejectsWith(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: Error) => {
    assert.match(String(e.message), new RegExp(name));
    return true;
  });
}

const bal = (env: Env, a: Hex) => env.publicClient.getBalance({ address: a });

describe("Genesis team reserve", () => {
  it("reserve is set before the seal only, by the creator's cosigner, never above the supply", async () => {
    const env = await deploy();
    const [house, stranger] = env.wallets;
    await env.factory.write.createCollection([
      {
        name: "G", symbol: "G", description: "", baseURI: "", maxSupply: 100n, price: 0n, maxPerWallet: 3n,
        startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
      },
    ]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    assert.equal(await col.read.reserve(), 0n);
    await rejectsWith(col.write.setReserve([10n], { account: stranger!.account }), "NotCreator");
    await rejectsWith(col.write.setReserve([101n]), "SoldOut");
    await env.viem.assertions.emitWithArgs(col.write.setReserve([40n]), col, "ReserveSet", [40n]);
    await col.write.setReserve([33n]); // can be changed until the seal
    assert.equal(await col.read.reserve(), 33n);
    await col.write.setPalette(["0x0a0e24"]);
    await col.write.addCategory(["A"]);
    await col.write.addTraits([0n, ["x"], [1], [layer(0)]]);
    await col.write.seal({ account: house!.account });
    await rejectsWith(col.write.setReserve([34n]), "Sealed");
    await rejectsWith(col.write.setReserve([0n]), "Sealed");
    assert.equal(await col.read.reserve(), 33n);

    // URI-mode collections are sealed from the start: they have no reserve.
    await env.factory.write.createCollection([
      {
        name: "U", symbol: "U", description: "", baseURI: "ipfs://x/", maxSupply: 10n, price: 0n, maxPerWallet: 3n,
        startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
      },
    ]);
    const [uAddr] = await env.factory.read.collections([1n, 1n]);
    const u = await env.viem.getContractAt("QwaddleCollection", uAddr!);
    await rejectsWith(u.write.setReserve([1n]), "Sealed");
  });

  it("only the creator account's current cosigner can reserveMint; it is free and always credits PQ #1", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    await rejectsWith(col.write.reserveMint([1n], { account: alice.w.account }), "NotCreator");
    await rejectsWith(col.write.reserveMint([1n], { account: env.wallets[5]!.account }), "NotCreator");
    // Not payable: any value is refused.
    await assert.rejects(col.write.reserveMint([1n], { value: PRICE } as never));
    await rejectsWith(col.write.reserveMint([0n]), "BadQuantity");
    await rejectsWith(col.write.reserveMint([21n]), "BadQuantity");

    const h = await col.write.reserveMint([5n]);
    const r = await env.publicClient.waitForTransactionReceipt({ hash: h });
    const ev = parseEventLogs({ abi: col.abi, eventName: "ReserveMinted", logs: r.logs });
    assert.equal(ev.length, 1);
    assert.deepEqual([ev[0]!.args.firstId, ev[0]!.args.quantity], [1n, 5n]);
    await col.write.reserveMint([2n]);
    assert.equal(await col.read.reserveMinted(), 7n);
    assert.equal(await col.read.totalMinted(), 7n);
    // Not counted in the per-wallet limit.
    assert.equal(await col.read.mintedBy([env.wallets[0]!.account.address]), 0n);
    for (let id = 1n; id <= 7n; id++) assert.equal(await env.vault.read.ownerAccount([col.address, id]), 1n);
    for (let id = 1n; id <= 7n; id++) assert.equal((await col.read.ownerOf([id])).toLowerCase(), env.vault.address.toLowerCase());
    // The house wallet may still mint publicly within its own limit, paying.
    await col.write.mint([3n, 1n], { value: PRICE * 3n });
    assert.equal(await col.read.mintedBy([env.wallets[0]!.account.address]), 3n);
  });

  it("the cosigner key alone cannot send the reserve to another account: that takes an LMS-signed transfer from PQ #1", async () => {
    // Regression for the reserveMint(quantity, toAccountId) finding: the classical cosigner
    // wallet of PQ #1 could mint the whole free reserve into any account it controls.
    const { env, col, house, alice } = await setup({ reserve: 333n });
    const attacker = await open(env, 3, "res-attacker");
    // reserveMint has no target parameter any more.
    const fn = col.abi.find((x) => x.type === "function" && x.name === "reserveMint") as { inputs: readonly unknown[] };
    assert.equal(fn.inputs.length, 1);
    for (let i = 0; i < 16; i++) await col.write.reserveMint([20n], { account: house.account });
    await col.write.reserveMint([13n], { account: house.account });
    assert.equal(await col.read.reserveMinted(), 333n);
    for (const id of [1n, 167n, 333n]) assert.equal(await env.vault.read.ownerAccount([col.address, id]), 1n);
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]) === attacker.id, false);

    // Moving a reserve token out of PQ #1 needs account 1's LMS key: the cosigner wallet
    // signing with any other LMS key is refused.
    const fake = { id: 1n, w: house, main: attacker.main, rec: attacker.rec };
    await rejectsWith(exec(env, fake, OpType.TransferNft, enc.transfer(col.address, 1n, attacker.id)), "BadSignature");
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), 1n);
    // With the house LMS key, the team hands a reserve token out as an ordinary transfer.
    const houseAcct = { id: 1n, w: house, main: env.treasury, rec: env.treasury };
    assert.equal(await exec(env, houseAcct, OpType.TransferNft, enc.transfer(col.address, 1n, alice.id)), null);
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), alice.id);
  });

  it("only house account (PQ #1) collections can have a reserve", async () => {
    const env = await deploy();
    // A second account whose cosigner is the admin wallet, so the admin may create for it
    // without launch credits: still not the house account.
    const other = await open(env, 0, "res-other");
    assert.notEqual(other.id, 1n);
    await env.factory.write.createCollection([
      {
        name: "O", symbol: "O", description: "", baseURI: "", maxSupply: 100n, price: 0n, maxPerWallet: 3n,
        startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: other.id,
      },
    ]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    assert.equal(await col.read.creatorAccountId(), other.id);
    await rejectsWith(col.write.setReserve([10n]), "NotCreator");
    await rejectsWith(col.write.setReserve([0n]), "NotCreator");
    assert.equal(await col.read.reserve(), 0n);
    await col.write.setPalette(["0x0a0e24"]);
    await col.write.addCategory(["A"]);
    await col.write.addTraits([0n, ["x"], [1], [layer(0)]]);
    await col.write.seal();
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut"); // reserve is 0
  });

  it("a reserve near type(uint256).max refuses the public mint with SoldOut, not an arithmetic panic", async () => {
    const { col, alice } = await setup({ maxSupply: maxUint256, reserve: maxUint256, maxPerWallet: 3n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await col.write.reserveMint([1n]);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
  });

  it("the right follows an LMS-signed cosigner change of the house account", async () => {
    const { env, col } = await setup({ reserve: 333n });
    const [oldW, , , newW] = env.wallets;
    const house = { id: 1n, w: oldW!, main: env.treasury, rec: env.treasury };
    assert.equal(await exec(env, house, OpType.SetCosigner, enc.address(newW!.account.address)), null);
    await env.vault.write.acceptCosigner([1n], { account: newW!.account });
    await rejectsWith(col.write.reserveMint([1n], { account: oldW!.account }), "NotCreator");
    await col.write.reserveMint([1n], { account: newW!.account });
    assert.equal(await col.read.reserveMinted(), 1n);
  });

  it("cannot mint more than the reserve, in one call or across calls", async () => {
    const { col } = await setup({ maxSupply: 50n, reserve: 33n });
    await col.write.reserveMint([20n]);
    await rejectsWith(col.write.reserveMint([14n]), "SoldOut");
    await col.write.reserveMint([13n]);
    assert.equal(await col.read.reserveMinted(), 33n);
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");

    const { col: none } = await setup({ maxSupply: 50n });
    await rejectsWith(none.write.reserveMint([1n]), "SoldOut"); // no reserve set
  });

  it("Genesis 3333 / 333: the public sells out at 3000 while the reserve is unminted, then the reserve fills the rest", async () => {
    const { env, col, alice } = await setup({ reserve: 333n, maxPerWallet: 3333n });
    const as = { account: alice.w.account };
    for (let i = 0; i < 150; i++) await col.write.mint([20n, alice.id], { ...as, value: PRICE * 20n });
    assert.equal(await col.read.totalMinted(), 3000n);
    await rejectsWith(col.write.mint([1n, alice.id], { ...as, value: PRICE }), "SoldOut");
    // Partly minting the reserve does not free any of it for the public.
    await col.write.reserveMint([20n]);
    await rejectsWith(col.write.mint([1n, alice.id], { ...as, value: PRICE }), "SoldOut");
    for (let left = 313n; left > 0n; ) {
      const q = left > 20n ? 20n : left;
      await col.write.reserveMint([q]);
      left -= q;
    }
    assert.equal(await col.read.totalMinted(), 3333n);
    assert.equal(await col.read.reserveMinted(), 333n);
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");
    await rejectsWith(col.write.mint([1n, alice.id], { ...as, value: PRICE }), "SoldOut");
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([3333n]), true);
  });

  it("mixed mints: public mints shrink as the cap nears, reserve mints any time, ids stay consecutive", async () => {
    const { env, col, alice, bob } = await setup({ maxSupply: 20n, reserve: 5n, maxPerWallet: 20n });
    await col.write.reserveMint([2n]); // ids 1-2
    await col.write.mint([10n, alice.id], { account: alice.w.account, value: PRICE * 10n }); // 3-12
    // 12 minted, 3 reserve left: the public may take 5 more, not 6.
    await rejectsWith(col.write.mint([6n, bob.id], { account: bob.w.account, value: PRICE * 6n }), "SoldOut");
    await col.write.mint([5n, bob.id], { account: bob.w.account, value: PRICE * 5n }); // 13-17
    await rejectsWith(col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE }), "SoldOut");
    await col.write.reserveMint([3n]); // 18-20
    assert.equal(await col.read.totalMinted(), 20n);
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), 1n);
    assert.equal(await env.vault.read.ownerAccount([col.address, 12n]), alice.id);
    assert.equal(await env.vault.read.ownerAccount([col.address, 17n]), bob.id);
    assert.equal(await env.vault.read.ownerAccount([col.address, 20n]), 1n);
  });

  it("reserve tokens get their traits from a future L2 block hash, like public mints", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const r = await env.publicClient.waitForTransactionReceipt({ hash: await col.write.reserveMint([3n]) });
    const [firstId, target, seed] = await col.read.commitOf([0n]);
    assert.equal(firstId, 1n);
    assert.equal(target, r.blockNumber + (await env.arbSys!.read.OFFSET()) + 1n, "targets the next L2 block");
    assert.equal(seed, `0x${"0".repeat(64)}`);
    // Nothing can be read before the target block's hash exists: the team cannot preview.
    await rejectsWith(col.read.seedOf([1n]), "NotRevealed");
    await rejectsWith(col.read.traitsOf([1n]), "NotRevealed");
    await rejectsWith(col.read.tokenURI([1n]), "NotRevealed");
    assert.equal(await col.read.isRevealed([1n]), false);

    // A public mint in a later block stores the reserve batch from the target hash.
    await env.networkHelpers.mine(1);
    await col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE });
    assert.equal(await col.read.revealedBatches(), 1n);
    const h = await env.arbSys!.read.arbBlockHash([target]);
    const want = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [h, col.address, 0n]));
    assert.equal((await col.read.commitOf([0n]))[2], want);
    for (const id of [1n, 2n, 3n]) {
      const s = await col.read.seedOf([id]);
      assert.equal(s, keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint256" }], [want, col.address, id])));
      assert.equal((await col.read.traitsOf([id])).length, 1);
    }
    // And the public mint is its own batch, revealed the same way.
    assert.equal(await col.read.commitCount(), 2n);
  });

  it("reserve mints pay nothing to the collection payout or the protocol", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const [p0, f0, v0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT), bal(env, env.vault.address)]);
    await col.write.reserveMint([20n]);
    await col.write.reserveMint([5n]);
    assert.equal(await bal(env, PAYOUT), p0);
    assert.equal(await bal(env, PROTOCOL_PAYOUT), f0);
    assert.equal(await bal(env, env.vault.address), v0);
    // A public mint still pays as before.
    await col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE });
    const fee = (PRICE * 250n) / 10_000n;
    assert.equal(await bal(env, PROTOCOL_PAYOUT), f0 + fee);
    assert.equal(await bal(env, PAYOUT), p0 + PRICE - fee);
  });

  it("reserve tokens can be burned for launch credits; a burned id never frees supply", async () => {
    const { env, col, house, alice } = await setup({ maxSupply: 30n, reserve: 10n, maxPerWallet: 30n, launchBurnCost: LAUNCH_BURN_COST });
    const houseAcct = { id: 1n, w: house, main: env.treasury, rec: env.treasury };
    await env.vault.write.setLaunchPass([col.address]);
    await col.write.reserveMint([10n]);
    await env.networkHelpers.mine(1);
    await col.write.reveal([5n]);
    for (let id = 1n; id <= 10n; id++) assert.equal(await exec(env, houseAcct, OpType.BurnNft, enc.burn(col.address, id)), null);
    assert.equal(await env.vault.read.launchCredits([1n]), 10n);
    assert.equal(await col.read.totalMinted(), 10n);
    assert.equal(await col.read.reserveMinted(), 10n);
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");
    // The public still has exactly maxSupply - reserve = 20.
    await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await rejectsWith(col.read.ownerOf([1n]), "ERC721NonexistentToken");
  });

  it("reserve minting ignores the sale window and needs the seal", async () => {
    const env = await deploy();
    const now = BigInt((await env.publicClient.getBlock()).timestamp);
    await env.factory.write.createCollection([
      {
        name: "W", symbol: "W", description: "", baseURI: "", maxSupply: 10n, price: PRICE, maxPerWallet: 3n,
        startTime: now + 86_400n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
      },
    ]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    await col.write.setReserve([3n]);
    await rejectsWith(col.write.reserveMint([1n]), "NotSealed");
    await col.write.setPalette(["0x0a0e24"]);
    await col.write.addCategory(["A"]);
    await col.write.addTraits([0n, ["x"], [1], [layer(0)]]);
    await col.write.seal();
    await rejectsWith(col.write.mint([1n, 1n], { value: PRICE }), "MintClosed");
    await col.write.reserveMint([3n]);
    assert.equal(await col.read.totalMinted(), 3n);
  });
});
