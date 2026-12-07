/**
 * Burn-to-launch: a creator (other than the factory admin) launches a collection only by
 * spending QwaddleVault.launchBurnCost launch credits, earned one per Genesis (launch-pass)
 * token burned from the creator's PQ account with the LMS-signed OP_BURN_NFT. A launch spends
 * only credits the LMS key armed with OP_ARM_LAUNCH, so the cosigner wallet alone cannot.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getContract, parseEventLogs, type Hex } from "viem";
import { KeyPurpose } from "@qwaddle/pq-signer";

import { DL, LAUNCH_BURN_COST, deploy, enc, key, keyPop, opError, openPops, OpType, pubHex, signOp } from "../testkit/qwaddle.js";

type Env = Awaited<ReturnType<typeof deploy>>;
type Acct = Awaited<ReturnType<typeof open>>;

async function open(env: Env, wi: number, label: string) {
  const w = env.wallets[wi]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await env.vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, env.vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await env.vault.read.accountCount(), w, main, rec };
}

/** Signs and sends an op with the account's next leaf. Returns the op error (null = ran) and the receipt. */
async function exec(env: Env, a: Acct, op: OpType, data: Hex) {
  const acct = await env.vault.read.getAccount([a.id]);
  const sig = signOp(a.main, env.vault.address, a.id, BigInt(acct.keyEpoch), Number(acct.nextLeaf), op, data, DL);
  const hash = await env.vault.write.execute([a.id, op, data, DL, sig], { account: a.w.account });
  const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
  return { err: opError(env.vault.abi, receipt), receipt, sig };
}

const burn = async (env: Env, a: Acct, col: Hex, id: bigint) => exec(env, a, OpType.BurnNft, enc.burn(col, id));

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

const cfg = (creatorAccountId: bigint, baseURI = "ipfs://x/") => ({
  name: "Launch Test",
  symbol: "LT",
  description: "",
  baseURI,
  maxSupply: 3333n,
  price: 0n,
  maxPerWallet: 40n,
  startTime: 0n,
  endTime: 0n,
  royaltyBps: 0,
  creatorAccountId,
});

/** Factory with the vault's errors in its ABI, so errors bubbled up from useLaunchCredits decode. */
function factoryX(env: Env) {
  const abi = [...env.factory.abi, ...env.vault.abi.filter((x) => x.type === "error")];
  return getContract({ address: env.factory.address, abi, client: { public: env.publicClient, wallet: env.wallets[0]! } });
}

async function expectErr(p: Promise<unknown>, name: string) {
  await assert.rejects(p, (e: unknown) => {
    const s = String((e as Error)?.message ?? e);
    assert.ok(s.includes(name), `expected ${name}, got: ${s.slice(0, 300)}`);
    return true;
  });
}

const arm = async (env: Env, a: Acct, n: bigint) => (await exec(env, a, OpType.ArmLaunch, enc.uint(n))).err;

/** Arms the launch cost with the LMS key (when the account has enough credits), then launches. */
async function launch(env: Env, a: Acct) {
  const cost = await env.vault.read.launchBurnCost();
  const total = (await env.vault.read.launchCredits([a.id])) + (await env.vault.read.launchArmed([a.id]));
  if (cost > 0n && total >= cost) assert.equal(await arm(env, a, cost), null);
  const f = factoryX(env);
  await f.write.createCollection([cfg(a.id)], { account: a.w.account, chain: null });
}

/** Stack with burn-to-launch on, Genesis (official, trait mode) as the launch pass, and Alice / Bob accounts. */
async function setup(opts: { launchesOpen?: boolean } = {}) {
  const env = await deploy({ launchBurnCost: LAUNCH_BURN_COST, launchesOpen: opts.launchesOpen });
  const admin = env.wallets[0]!;
  await env.factory.write.createCollection([{ ...cfg(1n, ""), name: "Qwaddle Genesis", symbol: "QWG" }], { account: admin.account });
  const [gAddr] = await env.factory.read.collections([0n, 1n]);
  const genesis = await env.viem.getContractAt("QwaddleCollection", gAddr!);
  assert.equal(await env.factory.read.isOfficial([gAddr!]), true);
  await genesis.write.setPalette(["0x0a0e241c2b5eff9a3c"]);
  await genesis.write.addCategory(["Background"]);
  await genesis.write.addTraits([0n, ["Plain", "Grail"], [70, 30], [layer(1), layer(2)]]);
  await genesis.write.seal();
  await env.vault.write.setLaunchPass([gAddr!]);
  const alice = await open(env, 1, "btl-alice");
  const bob = await open(env, 2, "btl-bob");
  return { env, genesis, g: gAddr! as Hex, alice, bob };
}

