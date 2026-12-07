/**
 * Treasury hand-off: the owner signs SetCosigner(owner) for account 1 with leaf 0 of the
 * treasury main key when the keys are made (Treasury keys page), the deployer creates and
 * seals Genesis as cosigner of account 1, then submits the signed hand-off, and the owner
 * accepts. Afterwards only the owner (with the key) controls account 1.
 *
 * Keys are made like app/src/lib/treasury.ts does: a random 32-byte master, buildTree for
 * (Main/Recovery, chain, predicted vault, epoch 0). The checks are the ones deploy.ts runs
 * (scripts/treasury-handoff.ts).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { encodeAbiParameters, getAddress, getContractAddress, parseEther, toHex, type Address, type Hex } from "viem";
import {
  KeyPurpose,
  OpType,
  buildTree,
  opDigest,
  treasuryHandoffContext,
  treasuryHandoffDigest,
  verifyTreasuryHandoff,
} from "@qwaddle/pq-signer";
import { PROTOCOL_PAYOUT, installArbSys, opError } from "../testkit/qwaddle.js";
import {
  HANDOFF_KIND,
  HANDOFF_RESUME_MARGIN,
  checkHandoffVsNewAdmin,
  handoffExecuteArgs,
  handoffNextSteps,
  handoffState,
  openLaunchesOnce,
  proposeAdmin,
  handoffFromEnv,
  parseHandoffFile,
  sendHandoff,
  verifyHandoff,
  type HandoffFile,
} from "../scripts/treasury-handoff.js";

const DAY = 86_400n;

/** What the Treasury keys page produces: both public keys, the hand-off and the main tree. */
function makeTreasury(chainId: bigint, vault: Address, owner: Address, deadline: bigint) {
  const mainMaster = randomBytes(32);
  const recMaster = randomBytes(32);
  const main = buildTree(mainMaster, KeyPurpose.Main, chainId, vault, 0n);
  const rec = buildTree(recMaster, KeyPurpose.Recovery, chainId, vault, 0n);
  mainMaster.fill(0);
  recMaster.fill(0);
  const sig = main.sign(0, treasuryHandoffDigest({ chainId, vault, cosigner: owner, deadline }));
  const file: HandoffFile = {
    kind: HANDOFF_KIND,
    v: 1,
    chainId: Number(chainId),
    vault,
    mainPub: toHex(main.publicKey()),
    recoveryPub: toHex(rec.publicKey()),
    cosigner: owner,
    deadline: Number(deadline),
    sig: toHex(sig),
  };
  return { main, rec, file };
}

const asHandoff = (f: HandoffFile) => parseHandoffFile(JSON.stringify(f));

async function setup() {
  const conn = await network.create();
  const { viem, networkHelpers } = conn;
  const publicClient = await viem.getPublicClient();
  const [deployer, owner, stranger] = await viem.getWalletClients();
  await installArbSys(conn);
  const chainId = BigInt(await publicClient.getChainId());
  const nonce = await publicClient.getTransactionCount({ address: deployer!.account.address });
  const predicted = getContractAddress({ from: deployer!.account.address, nonce: BigInt(nonce + 2) });
  const now = (await publicClient.getBlock()).timestamp;
  const deadline = now + 7n * DAY;
  const t = makeTreasury(chainId, predicted, getAddress(owner!.account.address), deadline);
  return { conn, viem, networkHelpers, publicClient, deployer: deployer!, owner: owner!, stranger: stranger!, chainId, predicted, now, deadline, ...t };
}
type Env = Awaited<ReturnType<typeof setup>>;

