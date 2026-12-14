/**
 * Guaranteed (GTD) mint (QwaddleCollection.setClaims / claimMint). The house cosigner
 * publishes a Merkle list together with its window [claimStart, claimEnd); each listed wallet
 * mints itself inside the window, PAYING the normal price, from the public supply (never the
 * team reserve), counted in mintedBy together with the public mint (maxPerWallet in total).
 * Until claimEnd the public and GTD mints keep leaving room for whatever team reserve is
 * unminted (the release at claimEnd is covered in PhasedMint.ts). The list is a
 * StandardMerkleTree for ["address"] (@openzeppelin/merkle-tree), the same tree
 * scripts/claim-root.ts builds.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, keccak256, parseEther, parseEventLogs, slice, toHex, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { DL, PRIMARY_FEE_BPS, PROTOCOL_PAYOUT, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

const PRICE = parseEther("0.00048");
const PAYOUT = "0x000000000000000000000000000000000000beef" as const;
const ZERO32 = `0x${"0".repeat(64)}` as Hex;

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

/** Genesis-like house collection (account 1, cosigner wallets[0]) in trait mode. */
async function setup(o: { maxSupply?: bigint; reserve?: bigint; maxPerWallet?: bigint; startTime?: bigint; endTime?: bigint } = {}) {
  const env = await deploy();
  const house = env.wallets[0]!;
  await env.factory.write.createCollection([
    {
      name: "Qwaddle Genesis",
      symbol: "QWG",
      description: "",
      baseURI: "",
      maxSupply: o.maxSupply ?? 3333n,
      price: PRICE,
      maxPerWallet: o.maxPerWallet ?? 2n,
      startTime: o.startTime ?? 0n,
      endTime: o.endTime ?? 0n,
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
  const alice = await open(env, 1, "gtd-alice");
  const bob = await open(env, 2, "gtd-bob");
  return { env, col, house, alice, bob };
}

/** GTD list, built the same way as scripts/claim-root.ts. */
function list(addrs: readonly Hex[]) {
  const tree = StandardMerkleTree.of(addrs.map((a) => [getAddress(a)]), ["address"]);
  const proofs = new Map<string, Hex[]>();
  for (const [i, [a]] of tree.entries()) proofs.set((a as string).toLowerCase(), tree.getProof(i) as Hex[]);
  return { root: tree.root as Hex, proof: (a: Hex) => proofs.get(a.toLowerCase())! };
}

/** Deterministic extra addresses (not precompiles), funded and impersonated. */
async function strangers(env: Env, n: number, tag = 0) {
  const out: Hex[] = [];
  for (let i = 0; i < n; i++) {
    const a = getAddress(slice(keccak256(toHex(`gtd-${tag}-${i}`)), 12));
    await env.networkHelpers.impersonateAccount(a);
    await env.networkHelpers.setBalance(a, parseEther("1"));
    out.push(a);
  }
  return out;
}

async function rejectsWith(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: Error) => {
    assert.match(String(e.message), new RegExp(name));
    return true;
  });
}

const bal = (env: Env, a: Hex) => env.publicClient.getBalance({ address: a });

/** Publishes `root` with a window starting in 60 s and lasting `len` s, then moves time to its start. */
type Col = Awaited<ReturnType<typeof setup>>["col"];

async function openWindow(env: Env, col: Col, root: Hex, len = 3_600n) {
  const start = BigInt(await env.networkHelpers.time.latest()) + 60n;
  await col.write.setClaims([root, start, start + len]);
  await env.networkHelpers.time.increaseTo(start);
  return { start, end: start + len };
}

describe("Genesis GTD mint (claimMint)", () => {
  it("a listed wallet mints 1, then 1 more, paid; event, counters and payouts match mint()", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, bob.w.account.address, env.wallets[3]!.account.address]);
    const start = BigInt(await env.networkHelpers.time.latest()) + 60n;
    await env.viem.assertions.emitWithArgs(col.write.setClaims([l.root, start, start + 3_600n]), col, "ClaimsSet", [
      l.root,
      start,
      start + 3_600n,
    ]);
    assert.equal(await col.read.claimRoot(), l.root);
    assert.deepEqual([await col.read.claimStart(), await col.read.claimEnd()], [start, start + 3_600n]);
    await env.networkHelpers.time.increaseTo(start);

    const [p0, f0, v0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT), bal(env, env.vault.address)]);
    const h = await col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE });
    const r = await env.publicClient.waitForTransactionReceipt({ hash: h });
    const ev = parseEventLogs({ abi: col.abi, eventName: "ClaimMinted", logs: r.logs });
    assert.equal(ev.length, 1);
    assert.equal(ev[0]!.args.wallet.toLowerCase(), a.toLowerCase());
    assert.deepEqual([ev[0]!.args.firstId, ev[0]!.args.quantity, ev[0]!.args.accountId], [1n, 1n, alice.id]);
    assert.equal(await col.read.mintedBy([a]), 1n);
    assert.equal(await col.read.totalMinted(), 1n);
    assert.equal(await col.read.reserveMinted(), 0n); // not from the reserve
    assert.equal((await col.read.ownerOf([1n])).toLowerCase(), env.vault.address.toLowerCase());
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), alice.id);
    // Paid out exactly like mint(): primary fee to the protocol, the rest to the collection payout.
    const fee = (PRICE * PRIMARY_FEE_BPS) / 10_000n;
    assert.equal((await bal(env, PROTOCOL_PAYOUT)) - f0, fee);
    assert.equal((await bal(env, PAYOUT)) - p0, PRICE - fee);
    assert.equal(await bal(env, env.vault.address), v0);

    await env.viem.assertions.emitWithArgs(
      col.write.claimMint([l.proof(a), 1n, bob.id], { account: alice.w.account, value: PRICE }),
      col,
      "ClaimMinted",
      [getAddress(a), 2n, 1n, bob.id],
    );
    assert.equal(await col.read.mintedBy([a]), 2n);
    assert.equal(await env.vault.read.ownerAccount([col.address, 2n]), bob.id);
    // A third is refused, in GTD and in public.
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
  });

  it("a listed wallet mints 2 in one transaction, then nothing more (GTD or public)", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    const { end } = await openWindow(env, col, l.root);
    const [p0, f0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT)]);
    await col.write.claimMint([l.proof(a), 2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    assert.equal(await col.read.mintedBy([a]), 2n);
    assert.equal((await bal(env, PAYOUT)) - p0 + (await bal(env, PROTOCOL_PAYOUT)) - f0, PRICE * 2n);
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
    await env.networkHelpers.time.increaseTo(end);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
  });

  it("asking for 3 at once, or 2 after 1, is refused; quantity 0 too", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await openWindow(env, col, l.root);
    await rejectsWith(col.write.claimMint([l.proof(a), 3n, alice.id], { account: alice.w.account, value: PRICE * 3n }), "WalletLimit");
    await rejectsWith(col.write.claimMint([l.proof(a), 0n, alice.id], { account: alice.w.account, value: 0n }), "BadQuantity");
    await rejectsWith(col.write.claimMint([l.proof(a), 21n, alice.id], { account: alice.w.account, value: PRICE * 21n }), "BadQuantity");
    await col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE });
    await rejectsWith(col.write.claimMint([l.proof(a), 2n, alice.id], { account: alice.w.account, value: PRICE * 2n }), "WalletLimit");
    assert.equal(await col.read.mintedBy([a]), 1n);
  });

  it("refuses a wrong payment: nothing, too little, too much", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await openWindow(env, col, l.root);
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account }), "WrongPayment");
    await rejectsWith(col.write.claimMint([l.proof(a), 2n, alice.id], { account: alice.w.account, value: PRICE }), "WrongPayment");
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE + 1n }), "WrongPayment");
    assert.equal(await col.read.mintedBy([a]), 0n);
    assert.equal(await col.read.totalMinted(), 0n);
  });

  it("refuses a wrong proof, another wallet's proof, and a wallet that is not on the list", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const b = bob.w.account.address;
    const l = list([a, b, env.wallets[3]!.account.address]);
    await openWindow(env, col, l.root);
    const v = { account: alice.w.account, value: PRICE };
    await rejectsWith(col.write.claimMint([[], 1n, alice.id], v), "BadProof");
    await rejectsWith(col.write.claimMint([[keccak256("0x01")], 1n, alice.id], v), "BadProof");
    // Bob's proof sent by alice (or by an unlisted wallet) does not verify for them.
    await rejectsWith(col.write.claimMint([l.proof(b), 1n, alice.id], v), "BadProof");
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], { account: env.wallets[5]!.account, value: PRICE }), "BadProof");
    // A proof with an extra element does not verify either.
    await rejectsWith(col.write.claimMint([[...l.proof(a), l.root], 1n, alice.id], v), "BadProof");
  });

  it("a single-wallet list: the root is the leaf and the proof is empty", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const one = list([a]);
    assert.deepEqual(one.proof(a), []);
    await openWindow(env, col, one.root);
    await col.write.claimMint([[], 2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    assert.equal(await col.read.mintedBy([a]), 2n);
  });

  it("GTD runs only inside [claimStart, claimEnd), whatever the public start time", async () => {
    const env0 = BigInt(Math.floor(Date.now() / 1000));
    // Public opens two days later: GTD does not wait for it.
    const { env, col, alice } = await setup({ reserve: 10n, startTime: env0 + 172_800n });
    const a = alice.w.account.address;
    const w3 = env.wallets[3]!;
    const l = list([a, w3.account.address]);
    const start = BigInt(await env.networkHelpers.time.latest()) + 600n;
    await col.write.setClaims([l.root, start, start + 3_600n]);
    const v = { account: alice.w.account, value: PRICE };
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], v), "ClaimClosed");
    // The team reserve is not tied to the window start.
    await col.write.reserveMint([2n]);
    await env.networkHelpers.time.increaseTo(start - 2n);
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], v), "ClaimClosed");
    await env.networkHelpers.time.setNextBlockTimestamp(start);
    await col.write.claimMint([l.proof(a), 1n, alice.id], v);
    // The public mint is still closed.
    await rejectsWith(col.write.mint([1n, alice.id], v), "MintClosed");
    // claimEnd itself is outside the window.
    await env.networkHelpers.time.setNextBlockTimestamp(start + 3_600n);
    await rejectsWith(col.write.claimMint([l.proof(w3.account.address), 1n, alice.id], { account: w3.account, value: PRICE }), "ClaimClosed");
    assert.equal(await col.read.totalMinted(), 3n);
    assert.equal(await col.read.reserveMinted(), 2n);
  });

  it("GTD needs the seal", async () => {
    const env = await deploy();
    await env.factory.write.createCollection([
      {
        name: "W", symbol: "W", description: "", baseURI: "", maxSupply: 10n, price: PRICE, maxPerWallet: 2n,
        startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
      },
    ]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    // The list can be set before the seal, once a reserve exists.
    const now = BigInt(await env.networkHelpers.time.latest());
    await rejectsWith(col.write.setClaims([keccak256("0x01"), now + 60n, now + 120n]), "SoldOut");
    await col.write.setReserve([3n]);
    const w1 = env.wallets[1]!;
    const l = list([w1.account.address, env.wallets[2]!.account.address]);
    await openWindow(env, col, l.root);
    await rejectsWith(col.write.claimMint([l.proof(w1.account.address), 1n, 1n], { account: w1.account, value: PRICE }), "NotSealed");
    await col.write.setPalette(["0x0a0e24"]);
    await col.write.addCategory(["A"]);
    await col.write.addTraits([0n, ["x"], [1], [layer(0)]]);
    await col.write.seal();
    await col.write.claimMint([l.proof(w1.account.address), 1n, 1n], { account: w1.account, value: PRICE });
    assert.equal(await col.read.totalMinted(), 1n);
  });

  it("no root means no GTD; (0, 0, 0) cancels before the start; a window without a root only releases", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const v = { account: alice.w.account, value: PRICE };
    assert.equal(await col.read.claimRoot(), ZERO32);
    await rejectsWith(col.write.claimMint([[], 1n, alice.id], v), "ClaimClosed");
    const l = list([a, env.wallets[3]!.account.address]);
    const start = BigInt(await env.networkHelpers.time.latest()) + 600n;
    await col.write.setClaims([l.root, start, start + 3_600n]);
    await env.viem.assertions.emitWithArgs(col.write.setClaims([ZERO32, 0n, 0n]), col, "ClaimsSet", [ZERO32, 0n, 0n]);
    assert.deepEqual([await col.read.claimRoot(), await col.read.claimStart(), await col.read.claimEnd()], [ZERO32, 0n, 0n]);
    await env.networkHelpers.time.increaseTo(start);
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, alice.id], v), "ClaimClosed");
    // Cancelled: nothing is released either, and a window can be set again.
    await env.networkHelpers.time.increaseTo(start + 7_200n);
    assert.equal(await col.read.publicCap(), 3333n - 111n);
    await col.write.reserveMint([1n]);
    assert.equal(await col.read.publicCap(), 3333n - 110n); // minted reserve is no longer held
    // Root 0 with a window: no GTD, and the reserve is released at the end.
    const s2 = BigInt(await env.networkHelpers.time.latest()) + 60n;
    await col.write.setClaims([ZERO32, s2, s2 + 60n]);
    await env.networkHelpers.time.increaseTo(s2);
    await rejectsWith(col.write.claimMint([[], 1n, alice.id], v), "ClaimClosed");
    await env.networkHelpers.time.increaseTo(s2 + 60n);
    assert.equal(await col.read.publicCap(), 3333n);
  });

  it("setClaims checks the window: a start in the future and start < end", async () => {
    const { env, col } = await setup({ reserve: 111n });
    const r = keccak256("0x01");
    const now = BigInt(await env.networkHelpers.time.latest());
    // Each write mines a block 1 s later, so `now + 1` is no longer in the future.
    await rejectsWith(col.write.setClaims([r, now + 1n, now + 100n]), "BadWindow");
    await rejectsWith(col.write.setClaims([r, now + 100n, now + 100n]), "BadWindow");
    await rejectsWith(col.write.setClaims([r, now + 100n, now + 50n]), "BadWindow");
    await rejectsWith(col.write.setClaims([r, 0n, now + 100n]), "BadWindow");
    await rejectsWith(col.write.setClaims([ZERO32, 0n, now + 100n]), "BadWindow");
    await rejectsWith(col.write.setClaims([r, 0n, 0n]), "BadWindow");
  });

  it("setClaims can be repeated before the start, never from the start on (also after the end)", async () => {
    const { env, col } = await setup({ reserve: 111n });
    const r1 = keccak256("0x01");
    const r2 = keccak256("0x02");
    const now = BigInt(await env.networkHelpers.time.latest());
    await col.write.setClaims([r1, now + 1_000n, now + 2_000n]);
    await col.write.setClaims([r2, now + 500n, now + 4_000n]);
    assert.deepEqual([await col.read.claimRoot(), await col.read.claimStart(), await col.read.claimEnd()], [r2, now + 500n, now + 4_000n]);
    await env.networkHelpers.time.increaseTo(now + 498n);
    await col.write.setClaims([r1, now + 600n, now + 4_000n]); // one second before the old start
    await env.networkHelpers.time.increaseTo(now + 600n);
    const later = now + 10_000n;
    await rejectsWith(col.write.setClaims([r2, later, later + 100n]), "ClaimClosed");
    await rejectsWith(col.write.setClaims([ZERO32, 0n, 0n]), "ClaimClosed");
    await env.networkHelpers.time.increaseTo(now + 5_000n);
    await rejectsWith(col.write.setClaims([r2, later, later + 100n]), "ClaimClosed");
    await rejectsWith(col.write.setClaims([ZERO32, 0n, 0n]), "ClaimClosed");
    assert.equal(await col.read.claimRoot(), r1);
  });

  it("a collection without a reserve cannot get a GTD list", async () => {
    const { env, col } = await setup();
    const now = BigInt(await env.networkHelpers.time.latest());
    await rejectsWith(col.write.setClaims([keccak256("0x01"), now + 60n, now + 120n]), "SoldOut");
    assert.equal(await col.read.claimRoot(), ZERO32);
  });

  it("GTD and public share mintedBy: public first, then GTD only up to the limit", async () => {
    // Public open during the window (startTime 0) to show both paths count the same way.
    const { env, col, alice, bob } = await setup({ reserve: 111n });
    const [a, b] = [alice.w.account.address, bob.w.account.address];
    const l = list([a, b]);
    await openWindow(env, col, l.root);
    await col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE });
    await rejectsWith(col.write.claimMint([l.proof(a), 2n, alice.id], { account: alice.w.account, value: PRICE * 2n }), "WalletLimit");
    await col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
    await col.write.claimMint([l.proof(b), 2n, alice.id], { account: bob.w.account, value: PRICE * 2n });
    await rejectsWith(col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE }), "WalletLimit");
    assert.deepEqual([await col.read.mintedBy([a]), await col.read.mintedBy([b])], [2n, 2n]);
  });

  it("GTD mints come from the public supply and never eat into the unminted team reserve", async () => {
    const { env, col, alice, bob } = await setup({ maxSupply: 20n, reserve: 5n, maxPerWallet: 20n });
    const ws = await strangers(env, 4, 2);
    const l = list([alice.w.account.address, ...ws]);
    await openWindow(env, col, l.root);
    await col.write.mint([13n, bob.id], { account: bob.w.account, value: PRICE * 13n });
    await col.write.claimMint([l.proof(alice.w.account.address), 2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    // 20 - 5 = 15 public room, used up: neither GTD nor public can go further.
    await rejectsWith(col.write.claimMint([l.proof(ws[0]!), 1n, bob.id], { account: ws[0]!, value: PRICE }), "SoldOut");
    await rejectsWith(col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE }), "SoldOut");
    // The team still gets all 5.
    await col.write.reserveMint([5n]);
    assert.equal(await col.read.totalMinted(), 20n);
    assert.equal(await col.read.reserveMinted(), 5n);
  });

  it("Genesis 3333: team 111 + GTD 111 x 2 + public reaches maxSupply exactly", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 111n, maxPerWallet: 3333n });
    const ws = await strangers(env, 111);
    const l = list(ws);
    await openWindow(env, col, l.root);
    for (let left = 111n; left > 0n; ) {
      const q = left > 20n ? 20n : left;
      await col.write.reserveMint([q]);
      left -= q;
    }
    for (let i = 0; i < 111; i++) {
      await col.write.claimMint([l.proof(ws[i]!), 2n, (i % 2 ? alice : bob).id], { account: ws[i]!, value: PRICE * 2n });
    }
    assert.equal(await col.read.totalMinted(), 333n);
    // Public open in this setup (startTime 0): sells the remaining 3000.
    for (let i = 0; i < 150; i++) await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    assert.equal(await col.read.totalMinted(), 3333n);
    assert.equal(await col.read.reserveMinted(), 111n);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([3333n]), true);
  });

  it("only the creator account's current cosigner sets the list; after a cosigner change only the new one", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const r1 = keccak256("0x01");
    const now = BigInt(await env.networkHelpers.time.latest());
    const args = [r1, now + 1_000n, now + 2_000n] as const;
    await rejectsWith(col.write.setClaims([...args], { account: alice.w.account }), "NotCreator");
    await rejectsWith(col.write.setClaims([...args], { account: env.wallets[5]!.account }), "NotCreator");
    await col.write.setClaims([...args]);
    const l = list([alice.w.account.address, env.wallets[3]!.account.address]);
    await col.write.setClaims([l.root, now + 1_000n, now + 2_000n]);
    assert.equal(await col.read.claimRoot(), l.root);

    const [oldW, , , newW] = env.wallets;
    const house = { id: 1n, w: oldW!, main: env.treasury, rec: env.treasury };
    assert.equal(await exec(env, house, OpType.SetCosigner, enc.address(newW!.account.address)), null);
    await env.vault.write.acceptCosigner([1n], { account: newW!.account });
    await rejectsWith(col.write.setClaims([...args], { account: oldW!.account }), "NotCreator");
    await col.write.setClaims([...args], { account: newW!.account });
    assert.equal(await col.read.claimRoot(), r1);
    await rejectsWith(col.write.reserveMint([1n], { account: oldW!.account }), "NotCreator");
    await col.write.reserveMint([1n], { account: newW!.account });
  });

  it("a GTD mint into an account that does not exist reverts and leaves the allowance unused", async () => {
    const { env, col, alice } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await openWindow(env, col, l.root);
    const n = await env.vault.read.accountCount();
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, n + 1n], { account: alice.w.account, value: PRICE }), "NoAccount");
    await rejectsWith(col.write.claimMint([l.proof(a), 1n, 0n], { account: alice.w.account, value: PRICE }), "NoAccount");
    assert.equal(await col.read.mintedBy([a]), 0n);
    assert.equal(await col.read.totalMinted(), 0n);
  });

  it("GTD tokens are revealed from a future L2 block hash and then trade like any other", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 111n });
    const a = alice.w.account.address;
    const l = list([a, bob.w.account.address]);
    await openWindow(env, col, l.root);
    await col.write.claimMint([l.proof(a), 1n, alice.id], { account: alice.w.account, value: PRICE });
    assert.equal(await col.read.commitCount(), 1n);
    await rejectsWith(col.read.traitsOf([1n]), "NotRevealed");
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([1n]), true);
    assert.match(await col.read.tokenURI([1n]), /^data:application\/json/);
    assert.equal(await exec(env, alice, OpType.TransferNft, enc.transfer(col.address, 1n, bob.id)), null);
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), bob.id);
  });
});
