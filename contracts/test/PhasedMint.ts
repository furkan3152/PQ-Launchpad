/**
 * Phased Genesis mint (QwaddleCollection GTD window + automatic reserve release).
 * Mainnet plan, Fri Dec 18 2026: supply 3333, team reserve 111, price 0.00048 ETH per NFT
 * (shown as "free mint, ~$0.70 platform fee"; on chain it is the mint price, paid out like any
 * mint price), maxPerWallet 2 across GTD and public together:
 *   13:00 UTC  team: reserveMint 111 into PQ #1 (free)
 *   13:30 UTC  claimStart: GTD wallets (testnet top 111 + approved WL) mint up to 2 each,
 *              paid, from the public supply, with a Merkle proof (claimMint)
 *   14:30 UTC  claimEnd = public startTime: anyone, 2 per wallet in total (GTD mints count),
 *              public supply 3333 - 111 plus every reserve token not minted by claimEnd,
 *              with no extra transaction: publicCap() switches to maxSupply at claimEnd.
 * Times here are relative to the chain clock (T = now + 1 day) so the suite never expires.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, keccak256, parseEther, slice, toHex, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { PRIMARY_FEE_BPS, PROTOCOL_PAYOUT, deploy, key, openPops, pubHex } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;

const PRICE = parseEther("0.00048");
const PAYOUT = "0x000000000000000000000000000000000000beef" as const;

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w };
}

/** House collection (account 1, cosigner wallets[0]) with the plan's timeline shifted to T. */
async function setup(o: { maxSupply?: bigint; reserve?: bigint; maxPerWallet?: bigint; publicAt?: "claimEnd" | "now" } = {}) {
  const env = await deploy();
  const now = BigInt(await env.networkHelpers.time.latest());
  const T = now + 86_400n; // "13:00 UTC"
  const t = { team: T, claimStart: T + 1_800n, claimEnd: T + 5_400n };
  await env.factory.write.createCollection([
    {
      name: "Qwaddle Genesis",
      symbol: "QWG",
      description: "",
      baseURI: "",
      maxSupply: o.maxSupply ?? 3333n,
      price: PRICE,
      maxPerWallet: o.maxPerWallet ?? 2n,
      startTime: o.publicAt === "now" ? 0n : t.claimEnd,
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
  await col.write.setReserve([o.reserve ?? 111n]);
  await col.write.seal();
  const alice = await open(env, 1, "phase-alice");
  const bob = await open(env, 2, "phase-bob");
  return { env, col, t, alice, bob };
}

function list(addrs: readonly Hex[]) {
  const tree = StandardMerkleTree.of(addrs.map((a) => [getAddress(a)]), ["address"]);
  const proofs = new Map<string, Hex[]>();
  for (const [i, [a]] of tree.entries()) proofs.set((a as string).toLowerCase(), tree.getProof(i) as Hex[]);
  return { root: tree.root as Hex, proof: (a: Hex) => proofs.get(a.toLowerCase())! };
}

async function strangers(env: Env, n: number, tag = 0) {
  const out: Hex[] = [];
  for (let i = 0; i < n; i++) {
    const a = getAddress(slice(keccak256(toHex(`phase-${tag}-${i}`)), 12));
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

type Col = Awaited<ReturnType<typeof setup>>["col"];
async function reserveMint(col: Col, n: bigint) {
  for (let left = n; left > 0n; ) {
    const q = left > 20n ? 20n : left;
    await col.write.reserveMint([q]);
    left -= q;
  }
}

const bal = (env: Env, a: Hex) => env.publicClient.getBalance({ address: a });

async function mintAll(col: Col, n: bigint, acct: { id: bigint; w: { account: unknown } }) {
  for (let left = n; left > 0n; ) {
    const q = left > 20n ? 20n : left;
    await col.write.mint([q, acct.id], { account: acct.w.account as never, value: PRICE * q });
    left -= q;
  }
}

describe("Phased Genesis mint: team, paid GTD, public with the released reserve", () => {
  it("Dec 18 plan: team 111, GTD 2 each (paid), public 2 per wallet in total", async () => {
    const { env, col, t, alice, bob } = await setup();
    assert.equal(await col.read.price(), parseEther("0.00048"));
    assert.equal(await col.read.maxPerWallet(), 2n);
    assert.equal(await col.read.reserve(), 111n);
    const ws = await strangers(env, 40);
    const l = list(ws);
    // Thursday: the cosigner publishes the GTD list with the window.
    await col.write.setClaims([l.root, t.claimStart, t.claimEnd]);
    assert.equal(await col.read.publicCap(), 3333n - 111n);

    // 13:00 team phase: public and GTD are closed; the team mints 111 free into PQ #1.
    await env.networkHelpers.time.increaseTo(t.team);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "MintClosed");
    await rejectsWith(col.write.claimMint([l.proof(ws[0]!), 1n, alice.id], { account: ws[0]!, value: PRICE }), "ClaimClosed");
    const [p0, f0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT)]);
    await reserveMint(col, 111n);
    assert.equal(await bal(env, PAYOUT), p0); // free: nobody is paid
    assert.equal(await bal(env, PROTOCOL_PAYOUT), f0);
    assert.equal(await col.read.reserveMinted(), 111n);
    assert.equal(await col.read.publicCap(), 3333n);
    assert.equal(await env.vault.read.ownerAccount([col.address, 111n]), 1n);

    // 13:30 GTD window: 30 listed wallets mint 2 each, 5 mint 1, paid; the public is still closed.
    await env.networkHelpers.time.increaseTo(t.claimStart);
    for (const w of ws.slice(0, 30)) await col.write.claimMint([l.proof(w), 2n, bob.id], { account: w, value: PRICE * 2n });
    for (const w of ws.slice(30, 35)) await col.write.claimMint([l.proof(w), 1n, bob.id], { account: w, value: PRICE });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "MintClosed");
    await rejectsWith(col.write.claimMint([l.proof(ws[0]!), 1n, bob.id], { account: ws[0]!, value: PRICE }), "WalletLimit");
    assert.equal(await col.read.totalMinted(), 111n + 65n);
    assert.equal(await col.read.reserveMinted(), 111n); // GTD never touches the reserve

    // 14:30 claimEnd = public start: GTD closes; a GTD wallet with 1 left can mint 1 in public.
    await env.networkHelpers.time.increaseTo(t.claimEnd);
    await rejectsWith(col.write.claimMint([l.proof(ws[35]!), 1n, bob.id], { account: ws[35]!, value: PRICE }), "ClaimClosed");
    await rejectsWith(col.write.reserveMint([1n]), "ReserveReleased");
    await rejectsWith(col.write.mint([1n, bob.id], { account: ws[0]!, value: PRICE }), "WalletLimit");
    await rejectsWith(col.write.mint([2n, bob.id], { account: ws[30]!, value: PRICE * 2n }), "WalletLimit");
    await col.write.mint([1n, bob.id], { account: ws[30]!, value: PRICE });
    await col.write.mint([2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
    await rejectsWith(col.write.setClaims([l.root, t.claimEnd + 100n, t.claimEnd + 200n]), "ClaimClosed");
    assert.equal(await col.read.totalMinted(), 111n + 65n + 3n);
    // Everything after the team mint was paid at the same price.
    assert.equal((await bal(env, PAYOUT)) - p0 + (await bal(env, PROTOCOL_PAYOUT)) - f0, PRICE * 68n);
  });

  it("released reserve: team mints 100 of 111, the 11 left join the public at claimEnd", async () => {
    const { env, col, t, alice } = await setup({ maxPerWallet: 3333n });
    await col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd]);
    await env.networkHelpers.time.increaseTo(t.team);
    await reserveMint(col, 100n);
    assert.equal(await col.read.publicCap(), 3333n - 11n);
    await env.networkHelpers.time.increaseTo(t.claimEnd);
    assert.equal(await col.read.publicCap(), 3333n);
    await mintAll(col, 3233n, alice);
    assert.equal(await col.read.totalMinted(), 3333n);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await rejectsWith(col.write.reserveMint([1n]), "ReserveReleased");
    assert.equal(await col.read.reserveMinted(), 100n);
    await env.networkHelpers.mine(1);
    await col.write.reveal([10n]);
    assert.equal(await col.read.isRevealed([3333n]), true);
  });

  it("public open during the window cannot touch the unminted reserve; at claimEnd it can, up to maxSupply", async () => {
    const { env, col, t, alice, bob } = await setup({ maxSupply: 30n, reserve: 8n, maxPerWallet: 30n, publicAt: "now" });
    const ws = await strangers(env, 5, 1);
    const l = list(ws);
    await col.write.setClaims([l.root, t.claimStart, t.claimEnd]);
    await col.write.reserveMint([2n]);
    await env.networkHelpers.time.increaseTo(t.claimStart);
    // 30 - (8 - 2) = 24 public room, 2 of it already taken by the team mint.
    await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    await col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE });
    await col.write.claimMint([l.proof(ws[0]!), 1n, bob.id], { account: ws[0]!, value: PRICE });
    // GTD mints come from the same public room: it is now full.
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await rejectsWith(col.write.claimMint([l.proof(ws[1]!), 1n, bob.id], { account: ws[1]!, value: PRICE }), "SoldOut");
    // Last second of the window: still held.
    await env.networkHelpers.time.setNextBlockTimestamp(t.claimEnd - 1n);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await env.networkHelpers.time.setNextBlockTimestamp(t.claimEnd);
    // 6 reserve tokens were never minted: they are now for sale, and no more.
    await rejectsWith(col.write.mint([7n, alice.id], { account: alice.w.account, value: PRICE * 7n }), "SoldOut");
    await col.write.mint([6n, alice.id], { account: alice.w.account, value: PRICE * 6n });
    assert.equal(await col.read.totalMinted(), 30n);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    await rejectsWith(col.write.claimMint([l.proof(ws[1]!), 1n, bob.id], { account: ws[1]!, value: PRICE }), "ClaimClosed");
  });

  it("team mints right up to claimEnd, never from claimEnd on", async () => {
    const { env, col, t } = await setup({ maxSupply: 50n, reserve: 10n });
    await col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd]);
    await env.networkHelpers.time.increaseTo(t.claimStart);
    await col.write.reserveMint([3n]); // allowed during the window too
    await env.networkHelpers.time.setNextBlockTimestamp(t.claimEnd - 1n);
    await col.write.reserveMint([1n]);
    await env.networkHelpers.time.setNextBlockTimestamp(t.claimEnd);
    await rejectsWith(col.write.reserveMint([1n]), "ReserveReleased");
    assert.equal(await col.read.reserveMinted(), 4n);
    await env.networkHelpers.mine(1); // views read the latest block; this one is at claimEnd
    assert.equal(await col.read.publicCap(), 50n);
  });

  it("per-wallet limit 2 still applies after the release", async () => {
    const { env, col, t, alice } = await setup();
    await col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd]);
    await env.networkHelpers.time.increaseTo(t.claimEnd);
    await col.write.mint([2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "WalletLimit");
  });

  it("a fully minted reserve releases nothing; the cap stays maxSupply", async () => {
    const { env, col, t, alice } = await setup({ maxSupply: 25n, reserve: 5n, maxPerWallet: 25n });
    await col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd]);
    await col.write.reserveMint([5n]);
    assert.equal(await col.read.publicCap(), 25n);
    await env.networkHelpers.time.increaseTo(t.claimEnd);
    assert.equal(await col.read.publicCap(), 25n);
    await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
  });

  it("without a window the reserve is held for the team for good (as before)", async () => {
    const { env, col, alice } = await setup({ maxSupply: 25n, reserve: 5n, maxPerWallet: 25n, publicAt: "now" });
    await col.write.mint([20n, alice.id], { account: alice.w.account, value: PRICE * 20n });
    await env.networkHelpers.time.increase(365 * 86_400);
    await rejectsWith(col.write.mint([1n, alice.id], { account: alice.w.account, value: PRICE }), "SoldOut");
    assert.equal(await col.read.publicCap(), 20n);
    await col.write.reserveMint([5n]);
    assert.equal(await col.read.totalMinted(), 25n);
  });

  it("only the house cosigner sets the window", async () => {
    const { env, col, t, alice } = await setup();
    await rejectsWith(col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd], { account: alice.w.account }), "NotCreator");
    await rejectsWith(col.write.setClaims([keccak256("0x01"), t.claimStart, t.claimEnd], { account: env.wallets[7]!.account }), "NotCreator");
  });

  it("the primary fee split of a GTD mint at 0.00048 ETH is the same as a public mint", async () => {
    const { env, col, t, alice } = await setup();
    const a = alice.w.account.address;
    const l = list([a, env.wallets[3]!.account.address]);
    await col.write.setClaims([l.root, t.claimStart, t.claimEnd]);
    await env.networkHelpers.time.increaseTo(t.claimStart);
    const [p0, f0] = await Promise.all([bal(env, PAYOUT), bal(env, PROTOCOL_PAYOUT)]);
    await col.write.claimMint([l.proof(a), 2n, alice.id], { account: alice.w.account, value: PRICE * 2n });
    const fee = (PRICE * 2n * PRIMARY_FEE_BPS) / 10_000n;
    assert.equal((await bal(env, PROTOCOL_PAYOUT)) - f0, fee);
    assert.equal((await bal(env, PAYOUT)) - p0, PRICE * 2n - fee);
  });
});