/** Deploy steps of scripts/deploy.ts: renderer, factory, vault (deployer = cosigner of account 1), Genesis. */
async function deployLikeScript(e: Env) {
  const renderer = await e.viem.deployContract("QwaddleRenderer");
  const factory = await e.viem.deployContract("QwaddleFactory", [e.predicted, renderer.address, PROTOCOL_PAYOUT]);
  const vault = await e.viem.deployContract("QwaddleVault", [
    factory.address,
    100n,
    250n,
    parseEther("5"),
    parseEther("100"),
    3n * DAY,
    e.deployer.account.address,
    e.file.mainPub as Hex,
    e.file.recoveryPub as Hex,
  ]);
  assert.equal(vault.address.toLowerCase(), e.predicted.toLowerCase());

  // Genesis from brand/genesis/traits.json, created by the deployer for account 1, then sealed.
  const genesis = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "brand", "genesis", "traits.json"), "utf8")) as {
    name: string;
    symbol: string;
    description: string;
    palette: string[];
    categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
  };
  await factory.write.createCollection([
    {
      name: genesis.name,
      symbol: genesis.symbol,
      description: genesis.description,
      baseURI: "",
      maxSupply: 3333n,
      price: parseEther("0.001"),
      maxPerWallet: 3n,
      startTime: 0n,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: 1n,
    },
  ]);
  const [gAddr] = await factory.read.collections([0n, 1n]);
  const col = await e.viem.getContractAt("QwaddleCollection", gAddr!);
  // Genesis revenue goes to the owner's wallet (PROTOCOL_PAYOUT), set while the deployer is still cosigner.
  await vault.write.setCollectionPayout([gAddr!, PROTOCOL_PAYOUT]);
  await col.write.setPalette([("0x" + genesis.palette.map((h) => h.slice(1)).join("")) as Hex]);
  for (const [c, cat] of genesis.categories.entries()) {
    await col.write.addCategory([cat.name]);
    for (let i = 0; i < cat.traits.length; i += 6) {
      const b = cat.traits.slice(i, i + 6);
      await col.write.addTraits([BigInt(c), b.map((x) => x.name), b.map((x) => x.weight), b.map((x) => ("0x" + x.rle.replace(/^0x/, "")) as Hex)]);
    }
  }
  await col.write.seal();
  return { factory, vault, col };
}

function offlineWant(e: Env, over: Partial<Parameters<typeof verifyHandoff>[1]> = {}) {
  return {
    chainId: e.chainId,
    vault: e.predicted,
    mainPub: e.file.mainPub as Hex,
    recoveryPub: e.file.recoveryPub as Hex,
    deployer: getAddress(e.deployer.account.address),
    now: e.now,
    ...over,
  };
}