/** Mints `n` Genesis into `a` and waits a block so the batch can be stored. Returns the ids. */
async function mintGenesis(env: Env, genesis: Awaited<ReturnType<typeof setup>>["genesis"], a: Acct, n: bigint) {
  const first = (await genesis.read.totalMinted()) + 1n;
  await genesis.write.mint([n, a.id], { account: a.w.account });
  await env.networkHelpers.mine(1);
  return Array.from({ length: Number(n) }, (_, i) => first + BigInt(i));
}

describe("Burn-to-launch", () => {
  it("defaults: cost 10, launch pass set, admin-only settings with bounds", async () => {
    const { env, g, alice } = await setup();
    const { revertWithCustomError } = env.viem.assertions;
    assert.equal(await env.vault.read.launchBurnCost(), 10n);
    assert.equal(await env.vault.read.MAX_LAUNCH_BURN_COST(), 100n);
    assert.equal((await env.vault.read.launchPass()).toLowerCase(), g.toLowerCase());
    assert.equal(await env.vault.read.OP_BURN_NFT(), 12);

    const as = { account: alice.w.account };
    await revertWithCustomError(env.vault.write.setLaunchBurnCost([1n], as), env.vault, "NotAdmin");
    await revertWithCustomError(env.vault.write.setLaunchPass([g], as), env.vault, "NotAdmin");
    await revertWithCustomError(env.vault.write.setLaunchBurnCost([101n]), env.vault, "BadConfig");
    await env.viem.assertions.emitWithArgs(env.vault.write.setLaunchBurnCost([100n]), env.vault, "LaunchBurnCostChanged", [100n]);
    await env.vault.write.setLaunchBurnCost([0n]);
    assert.equal(await env.vault.read.launchBurnCost(), 0n);

    // Only an official collection can be the launch pass.
    await env.factory.write.createCollection([cfg(alice.id)], as); // cost 0 right now
    const [other] = await env.factory.read.collections([1n, 1n]);
    await revertWithCustomError(env.vault.write.setLaunchPass([other!]), env.vault, "NotCollection");
    await revertWithCustomError(env.vault.write.setLaunchPass([alice.w.account.address]), env.vault, "NotCollection");

    // The setting follows the factory admin role.
    const [, , , newAdmin] = env.wallets;
    await env.factory.write.transferAdmin([newAdmin!.account.address]);
    await env.factory.write.acceptAdmin({ account: newAdmin!.account });
    await revertWithCustomError(env.vault.write.setLaunchBurnCost([5n]), env.vault, "NotAdmin");
    await env.vault.write.setLaunchBurnCost([5n], { account: newAdmin!.account });
    assert.equal(await env.vault.read.launchBurnCost(), 5n);
  });

  it("happy path: 10 burns earn 10 credits, the launch spends them, burned tokens are gone", async () => {
    const { env, genesis, g, alice } = await setup();
    const ids = await mintGenesis(env, genesis, alice, 12n);
    assert.equal(await env.vault.read.holdingsCount([alice.id]), 12n);

    const gas: bigint[] = [];
    for (let i = 0; i < 10; i++) {
      const id = ids[i]!;
      const { err, receipt } = await burn(env, alice, g, id);
      assert.equal(err, null);
      gas.push(receipt.gasUsed);
      const ev = parseEventLogs({ abi: env.vault.abi, eventName: "LaunchCreditEarned", logs: receipt.logs });
      assert.equal(ev.length, 1);
      assert.equal(ev[0]!.args.accountId, alice.id);
      assert.equal(ev[0]!.args.tokenId, id);
      assert.equal(ev[0]!.args.credits, BigInt(i + 1));
      assert.equal(await env.vault.read.ownerAccount([g, id]), 0n);
      await assert.rejects(genesis.read.ownerOf([id]), /ERC721NonexistentToken/);
      await assert.rejects(genesis.read.tokenURI([id]), /ERC721NonexistentToken/);
      await assert.rejects(genesis.read.traitsOf([id]), /ERC721NonexistentToken/);
      assert.equal(await genesis.read.everLeft([id]), false);
    }
    const max = gas.reduce((a, b) => (b > a ? b : a), 0n);
    const avg = gas.reduce((a, b) => a + b, 0n) / BigInt(gas.length);
    console.log(`      gas per OP_BURN_NFT execute(): avg ${avg}, max ${max}`);
    assert.ok(max < 600_000n, `burn gas ${max}`);

    assert.equal(await env.vault.read.launchCredits([alice.id]), 10n);
    assert.equal(await env.vault.read.holdingsCount([alice.id]), 2n);
    const left = (await env.vault.read.holdingsOf([alice.id])).map((h) => h.tokenId).sort();
    assert.deepEqual(left, [ids[10]!, ids[11]!].sort());
    assert.equal(await genesis.read.balanceOf([env.vault.address]), 2n);
    assert.equal(await genesis.read.totalMinted(), 12n, "burns never lower totalMinted, so ids are never minted again");

    // Launch: arm with the LMS key, then the launch spends exactly 10 credits.
    assert.equal(await arm(env, alice, 10n), null);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 10n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
    const f = factoryX(env);
    const hash = await f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null });
    const receipt = await env.publicClient.waitForTransactionReceipt({ hash });
    const used = parseEventLogs({ abi: env.vault.abi, eventName: "LaunchCreditsUsed", logs: receipt.logs });
    assert.equal(used.length, 1);
    assert.equal(used[0]!.args.cost, 10n);
    assert.equal(used[0]!.args.credits, 0n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
    assert.equal(await env.factory.read.collectionCount(), 2n);
    // Credits are spent: a second launch needs 10 more.
    await expectErr(launch(env, alice), "NotEnoughCredits");

    // The reveal queue still works after burns: new mints get fresh ids and settle.
    const more = await mintGenesis(env, genesis, alice, 2n);
    assert.deepEqual(more, [13n, 14n]);
    assert.equal(await exec(env, alice, OpType.List, enc.list(g, 13n, 5n)).then((r) => r.err), null);
    assert.equal(await genesis.read.isRevealed([14n]), true);
  });

  it("9 credits are not enough; a failed launch keeps the credits", async () => {
    const { env, genesis, g, alice } = await setup();
    const ids = await mintGenesis(env, genesis, alice, 10n);
    for (const id of ids.slice(0, 9)) assert.equal((await burn(env, alice, g, id)).err, null);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 9n);
    await expectErr(launch(env, alice), "NotEnoughCredits");
    assert.equal(await env.vault.read.launchCredits([alice.id]), 9n);
    assert.equal((await burn(env, alice, g, ids[9]!)).err, null);
    await launch(env, alice);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
  });

  it("the admin launches without credits; a lower cost applies to everyone else", async () => {
    const { env, genesis, g, alice } = await setup();
    const before = await env.factory.read.collectionCount();
    await env.factory.write.createCollection([cfg(1n)]); // admin, house account, 0 credits
    assert.equal(await env.factory.read.collectionCount(), before + 1n);
    assert.equal(await env.vault.read.launchCredits([1n]), 0n);

    await env.vault.write.setLaunchBurnCost([3n]);
    const ids = await mintGenesis(env, genesis, alice, 4n);
    for (const id of ids.slice(0, 2)) await burn(env, alice, g, id);
    await expectErr(launch(env, alice), "NotEnoughCredits");
    await burn(env, alice, g, ids[2]!);
    await launch(env, alice);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);

    // Cost 0: free launches, credits untouched.
    await burn(env, alice, g, ids[3]!);
    await env.vault.write.setLaunchBurnCost([0n]);
    await launch(env, alice);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 1n);
  });

  it("the launch gate still applies on top of credits", async () => {
    const { env, genesis, g, alice } = await setup({ launchesOpen: false });
    const ids = await mintGenesis(env, genesis, alice, 10n);
    for (const id of ids) await burn(env, alice, g, id);
    await expectErr(launch(env, alice), "LaunchesClosed");
    // The refused launch spent nothing; the credits stay armed for the next try.
    assert.equal(await env.vault.read.launchArmed([alice.id]), 10n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
    await env.factory.write.setCreatorAllowed([alice.w.account.address, true]);
    await launch(env, alice);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
  });

  it("cannot burn someone else's token, another collection's token, or an unrevealed token", async () => {
    const { env, genesis, g, alice, bob } = await setup();
    const [a1] = await mintGenesis(env, genesis, alice, 1n);
    // Bob signs a burn of Alice's token from his own account.
    assert.equal((await burn(env, bob, g, a1!)).err, "NotHolder");
    assert.equal(await env.vault.read.ownerAccount([g, a1!]), alice.id);
    assert.equal(await env.vault.read.launchCredits([bob.id]), 0n);

    // A token of another collection (Bob's own) is refused.
    await env.vault.write.setLaunchBurnCost([0n]);
    await env.factory.write.createCollection([cfg(bob.id)], { account: bob.w.account });
    const [otherAddr] = await env.factory.read.collections([1n, 1n]);
    const other = await env.viem.getContractAt("QwaddleCollection", otherAddr!);
    await other.write.mint([1n, bob.id], { account: bob.w.account });
    assert.equal((await burn(env, bob, otherAddr!, 1n)).err, "NotLaunchPass");
    assert.equal(await env.vault.read.ownerAccount([otherAddr!, 1n]), bob.id);

    // Unrevealed: the burn lands in the batch's target block.
    await genesis.write.mint([1n, bob.id], { account: bob.w.account });
    const b1 = await genesis.read.totalMinted();
    assert.equal((await burn(env, bob, g, b1)).err, "NotRevealed");
    assert.equal(await env.vault.read.ownerAccount([g, b1]), bob.id);
    // One block later it goes through.
    assert.equal((await burn(env, bob, g, b1)).err, null);
    assert.equal(await env.vault.read.launchCredits([bob.id]), 1n);

    // Burning turned off by the admin.
    const [a2] = await mintGenesis(env, genesis, alice, 1n);
    await env.vault.write.setLaunchPass(["0x0000000000000000000000000000000000000000"]);
    assert.equal((await burn(env, alice, g, a2!)).err, "NotLaunchPass");
    assert.equal(await env.vault.read.ownerAccount([g, a2!]), alice.id);
  });

  it("wallet-held Genesis must be deposited first", async () => {
    const { env, genesis, g, alice } = await setup();
    const [id] = await mintGenesis(env, genesis, alice, 1n);
    const wallet = alice.w.account.address;
    assert.equal((await exec(env, alice, OpType.UnvaultNft, enc.nft(g, id!, wallet))).err, null);
    assert.equal((await burn(env, alice, g, id!)).err, "NotHolder");
    await genesis.write.approve([env.vault.address, id!], { account: alice.w.account });
    await env.vault.write.depositNFT([g, id!, alice.id], { account: alice.w.account });
    assert.equal((await burn(env, alice, g, id!)).err, null);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 1n);
  });

  it("burning a listed token closes the listing and it cannot be bought", async () => {
    const { env, genesis, g, alice, bob } = await setup();
    const [id] = await mintGenesis(env, genesis, alice, 1n);
    assert.equal((await exec(env, alice, OpType.List, enc.list(g, id!, 1000n))).err, null);
    const listingId = await env.vault.read.listingCount();
    assert.equal(await env.vault.read.isListingValid([listingId]), true);
    const { err, receipt } = await burn(env, alice, g, id!);
    assert.equal(err, null);
    assert.equal(parseEventLogs({ abi: env.vault.abi, eventName: "ListingClosed", logs: receipt.logs }).length, 1);
    assert.equal(await env.vault.read.isListingValid([listingId]), false);
    assert.equal(await env.vault.read.activeListing([g, id!]), 0n);
    assert.equal((await env.vault.read.getListing([listingId])).active, false);
    await env.viem.assertions.revertWithCustomError(
      env.vault.write.buy([listingId, bob.id], { value: 1000n, account: bob.w.account }),
      env.vault,
      "ListingInactive",
    );
  });

  it("replayed, forged and redirected signatures are rejected; no double credit", async () => {
    const { env, genesis, g, alice, bob } = await setup();
    const { revertWithCustomError } = env.viem.assertions;
    const [id1, id2] = await mintGenesis(env, genesis, alice, 2n);
    const data1 = enc.burn(g, id1!);
    const { err, sig } = await burn(env, alice, g, id1!);
    assert.equal(err, null);

    // Replay of the exact same transaction: the leaf is spent.
    await revertWithCustomError(env.vault.write.execute([alice.id, OpType.BurnNft, data1, DL, sig], { account: alice.w.account }), env.vault, "BadLeaf");

    const acct = await env.vault.read.getAccount([alice.id]);
    const leaf = Number(acct.nextLeaf);
    const ep = BigInt(acct.keyEpoch);
    const data2 = enc.burn(g, id2!);
    // Signed by a key that is not Alice's.
    const forged = signOp(key("btl-mallory"), env.vault.address, alice.id, ep, leaf, OpType.BurnNft, data2, DL);
    await revertWithCustomError(env.vault.write.execute([alice.id, OpType.BurnNft, data2, DL, forged], { account: alice.w.account }), env.vault, "BadSignature");
    // Alice's valid signature for token 1 cannot be pointed at token 2, another op, or another account.
    const good = signOp(alice.main, env.vault.address, alice.id, ep, leaf, OpType.BurnNft, data1, DL);
    await revertWithCustomError(env.vault.write.execute([alice.id, OpType.BurnNft, data2, DL, good], { account: alice.w.account }), env.vault, "BadSignature");
    await revertWithCustomError(env.vault.write.execute([alice.id, OpType.TransferNft, enc.transfer(g, id2!, bob.id), DL, good], { account: alice.w.account }), env.vault, "BadSignature");
    // Sent by a wallet that is not the cosigner.
    await revertWithCustomError(env.vault.write.execute([alice.id, OpType.BurnNft, data1, DL, good], { account: bob.w.account }), env.vault, "NotCosigner");

    // A properly signed second burn of the burned token earns nothing.
    assert.equal((await burn(env, alice, g, id1!)).err, "NotHolder");
    assert.equal(await env.vault.read.launchCredits([alice.id]), 1n);
    assert.equal(await env.vault.read.ownerAccount([g, id2!]), alice.id);
  });

  it("only the vault burns and only the factory spends credits; no re-entry", async () => {
    const { env, genesis, g, alice } = await setup();
    const { revertWithCustomError } = env.viem.assertions;
    const [id] = await mintGenesis(env, genesis, alice, 1n);
    await revertWithCustomError(genesis.write.burn([id!], { account: alice.w.account }), genesis, "NotVault");
    await revertWithCustomError(genesis.write.burn([id!]), genesis, "NotVault"); // not even the admin
    await revertWithCustomError(env.vault.write.useLaunchCredits([alice.id], { account: alice.w.account }), env.vault, "NotFactory");
    await revertWithCustomError(env.vault.write.useLaunchCredits([alice.id]), env.vault, "NotFactory");
    await revertWithCustomError(
      env.vault.write.runOp([alice.id, OpType.BurnNft, enc.burn(g, id!)], { account: alice.w.account }),
      env.vault,
      "OnlyVault",
    );
    // A collection's burn() runs no receiver hook, and execute() holds the vault's lock while
    // it runs, so the only external call in a burn cannot re-enter the vault.
    assert.equal((await burn(env, alice, g, id!)).err, null);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 1n);
    assert.equal(await env.vault.read.holdingsCount([alice.id]), 0n);
  });

  it("the cosigner wallet alone cannot spend credits: a launch needs credits armed by the LMS key", async () => {
    const { env, genesis, g, alice } = await setup();
    const ids = await mintGenesis(env, genesis, alice, 12n);
    for (const id of ids) assert.equal((await burn(env, alice, g, id)).err, null);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 12n);
    const f = factoryX(env);
    // Not armed: the cosigner's createCollection is refused and nothing is spent.
    await expectErr(f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null }), "NotEnoughCredits");
    assert.equal(await env.vault.read.launchCredits([alice.id]), 12n);
    // Arming more than the account has fails as an op (leaf spent, nothing changes).
    assert.equal(await arm(env, alice, 13n), "NotEnoughCredits");
    // Armed below the cost is not enough either.
    assert.equal(await arm(env, alice, 9n), null);
    await expectErr(f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null }), "NotEnoughCredits");
    // Re-arming sets the amount (it does not add), and 0 disarms.
    assert.equal(await arm(env, alice, 0n), null);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 12n);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
    // Arming 12 for a cost of 10: the launch spends 10 and returns 2 unarmed, so a
    // second launch by the wallet alone is refused.
    const { receipt } = await exec(env, alice, OpType.ArmLaunch, enc.uint(12n));
    const ev = parseEventLogs({ abi: env.vault.abi, eventName: "LaunchArmed", logs: receipt.logs });
    assert.equal(ev[0]!.args.armed, 12n);
    await f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null });
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 2n);
    await env.vault.write.setLaunchBurnCost([2n]);
    await expectErr(f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null }), "NotEnoughCredits");
    assert.equal(await env.vault.read.launchCredits([alice.id]), 2n);
    // Only the vault itself runs ops.
    await env.viem.assertions.revertWithCustomError(
      env.vault.write.runOp([alice.id, OpType.ArmLaunch, enc.uint(2n)], { account: alice.w.account }),
      env.vault,
      "OnlyVault",
    );
  });

  it("a stolen cosigner wallet cannot spend armed credits once the owner proposes a new cosigner", async () => {
    // Regression for the former PoC: credits earned with LMS signatures were spendable with
    // the cosigner key alone, even after the owner LMS-proposed a new cosigner.
    const { env, genesis, g, alice } = await setup();
    const ids = await mintGenesis(env, genesis, alice, 10n);
    for (const id of ids) assert.equal((await burn(env, alice, g, id)).err, null);
    assert.equal(await arm(env, alice, 10n), null);

    // Alice notices the wallet leak and LMS-signs a move to a fresh cosigner: armed credits drop back.
    const fresh = env.wallets[3]!;
    assert.equal((await exec(env, alice, OpType.SetCosigner, enc.address(fresh.account.address))).err, null);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 10n);

    // The thief (old cosigner wallet, no LMS key) tries to launch before the fresh wallet accepts.
    const f = factoryX(env);
    await expectErr(f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null }), "NotEnoughCredits");
    assert.equal(await env.vault.read.launchCredits([alice.id]), 10n);

    // The fresh wallet accepts; Alice arms again and launches from it.
    await env.vault.write.acceptCosigner([alice.id], { account: fresh.account });
    const acct = await env.vault.read.getAccount([alice.id]);
    const data = enc.uint(10n);
    const sig = signOp(alice.main, env.vault.address, alice.id, BigInt(acct.keyEpoch), Number(acct.nextLeaf), OpType.ArmLaunch, data, DL);
    await env.vault.write.execute([alice.id, OpType.ArmLaunch, data, DL, sig], { account: fresh.account });
    await f.write.createCollection([cfg(alice.id)], { account: fresh.account, chain: null });
    assert.equal(await env.vault.read.launchCredits([alice.id]), 0n);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
  });

  it("starting a recovery disarms credits", async () => {
    const { env, genesis, g, alice } = await setup();
    const ids = await mintGenesis(env, genesis, alice, 10n);
    for (const id of ids) await burn(env, alice, g, id);
    assert.equal(await arm(env, alice, 10n), null);
    const newMain = key("btl-alice-recovered");
    const fresh = env.wallets[3]!;
    const acct = await env.vault.read.getAccount([alice.id]);
    await env.vault.write.startRecovery([
      alice.id,
      fresh.account.address,
      pubHex(newMain),
      keyPop(newMain, env.vault.address, alice.id, OpType.StartRecovery),
      DL,
      signOp(alice.rec, env.vault.address, alice.id, BigInt(acct.keyEpoch), Number(acct.recoveryNextLeaf), OpType.StartRecovery, enc.recovery(fresh.account.address, pubHex(newMain)), DL),
    ]);
    assert.equal(await env.vault.read.launchArmed([alice.id]), 0n);
    assert.equal(await env.vault.read.launchCredits([alice.id]), 10n);
    // The current wallet alone cannot launch with them during the recovery delay.
    const f = factoryX(env);
    await expectErr(f.write.createCollection([cfg(alice.id)], { account: alice.w.account, chain: null }), "NotEnoughCredits");
  });
});