describe("Collection deployer", () => {
  it("is created by the factory, only the factory can use it, and collections still report the factory", async () => {
    const env = await deploy();
    const depAddr = await env.factory.read.collectionDeployer();
    const dep = await env.viem.getContractAt("QwaddleCollectionDeployer", depAddr);
    assert.equal((await dep.read.factory()).toLowerCase(), env.factory.address.toLowerCase());
    const cfg = {
      name: "X", symbol: "X", description: "", baseURI: "ipfs://x/", maxSupply: 10n, price: 0n, maxPerWallet: 1n,
      startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n,
    };
    await rejectsWith(dep.write.deploy([env.vault.address, env.renderer.address, env.wallets[0]!.account.address, cfg]), "NotFactory");
    await env.factory.write.createCollection([cfg]);
    const [addr] = await env.factory.read.collections([0n, 1n]);
    const col = await env.viem.getContractAt("QwaddleCollection", addr!);
    assert.equal((await col.read.factory()).toLowerCase(), env.factory.address.toLowerCase());
    assert.equal((await col.read.creator()).toLowerCase(), env.wallets[0]!.account.address.toLowerCase());
    assert.equal(await env.factory.read.isCollection([addr!]), true);
    assert.equal(await env.factory.read.isOfficial([addr!]), true);
  });
});
