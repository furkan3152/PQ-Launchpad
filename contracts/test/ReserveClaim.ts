/**
 * Reserve claims (QwaddleCollection.setClaimRoot / claimReserve). Genesis mainnet plan: 3333
 * supply, 333 reserve = 111 team tokens (reserveMint by the house cosigner into PQ #1) + 222
 * winners who each claim ONE free token themselves from the public start, next to the
 * public 3000. Claims share the reserve counter with reserveMint, and the public mint
 * keeps leaving room for whatever reserve is unminted. The list is a StandardMerkleTree
 * for ["address"] (@openzeppelin/merkle-tree), the same tree scripts/claim-root.ts builds.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, keccak256, parseEther, parseEventLogs, slice, toHex, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { DL, PROTOCOL_PAYOUT, deploy, enc, key, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

const PRICE = parseEther("0.001");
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
      maxPerWallet: o.maxPerWallet ?? 3n,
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
  const alice = await open(env, 1, "claim-alice");
  const bob = await open(env, 2, "claim-bob");
  return { env, col, house, alice, bob };
}

/** Claim list, built the same way as scripts/claim-root.ts. */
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
    const a = getAddress(slice(keccak256(toHex(`claim-${tag}-${i}`)), 12));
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

describe("Genesis reserve claims", () => {
  it("a listed wallet claims one free token into a vault account; the event and counters match", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const l = list([a, bob.w.account.address, env.wallets[3]!.account.address]);
    await env.viem.assertions.emitWithArgs(col.write.setClaimRoot([l.root]), col, "ClaimRootSet", [l.root]);
    assert.equal(await col.read.claimRoot(), l.root);
    assert.equal(await col.read.claimed([a]), false);

    const [p0, f0, v0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT), bal(env, env.vault.address)]);
    const h = await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    const r = await env.publicClient.waitForTransactionReceipt({ hash: h });
    const ev = parseEventLogs({ abi: col.abi, eventName: "ReserveClaimed", logs: r.logs });
    assert.equal(ev.length, 1);
    assert.equal(ev[0]!.args.wallet.toLowerCase(), a.toLowerCase());
    assert.deepEqual([ev[0]!.args.tokenId, ev[0]!.args.accountId], [1n, alice.id]);

    assert.equal(await col.read.claimed([a]), true);
    assert.equal(await col.read.reserveMinted(), 1n);
    assert.equal(await col.read.totalMinted(), 1n);
    // Not counted in the public per-wallet limit.
    assert.equal(await col.read.mintedBy([a]), 0n);
    // Lands in the vault, credited to the chosen account; pays nobody.
    assert.equal((await col.read.ownerOf([1n])).toLowerCase(), env.vault.address.toLowerCase());
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), alice.id);
    assert.equal(await bal(env, PAYOUT), p0);
    assert.equal(await bal(env, PROTOCOL_PAYOUT), f0);
    assert.equal(await bal(env, env.vault.address), v0);
    // The wallet keeps its full public allowance.
    await col.write.mint([3n, alice.id], { account: alice.w.account, value: PRICE * 3n });
    assert.equal(await col.read.mintedBy([a]), 3n);
    // A claim may credit any existing account (like mint), e.g. another person's.
    const b = bob.w.account.address;
    await col.write.claimReserve([l.proof(b), alice.id], { account: bob.w.account });
    assert.equal(await env.vault.read.ownerAccount([col.address, 5n]), alice.id);
  });

  it("refuses a wrong proof, another wallet's proof, and a wallet that is not on the list", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const b = bob.w.account.address;
    const l = list([a, b, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await rejectsWith(col.write.claimReserve([[], alice.id], { account: alice.w.account }), "BadProof");
    await rejectsWith(col.write.claimReserve([[keccak256("0x01")], alice.id], { account: alice.w.account }), "BadProof");
    // Bob's proof sent by alice (or by an unlisted wallet) does not verify for them.
    await rejectsWith(col.write.claimReserve([l.proof(b), alice.id], { account: alice.w.account }), "BadProof");
    await rejectsWith(col.write.claimReserve([l.proof(a), alice.id], { account: env.wallets[5]!.account }), "BadProof");
    // A proof with an extra element does not verify either.
    await rejectsWith(col.write.claimReserve([[...l.proof(a), l.root], alice.id], { account: alice.w.account }), "BadProof");
    // A single-wallet list: the root is the leaf and the proof is empty.
    const one = list([a]);
    assert.deepEqual(one.proof(a), []);
    await col.write.setClaimRoot([one.root]);
    await col.write.claimReserve([[], alice.id], { account: alice.w.account });
    assert.equal(await col.read.reserveMinted(), 1n);
  });

  it("each wallet claims once, also across root changes", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    await rejectsWith(col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account }), "AlreadyClaimed");
    // A new list that still holds alice does not reopen her claim.
    const l2 = list([a, env.wallets[4]!.account.address, env.wallets[6]!.account.address]);
    await col.write.setClaimRoot([l2.root]);
    await rejectsWith(col.write.claimReserve([l2.proof(a), alice.id], { account: alice.w.account }), "AlreadyClaimed");
    assert.equal(await col.read.reserveMinted(), 1n);
  });

  it("claims open with the public start time and close with the end time", async () => {
    const start = BigInt(Math.floor(Date.now() / 1000)) + 86_400n;
    const { env, col, alice } = await setup({ reserve: 10n, startTime: start, endTime: start + 3_600n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await rejectsWith(col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account }), "MintClosed");
    // The team reserve is not tied to the window.
    await col.write.reserveMint([2n]);
    await env.networkHelpers.time.increaseTo(start);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    await env.networkHelpers.time.increaseTo(start + 3_601n);
    const w3 = env.wallets[3]!;
    await rejectsWith(col.write.claimReserve([l.proof(w3.account.address), alice.id], { account: w3.account }), "MintClosed");
    // After the window, the unclaimed reserve can still be minted by the team into PQ #1.
    await col.write.reserveMint([7n]);
    assert.equal(await col.read.reserveMinted(), 10n);
  });

  it("claims need the seal", async () => {
    const env = await deploy();
    await env.factory.write.createCollection([
      {
        name: "W", symbol: "W", description: "", baseURI: "", maxSupply: 10n, price: PRICE, maxPerWallet: 3n,
        startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
      },
    ]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    // The root can be set before the seal, once a reserve exists.
    await rejectsWith(col.write.setClaimRoot([keccak256("0x01")]), "SoldOut");
    await col.write.setReserve([3n]);
    const w1 = env.wallets[1]!;
    const l = list([w1.account.address, env.wallets[2]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await rejectsWith(col.write.claimReserve([l.proof(w1.account.address), 1n], { account: w1.account }), "NotSealed");
    await col.write.setPalette(["0x0a0e24"]);
    await col.write.addCategory(["A"]);
    await col.write.addTraits([0n, ["x"], [1], [layer(0)]]);
    await col.write.seal();
    await col.write.claimReserve([l.proof(w1.account.address), 1n], { account: w1.account });
    assert.equal(await col.read.reserveMinted(), 1n);
  });

  it("no root (never set, or set back to 0) means no claims", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    assert.equal(await col.read.claimRoot(), ZERO32);
    await rejectsWith(col.write.claimReserve([[], alice.id], { account: alice.w.account }), "ClaimClosed");
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await col.write.setClaimRoot([ZERO32]); // the cosigner can pause claims
    await rejectsWith(col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account }), "ClaimClosed");
    await col.write.setClaimRoot([l.root]);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
  });

  it("a collection without a reserve cannot get a claim root", async () => {
    const { col } = await setup();
    await rejectsWith(col.write.setClaimRoot([keccak256("0x01")]), "SoldOut");
    assert.equal(await col.read.claimRoot(), ZERO32);
  });

  it("claims stop once reserveMint has used up the reserve, and vice versa", async () => {
    const { col, alice, bob } = await setup({ maxSupply: 50n, reserve: 3n });
    const [a, b] = [alice.w.account.address, bob.w.account.address];
    const l = list([a, b]);
    await col.write.setClaimRoot([l.root]);
    await col.write.reserveMint([2n]);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    assert.equal(await col.read.reserveMinted(), 3n);
    await rejectsWith(col.write.claimReserve([l.proof(b), bob.id], { account: bob.w.account }), "SoldOut");
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");
    assert.equal(await col.read.claimed([b]), false);
    // The public part is untouched: exactly maxSupply - reserve = 47.
    await col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE });
    assert.equal(await col.read.totalMinted(), 4n);
  });

  it("the public mint never eats into the unclaimed reserve", async () => {
    const { col, alice, bob } = await setup({ maxSupply: 20n, reserve: 5n, maxPerWallet: 20n });
    const [a, b] = [alice.w.account.address, bob.w.account.address];
    const l = list([a, b]);
    await col.write.setClaimRoot([l.root]);
    await col.write.mint([15n, alice.id], { account: alice.w.account, value: PRICE * 15n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    // Claiming part of the reserve frees nothing for the public.
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    await rejectsWith(col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE }), "SoldOut");
    await col.write.claimReserve([l.proof(b), bob.id], { account: bob.w.account });
    await col.write.reserveMint([3n]);
    assert.equal(await col.read.totalMinted(), 20n);
    await rejectsWith(col.write.mint([1n, bob.id], { account: bob.w.account, value: PRICE }), "SoldOut");
  });

  it("Genesis 3333: team 111 + 222 claims + public 3000 hit maxSupply exactly", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 333n, maxPerWallet: 3333n });
    const ws = await strangers(env, 223);
    const l = list(ws); // 223 listed: the last one finds the reserve gone
    await col.write.setClaimRoot([l.root]);
    // Team: 111 into PQ #1.
    for (let left = 111n; left > 0n; ) {
      const q = left > 20n ? 20n : left;
      await col.write.reserveMint([q]);
      left -= q;
    }
    // Public and claims interleaved.
    for (let i = 0; i < 150; i++) {
      await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
      if (i < 111) {
        for (const w of ws.slice(2 * i, 2 * i + 2)) await col.write.claimReserve([l.proof(w), (i % 2 ? alice : bob).id], { account: w });
      }
    }
    assert.equal(await col.read.reserveMinted(), 333n);
    assert.equal(await col.read.totalMinted(), 3333n);
    assert.equal(await col.read.mintedBy([alice.w.account.address]), 3000n);
    const last = ws[222]!;
    await rejectsWith(col.write.claimReserve([l.proof(last), bob.id], { account: last }), "SoldOut");
    await rejectsWith(col.write.reserveMint([1n]), "SoldOut");
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    for (const w of ws.slice(0, 222)) assert.equal(await col.read.claimed([w]), true);
    assert.equal(await col.read.claimed([last]), false);
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([3333n]), true);
  });

  it("public sells out first, then the reserve: claims and team still get all of it", async () => {
    const { env, col, alice, bob } = await setup({ maxSupply: 40n, reserve: 10n, maxPerWallet: 40n });
    const ws = await strangers(env, 6, 1);
    const l = list(ws);
    await col.write.setClaimRoot([l.root]);
    await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    await col.write.mint([10n, bob.id], { account: alice.w.account, value: PRICE * 10n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    for (const w of ws) await col.write.claimReserve([l.proof(w), bob.id], { account: w });
    await col.write.reserveMint([4n]);
    assert.equal(await col.read.totalMinted(), 40n);
    assert.equal(await col.read.reserveMinted(), 10n);
  });

  it("only the creator account's current cosigner sets the root; after a cosigner change only the new one", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const r1 = keccak256("0x01");
    await rejectsWith(col.write.setClaimRoot([r1], { account: alice.w.account }), "NotCreator");
    await rejectsWith(col.write.setClaimRoot([r1], { account: env.wallets[5]!.account }), "NotCreator");
    await col.write.setClaimRoot([r1]);
    // Root update: replaces the list.
    const l = list([alice.w.account.address, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    assert.equal(await col.read.claimRoot(), l.root);

    const [oldW, , , newW] = env.wallets;
    const house = { id: 1n, w: oldW!, main: env.treasury, rec: env.treasury };
    assert.equal(await exec(env, house, OpType.SetCosigner, enc.address(newW!.account.address)), null);
    await env.vault.write.acceptCosigner([1n], { account: newW!.account });
    await rejectsWith(col.write.setClaimRoot([r1], { account: oldW!.account }), "NotCreator");
    await col.write.setClaimRoot([r1], { account: newW!.account });
    assert.equal(await col.read.claimRoot(), r1);
  });

  it("refuses any ETH sent with a claim", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    await assert.rejects(col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account, value: 1n } as never));
    assert.equal(await col.read.claimed([a]), false);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
  });

  it("a claim into an account that does not exist reverts and leaves the claim unused", async () => {
    const { env, col, alice } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaimRoot([l.root]);
    const n = await env.vault.read.accountCount();
    await rejectsWith(col.write.claimReserve([l.proof(a), n + 1n], { account: alice.w.account }), "NoAccount");
    await rejectsWith(col.write.claimReserve([l.proof(a), 0n], { account: alice.w.account }), "NoAccount");
    assert.equal(await col.read.claimed([a]), false);
    assert.equal(await col.read.reserveMinted(), 0n);
    assert.equal(await col.read.totalMinted(), 0n);
  });

  it("claimed tokens are revealed from a future L2 block hash and then trade like any other", async () => {
    const { env, col, alice, bob } = await setup({ reserve: 333n });
    const a = alice.w.account.address;
    const l = list([a, bob.w.account.address]);
    await col.write.setClaimRoot([l.root]);
    await col.write.claimReserve([l.proof(a), alice.id], { account: alice.w.account });
    assert.equal(await col.read.commitCount(), 1n);
    await rejectsWith(col.read.traitsOf([1n]), "NotRevealed");
    assert.equal(await col.read.isRevealed([1n]), false);
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([1n]), true);
    assert.equal((await col.read.traitsOf([1n])).length, 1);
    assert.match(await col.read.tokenURI([1n]), /^data:application\/json/);
    // The claimer moves it with an LMS-signed vault transfer, like any vault token.
    assert.equal(await exec(env, alice, OpType.TransferNft, enc.transfer(col.address, 1n, bob.id)), null);
    assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), bob.id);
  });
});