describe("Treasury hand-off", () => {
  it("digest matches QwaddleVault.opDigest and the signature verifies off-chain", async () => {
    const e = await setup();
    const { vault } = await deployLikeScript(e);
    const h = asHandoff(e.file);
    const onchain = await vault.read.opDigest([1n, 0, 0, OpType.SetCosigner, e.deadline, handoffExecuteArgs(h)[2]]);
    assert.equal(onchain, toHex(treasuryHandoffDigest({ chainId: e.chainId, vault: vault.address, cosigner: h.cosigner, deadline: e.deadline })));
    assert.equal(handoffExecuteArgs(h)[2], encodeAbiParameters([{ type: "address" }], [h.cosigner]).toLowerCase());
    assert.ok(verifyTreasuryHandoff(e.main.publicKey(), { chainId: e.chainId, vault: vault.address, cosigner: h.cosigner, deadline: e.deadline }, Buffer.from(h.sig.slice(2), "hex")));
    verifyHandoff(h, offlineWant(e)); // does not throw
  });

  it("full flow: Genesis official and sealed, hand-off, owner accepts and withdraws, deployer locked out", async () => {
    const e = await setup();
    const h = asHandoff(e.file);
    verifyHandoff(h, offlineWant(e));
    const { factory, vault, col } = await deployLikeScript(e);
    assert.equal(await factory.read.isOfficial([col.address]), true);
    assert.equal(await col.read.sealed_(), true);
    assert.equal(await col.read.creatorAccountId(), 1n);
    assert.equal(getAddress(await vault.read.collectionPayout([col.address])), getAddress(PROTOCOL_PAYOUT));

    // Deployer sends the hand-off (same function as deploy.ts).
    const logs: string[] = [];
    await sendHandoff(e.publicClient, vault, getAddress(e.deployer.account.address), h, e.file.mainPub as Hex, (s) => logs.push(s));
    assert.equal(getAddress(await vault.read.pendingCosigner([1n])), getAddress(e.owner.account.address));
    assert.equal((await vault.read.getAccount([1n])).nextLeaf, 1);
    // Sending again is a no-op (already sent), never a second signature.
    assert.equal(await sendHandoff(e.publicClient, vault, getAddress(e.deployer.account.address), h, e.file.mainPub as Hex, (s) => logs.push(s)), null);

    // Nobody but the owner can accept.
    await assert.rejects(vault.write.acceptCosigner([1n], { account: e.deployer.account }), /NotCosigner/);
    await assert.rejects(vault.write.acceptCosigner([1n], { account: e.stranger.account }), /NotCosigner/);
    await vault.write.acceptCosigner([1n], { account: e.owner.account });
    assert.equal(getAddress(await vault.read.cosignerOf([1n])), getAddress(e.owner.account.address));
    assert.equal(await vault.read.pendingCosigner([1n]), "0x0000000000000000000000000000000000000000");

    // After the hand-off only the owner's wallet can change where Genesis revenue goes.
    await assert.rejects(vault.write.setCollectionPayout([col.address, e.deployer.account.address], { account: e.deployer.account }), /NotCosigner/);
    await vault.write.setCollectionPayout([col.address, e.owner.account.address], { account: e.owner.account });
    assert.equal(getAddress(await vault.read.collectionPayout([col.address])), getAddress(e.owner.account.address));

    // Account 1 receives no revenue any more; it can still hold ETH deposited to it.
    await vault.write.depositETH([1n], { value: parseEther("1"), account: e.stranger.account });

    // The deployer can no longer do anything for account 1.
    const toDeployer = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [e.deployer.account.address, parseEther("1")]);
    const leaf = 17; // the app skips 16 leaves past its record of leaf 0
    const sigFor = (data: Hex, l: number) =>
      toHex(e.main.sign(l, opDigest({ chainId: e.chainId, vault: vault.address, accountId: 1n, keyEpoch: 0n, leaf: l, opType: OpType.WithdrawEth, deadline: e.deadline, opData: Buffer.from(data.slice(2), "hex") })));
    await assert.rejects(
      vault.write.execute([1n, OpType.WithdrawEth, toDeployer, e.deadline, sigFor(toDeployer, leaf)], { account: e.deployer.account }),
      /NotCosigner/,
    );
    await assert.rejects(vault.write.execute(handoffExecuteArgs(h), { account: e.deployer.account }), /NotCosigner/);
    await assert.rejects(
      factory.write.createCollection([
        { name: "Fake", symbol: "FAKE", description: "x", baseURI: "", maxSupply: 1n, price: 0n, maxPerWallet: 1n, startTime: 0n, endTime: 0n, royaltyBps: 0, creatorAccountId: 1n },
      ]),
      /NotCreator/,
    );

    // The owner withdraws with the key.
    const toOwner = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [e.owner.account.address, parseEther("0.4")]);
    const before = await e.publicClient.getBalance({ address: e.owner.account.address });
    const hash = await vault.write.execute([1n, OpType.WithdrawEth, toOwner, e.deadline, sigFor(toOwner, leaf)], { account: e.owner.account });
    const receipt = await e.publicClient.waitForTransactionReceipt({ hash });
    assert.equal(opError(vault.abi, receipt), null);
    const after = await e.publicClient.getBalance({ address: e.owner.account.address });
    assert.ok(after > before + parseEther("0.39"), "owner received the withdrawal");
    assert.equal((await vault.read.getAccount([1n])).balance, parseEther("0.6"));
  });

  it("deploy-script checks refuse a hand-off for another vault, chain, owner, leaf or key", async () => {
    const e = await setup();
    const h = asHandoff(e.file);
    const otherVault = getAddress("0x" + "11".repeat(20));

    // File says another vault / chain / keys than the deployment.
    assert.throws(() => verifyHandoff(h, offlineWant(e, { vault: otherVault })), /hand-off is for vault/);
    assert.throws(() => verifyHandoff(h, offlineWant(e, { chainId: 4663n })), /hand-off is for chain/);
    assert.throws(() => verifyHandoff(h, offlineWant(e, { mainPub: e.file.recoveryPub as Hex })), /mainPub differs/);
    // Signature made for another vault or chain, with a file edited to match the deployment.
    for (const [chain, vault] of [
      [e.chainId, otherVault],
      [4663n, e.predicted],
    ] as const) {
      const sig = toHex(e.main.sign(0, treasuryHandoffDigest({ chainId: chain, vault, cosigner: h.cosigner, deadline: e.deadline })));
      assert.throws(() => verifyHandoff({ ...h, sig }, offlineWant(e)), /does not verify/);
    }
    // File edited to another owner wallet.
    assert.throws(() => verifyHandoff({ ...h, cosigner: getAddress(e.stranger.account.address) }, offlineWant(e)), /does not verify/);
    // Deadline edited.
    assert.throws(() => verifyHandoff({ ...h, deadline: h.deadline + 1n }, offlineWant(e)), /does not verify/);
    // Signed with leaf 1 instead of 0 (valid signature, wrong leaf).
    const leaf1 = toHex(e.main.sign(1, opDigest({ ...treasuryHandoffContext({ chainId: e.chainId, vault: e.predicted, cosigner: h.cosigner, deadline: e.deadline }), leaf: 1 })));
    assert.throws(() => verifyHandoff({ ...h, sig: leaf1 }, offlineWant(e)), /one-time key #1/);
    // Signed by the recovery key.
    const byRec = toHex(e.rec.sign(0, treasuryHandoffDigest({ chainId: e.chainId, vault: e.predicted, cosigner: h.cosigner, deadline: e.deadline })));
    assert.throws(() => verifyHandoff({ ...h, sig: byRec }, offlineWant(e)), /does not verify/);
    // Deadline too close (less than 2 h left) or the deployer as target.
    assert.throws(() => verifyHandoff(h, offlineWant(e, { now: e.deadline - 3600n })), /less than 120 minutes/);
    assert.throws(() => verifyHandoff(h, offlineWant(e, { deployer: h.cosigner })), /deployer itself/);
    // Malformed file.
    assert.throws(() => parseHandoffFile(JSON.stringify({ ...e.file, kind: "x" })), /not a Qwaddle treasury hand-off/);
    assert.throws(() => parseHandoffFile(JSON.stringify({ ...e.file, sig: e.file.sig.slice(0, -2) })), /2508 bytes/);
  });

  it("env input: file or the three lines, not both, not partial", () => {
    const f = makeTreasury(31337n, getAddress("0x" + "22".repeat(20)), getAddress("0x" + "33".repeat(20)), 2_000_000_000n).file;
    const dir = mkdtempSync(join(tmpdir(), "handoff-"));
    try {
      const path = join(dir, "h.json");
      writeFileSync(path, JSON.stringify(f));
      assert.equal(handoffFromEnv({}), undefined);
      const fromFile = handoffFromEnv({ TREASURY_HANDOFF_FILE: path })!;
      assert.equal(fromFile.cosigner, f.cosigner);
      const lines = { TREASURY_HANDOFF_COSIGNER: f.cosigner, TREASURY_HANDOFF_DEADLINE: String(f.deadline), TREASURY_HANDOFF_SIG: f.sig };
      const fromLines = handoffFromEnv(lines)!;
      assert.equal(fromLines.sig, fromFile.sig);
      assert.equal(fromLines.file, undefined);
      assert.throws(() => handoffFromEnv({ ...lines, TREASURY_HANDOFF_FILE: path }), /not both/);
      assert.throws(() => handoffFromEnv({ TREASURY_HANDOFF_COSIGNER: f.cosigner }), /must all be set/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("on-chain: tampered or foreign hand-offs revert with BadSignature, expired ones with Expired", async () => {
    const e = await setup();
    const { vault } = await deployLikeScript(e);
    const h = asHandoff(e.file);
    const from = { account: e.deployer.account };
    // Another owner in opData.
    await assert.rejects(vault.write.execute(handoffExecuteArgs({ ...h, cosigner: getAddress(e.stranger.account.address) }), from), /BadSignature/);
    // Signed for another vault or chain.
    for (const [chain, v] of [
      [e.chainId, getAddress("0x" + "11".repeat(20))],
      [4663n, vault.address],
    ] as const) {
      const sig = toHex(e.main.sign(0, treasuryHandoffDigest({ chainId: chain, vault: v, cosigner: h.cosigner, deadline: e.deadline })));
      await assert.rejects(vault.write.execute(handoffExecuteArgs({ ...h, sig }), from), /BadSignature/);
    }
    // Signed by another key (a different treasury).
    const other = makeTreasury(e.chainId, vault.address, h.cosigner, e.deadline);
    await assert.rejects(vault.write.execute(handoffExecuteArgs(asHandoff(other.file)), from), /BadSignature/);
    // Only the cosigner can submit it.
    await assert.rejects(vault.write.execute(handoffExecuteArgs(h), { account: e.owner.account }), /NotCosigner/);
    // Nothing above spent a leaf.
    assert.equal((await vault.read.getAccount([1n])).nextLeaf, 0);
    // After the deadline it is refused.
    await e.networkHelpers.time.increaseTo(e.deadline + 1n);
    await assert.rejects(vault.write.execute(handoffExecuteArgs(h), from), /Expired/);
    // sendHandoff refuses before sending when the deadline is too close.
    await assert.rejects(sendHandoff(e.publicClient, vault, getAddress(e.deployer.account.address), h, e.file.mainPub as Hex, () => undefined), /less than 10 minutes/);
  });

  it("sendHandoff refuses when leaf 0 of account 1 was already used", async () => {
    const e = await setup();
    const { vault } = await deployLikeScript(e);
    const h = asHandoff(e.file);
    // Another op signed with leaf 0 reached the chain first (a cancel-recovery whose body fails: the leaf is spent anyway).
    const data = "0x" as Hex;
    const sig = toHex(e.main.sign(0, opDigest({ chainId: e.chainId, vault: vault.address, accountId: 1n, keyEpoch: 0n, leaf: 0, opType: OpType.CancelRecovery, deadline: e.deadline, opData: new Uint8Array() })));
    await vault.write.execute([1n, OpType.CancelRecovery, data, e.deadline, sig]);
    assert.equal((await vault.read.getAccount([1n])).nextLeaf, 1);
    await assert.rejects(sendHandoff(e.publicClient, vault, getAddress(e.deployer.account.address), h, e.file.mainPub as Hex, () => undefined), /already used one-time key #0/);
  });

  it("NEW_ADMIN must match the hand-off wallet on mainnet (override only on purpose)", () => {
    const owner = getAddress("0x" + "33".repeat(20));
    const other = getAddress("0x" + "44".repeat(20));
    const h = { cosigner: owner, deadline: 2_000_000_000n, sig: "0x" as Hex };
    assert.equal(checkHandoffVsNewAdmin(h, undefined, true, false), null);
    assert.equal(checkHandoffVsNewAdmin(h, owner, true, false), null);
    assert.throws(() => checkHandoffVsNewAdmin(h, other, true, false), /NEW_ADMIN is 0x4444.*Nothing was sent/);
    assert.match(checkHandoffVsNewAdmin(h, other, true, true)!, /^WARNING/);
    assert.match(checkHandoffVsNewAdmin(h, other, false, false)!, /^WARNING/);
  });

  it("finish steps are idempotent: hand-off state, admin proposal, open launches, next steps", async () => {
    const e = await setup();
    const { factory, vault } = await deployLikeScript(e);
    const h = asHandoff(e.file);
    const me = getAddress(e.deployer.account.address);
    const owner = getAddress(e.owner.account.address);
    const quiet = () => undefined;

    assert.equal(await handoffState(vault, owner), "unsent");
    let steps = (await handoffNextSteps(vault, factory, h, null)).join("\n");
    assert.match(steps, /NOT SENT/);
    assert.match(steps, /no admin transfer is pending/);

    const r = await sendHandoff(e.publicClient, vault, me, h, e.file.mainPub as Hex, quiet);
    assert.equal(await handoffState(vault, owner), "sent");

    // Admin: proposed once, a rerun sends nothing; status is checked.
    const first = await proposeAdmin(e.publicClient, factory, me, owner, quiet);
    assert.equal(first.state, "pending");
    assert.ok(first.receipt);
    const again = await proposeAdmin(e.publicClient, factory, me, owner, quiet);
    assert.equal(again.receipt, null);

    steps = (await handoffNextSteps(vault, factory, h, r!.transactionHash)).join("\n");
    assert.match(steps, new RegExp(r!.transactionHash));
    assert.match(steps, /Accept treasury control/);
    assert.match(steps, /2\. Then press "Accept admin role"/);
    assert.match(steps, /cannot cancel a recovery/);

    // Launches: opened once, then skipped.
    assert.ok(await openLaunchesOnce(e.publicClient, factory, me, quiet));
    assert.equal(await openLaunchesOnce(e.publicClient, factory, me, quiet), null);

    // The owner accepts both; afterwards the finish steps report done and send nothing.
    await vault.write.acceptCosigner([1n], { account: e.owner.account });
    await factory.write.acceptAdmin({ account: e.owner.account });
    assert.equal(await handoffState(vault, owner), "accepted");
    assert.equal((await proposeAdmin(e.publicClient, factory, me, owner, quiet)).state, "admin");
    steps = (await handoffNextSteps(vault, factory, h, null)).join("\n");
    assert.match(steps, /already the cosigner of account 1/);
    assert.match(steps, /already factory admin/);
    // A deployer that is no longer admin cannot propose anyone else.
    await assert.rejects(proposeAdmin(e.publicClient, factory, me, getAddress(e.stranger.account.address), quiet), /not the deployer/);
  });

  it("resume margin: an unsent hand-off may be closer than 2 h but not closer than 30 min", async () => {
    const e = await setup();
    const h = asHandoff(e.file);
    const want = offlineWant(e, { now: e.deadline - 3600n, minMargin: HANDOFF_RESUME_MARGIN });
    verifyHandoff(h, want); // 1 h left: fine for a resume
    assert.throws(() => verifyHandoff(h, { ...want, now: e.deadline - 600n }), /less than 30 minutes away/);
    assert.throws(() => verifyHandoff(h, offlineWant(e, { now: e.deadline - 3600n })), /less than 120 minutes away/);
  });
});
