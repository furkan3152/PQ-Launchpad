/**
 * Attack scenarios against QwaddleVault. Every scenario uses real LMS trees from
 * @qwaddle/pq-signer and the real on-chain verifier; nothing is mocked.
 *
 * The vault is deployed with the production parameters from scripts/deploy.ts
 * (5 ETH per-account cap, 100 ETH TVL cap, 3 day recovery delay), except for the TVL
 * scenario, which uses small caps so the cap can be reached with two accounts.
 *
 * Section 6 also covers two issues fixed in the v2 vault: proofs of possession now name
 * both keys of a new account (or the account and purpose of an added key), and keys are
 * registered by I and T together.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { encodeFunctionData, getContractAddress, parseEther, toFunctionSelector, toHex, type Hex } from "viem";
import { KeyPurpose, OpType, QWADDLE_SIG_LENGTH, opDigest, type LmsPrivateKey } from "@qwaddle/pq-signer";

import { CHAIN_ID, DL, PROTOCOL_PAYOUT, enc, key, keyPop, openPop, openPops, opError, pubHex, treasuryKey } from "../testkit/qwaddle.js";

const ACCOUNT_CAP = parseEther("5");
const TVL_CAP = parseEther("100");
const RECOVERY_DELAY = 3n * 86_400n;

// Signature layout for LMS_SHA256_M32_H10 / LMOTS_SHA256_N32_W4 (RFC 8554 section 5.4).
const P = 67;
const OFF_OTS_TYPE = 4;
const OFF_C = 8;
const OFF_Y = 40;
const OFF_LMS_TYPE = OFF_Y + 32 * P; // 2184
const OFF_PATH = OFF_LMS_TYPE + 4; // 2188
const H = 10;

const REENTRANT_SELECTOR = toFunctionSelector("ReentrancyGuardReentrantCall()");

// ------------------------------------------------------------------ deployment

type Conn = Awaited<ReturnType<typeof network.create>>;

async function deployStack(conn: Conn, caps = { account: ACCOUNT_CAP, tvl: TVL_CAP }) {
  const { viem } = conn;
  const publicClient = await viem.getPublicClient();
  const [deployer] = await viem.getWalletClients();
  const nonce = await publicClient.getTransactionCount({ address: deployer!.account.address });
  const predicted = getContractAddress({ from: deployer!.account.address, nonce: BigInt(nonce + 2) });
  const renderer = await viem.deployContract("QwaddleRenderer");
  const factory = await viem.deployContract("QwaddleFactory", [predicted, renderer.address, PROTOCOL_PAYOUT]);
  const vault = await viem.deployContract("QwaddleVault", [
    factory.address,
    100n,
    250n,
    caps.account,
    caps.tvl,
    RECOVERY_DELAY,
    deployer!.account.address,
    pubHex(treasuryKey(predicted)),
    pubHex(treasuryKey(predicted, KeyPurpose.Recovery)),
  ]);
  assert.equal(vault.address.toLowerCase(), predicted.toLowerCase());
  await factory.write.openLaunches();
  // Burn-to-launch is covered in BurnToLaunch.ts; here any account may launch.
  await vault.write.setLaunchBurnCost([0n]);
  return { factory, vault };
}

async function deploySecure(caps?: { account: bigint; tvl: bigint }) {
  const conn = await network.create();
  const stack = await deployStack(conn, caps);
  const publicClient = await conn.viem.getPublicClient();
  const wallets = await conn.viem.getWalletClients();
  return { ...conn, ...stack, publicClient, wallets };
}

type Env = Awaited<ReturnType<typeof deploySecure>>;
type Wallet = Env["wallets"][number];
type Vault = Env["vault"];

interface Acct {
  id: bigint;
  w: Wallet;
  main: LmsPrivateKey;
  rec: LmsPrivateKey;
}

// --------------------------------------------------------------------- helpers

const bytes = (h: Hex) => Buffer.from(h.slice(2), "hex");
const hex = (b: Uint8Array) => toHex(b);

async function openAcct(env: Env, wIndex: number, label: string, vault: Vault = env.vault): Promise<Acct> {
  const w = env.wallets[wIndex]!;
  const main = key(label);
  const rec = key(label, KeyPurpose.Recovery);
  await vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, vault.address, w.account.address)], {
    account: w.account,
  });
  return { id: await vault.read.accountCount(), w, main, rec };
}

interface SignOpts {
  k?: LmsPrivateKey;
  leaf?: number;
  epoch?: bigint;
  accountId?: bigint;
  chainId?: bigint;
  vault?: Hex;
  /** Leaf the LMS tree actually signs with, when it differs from the leaf in the digest. */
  signLeaf?: number;
  deadline?: bigint;
}

/** Signs an op for `a`, reading the next leaf and key epoch from chain unless overridden. */
async function signFor(env: Env, a: Acct, op: number, data: Hex, o: SignOpts = {}): Promise<Hex> {
  const vault = o.vault ?? env.vault.address;
  const acct = await env.vault.read.getAccount([a.id]);
  const leaf = o.leaf ?? acct.nextLeaf;
  const digest = opDigest({
    chainId: o.chainId ?? CHAIN_ID,
    vault,
    accountId: o.accountId ?? a.id,
    keyEpoch: o.epoch ?? BigInt(acct.keyEpoch),
    leaf,
    opType: op as OpType,
    deadline: o.deadline ?? DL,
    opData: bytes(data),
  });
  return hex((o.k ?? a.main).sign(o.signLeaf ?? leaf, digest));
}

/** Signs and sends an op; throws "op N failed: <Error>" when the op body reverted (its leaf is spent anyway). */
async function exec(env: Env, a: Acct, op: number, data: Hex, o: SignOpts & { from?: Wallet } = {}) {
  const sig = await signFor(env, a, op, data, o);
  const hash = await env.vault.write.execute([a.id, op, data, o.deadline ?? DL, sig], { account: (o.from ?? a.w).account });
  const err = opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash }));
  if (err) throw new Error(`op ${op} failed: ${err}`);
  return sig;
}

/** Returns a copy of `sig` with `f` applied to its bytes. */
function mutate(sig: Hex, f: (b: Buffer) => unknown): Hex {
  const b = Buffer.from(bytes(sig));
  f(b);
  return hex(b);
}

const setU32 = (b: Buffer, off: number, v: number): void => {
  b.writeUInt32BE(v >>> 0, off);
};

/** 2508 random bytes with a chosen leaf index and the correct type codes. */
function structuredRandomSig(leaf: number): Hex {
  const b = randomBytes(QWADDLE_SIG_LENGTH);
  setU32(b, 0, leaf);
  setU32(b, OFF_OTS_TYPE, 3);
  setU32(b, OFF_LMS_TYPE, 6);
  return hex(b);
}

async function createCollection(env: Env, creator: Acct, price = 0n) {
  await env.factory.write.createCollection(
    [
      {
        name: "Security Test",
        symbol: "SEC",
        description: "scenario collection",
        baseURI: "ipfs://sec/",
        maxSupply: 1000n,
        price,
        maxPerWallet: 1000n,
        startTime: 0n,
        endTime: 0n,
        royaltyBps: 500,
        creatorAccountId: creator.id,
      },
    ],
    { account: creator.w.account },
  );
  const [addr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
  return env.viem.getContractAt("QwaddleCollection", addr!);
}

async function checkAccounting(env: Env) {
  const total = await env.vault.read.totalBalances();
  const n = await env.vault.read.accountCount();
  let sum = 0n;
  for (let i = 1n; i <= n; i++) sum += (await env.vault.read.getAccount([i])).balance;
  assert.equal(sum, total, "sum of balances == totalBalances");
  assert.equal(await env.publicClient.getBalance({ address: env.vault.address }), total, "ETH held == totalBalances");
}

/** Everything an attacker could change about one account. */
async function snapshot(env: Env, a: Acct, nfts: { col: Hex; id: bigint }[] = []) {
  return {
    account: await env.vault.read.getAccount([a.id]),
    recovery: await env.vault.read.getRecovery([a.id]),
    holdings: await env.vault.read.holdingsOf([a.id]),
    owners: await Promise.all(nfts.map((n) => env.vault.read.ownerAccount([n.col, n.id]))),
    vaultEth: await env.publicClient.getBalance({ address: env.vault.address }),
  };
}

/**
 * Expects `name`: either the call reverts with it, or it is an execute() whose op body
 * reverted with it (reported by OpFailed; the leaf is spent).
 */
async function expectError(env: Env, p: Promise<unknown>, name: string) {
  let r: unknown;
  try {
    r = await p;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (new RegExp(`\\b${name}\\b`).test(msg)) return;
    throw new Error(`expected ${name}, got: ${msg.split("\n").slice(0, 4).join(" | ")}`);
  }
  if (typeof r === "string" && /^0x[0-9a-fA-F]{64}$/.test(r)) {
    const err = opError(env.vault.abi, await env.publicClient.waitForTransactionReceipt({ hash: r as Hex }));
    if (err === name) return;
    throw new Error(`expected ${name}, op error: ${err}`);
  }
  throw new Error(`expected ${name}, but the call succeeded`);
}

/** A typical victim: holds 3 ETH and two NFTs, one of them listed. */
async function victimSetup(env: Env) {
  const creator = await openAcct(env, 1, "sec-creator");
  const victim = await openAcct(env, 2, "sec-victim");
  const thief = await openAcct(env, 3, "sec-thief");
  const col = await createCollection(env, creator);
  await col.write.mint([2n, victim.id], { account: victim.w.account });
  await env.vault.write.depositETH([victim.id], { value: parseEther("3"), account: victim.w.account });
  const listSig = await exec(env, victim, OpType.List, enc.list(col.address, 2n, parseEther("1")));
  const listingId = await env.vault.read.listingCount();
  const nfts = [
    { col: col.address, id: 1n },
    { col: col.address, id: 2n },
  ];
  return { creator, victim, thief, col, listingId, listSig, nfts };
}

// ===================================================================== scenarios

describe("Security scenarios", () => {
  describe("1. thief holds only the cosigner ECDSA key", () => {
    it("cannot run any execute op with forged, random, empty, truncated or foreign signatures", async () => {
      const env = await deploySecure();
      const { victim, thief, col, listingId, listSig, nfts } = await victimSetup(env);
      const v = env.vault.address;
      const stolen = victim.w; // the thief signs transactions as the victim's cosigner
      const thiefAddr = thief.w.account.address;
      const thiefNewKey = key("sec-thief-next");
      const before = await snapshot(env, victim, nfts);
      const next = before.account.nextLeaf;
      assert.equal(next, 2);

      const ops: [number, Hex][] = [
        [OpType.WithdrawEth, enc.withdraw(thiefAddr, parseEther("3"))],
        [OpType.UnvaultNft, enc.nft(col.address, 1n, thiefAddr)],
        [OpType.TransferNft, enc.transfer(col.address, 1n, thief.id)],
        [OpType.List, enc.list(col.address, 1n, 1n)],
        [OpType.Cancel, enc.uint(listingId)],
        // A PoP the thief can make himself: his own key, bound to the stolen cosigner.
        [OpType.RotateKey, enc.rotate(pubHex(thiefNewKey), keyPop(thiefNewKey, v, victim.id, OpType.RotateKey))],
        [OpType.SetCosigner, enc.address(thiefAddr)],
        [OpType.CancelRecovery, "0x"],
        // Op codes that execute() must never run.
        [0, "0x"],
        [OpType.Open, "0x"],
        [OpType.StartRecovery, enc.recovery(thiefAddr, pubHex(thiefNewKey))],
        [12, "0x"],
        [255, "0x"],
      ];

      // The victim's leaf-0 PoP and leaf-1 listing signature are public on chain.
      const victimPop = openPop(victim.main, victim.main, victim.rec, v, stolen.account.address);
      for (const [op, data] of ops) {
        const forged: [string, Hex, string][] = [
          ["random", structuredRandomSig(next), "BadSignature"],
          ["all-zero", mutate(hex(new Uint8Array(QWADDLE_SIG_LENGTH)), (b) => setU32(b, 0, next)), "BadSignature"],
          ["empty", "0x", "BadSignature"],
          ["3 bytes", "0x000002", "BadSignature"],
          ["truncated", structuredRandomSig(next).slice(0, -2) as Hex, "BadSignature"],
          [
            "thief's own LMS key over the victim digest",
            await signFor(env, victim, op, data, { k: thief.main }),
            "BadSignature",
          ],
          ["victim's public listing sig, leaf rewritten", mutate(listSig, (b) => setU32(b, 0, next)), "BadSignature"],
          ["victim's public listing sig as is", listSig, "BadLeaf"],
          ["victim's PoP sig", victimPop, "BadLeaf"],
        ];
        for (const [label, sig, err] of forged) {
          if (!/empty|bytes|truncated/.test(label)) assert.equal(bytes(sig).length, QWADDLE_SIG_LENGTH, label);
          await expectError(
            env,
            env.vault.write.execute([victim.id, op, data, DL, sig], { account: stolen.account }),
            err,
          ).catch((e) => {
            throw new Error(`op ${op} / ${label}: ${(e as Error).message}`);
          });
        }
      }
      assert.deepEqual(await snapshot(env, victim, nfts), before);
      assert.equal(await env.vault.read.isListingValid([listingId]), true);
      await checkAccounting(env);
    });

    it("cannot drain the treasury (leaf 0 still open) with forged signatures", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const buyer = await openAcct(env, 2, "sec-victim");
      const col = await createCollection(env, creator, parseEther("1"));
      await col.write.mint([1n, buyer.id], { value: parseEther("1"), account: buyer.w.account });
      // Mint revenue no longer reaches account 1 (direct payouts); give it a balance to attack.
      assert.equal((await env.vault.read.getAccount([1n])).balance, 0n);
      await env.vault.write.depositETH([1n], { value: parseEther("1"), account: buyer.w.account });
      const treasury = await env.vault.read.getAccount([1n]);
      assert.equal(treasury.nextLeaf, 0);
      assert.ok(treasury.balance > 0n);
      const deployer = env.wallets[0]!;
      const data = enc.withdraw(env.wallets[9]!.account.address, treasury.balance);
      for (const sig of [structuredRandomSig(0), structuredRandomSig(1), "0x" as Hex]) {
        await expectError(env, env.vault.write.execute([1n, OpType.WithdrawEth, data, DL, sig], { account: deployer.account }), "BadSignature");
      }
      assert.deepEqual(await env.vault.read.getAccount([1n]), treasury);
    });

    it("cannot start, cancel or finalize a recovery without the recovery key", async () => {
      const env = await deploySecure();
      const { victim, thief, listSig } = await victimSetup(env);
      const v = env.vault.address;
      const thiefAddr = thief.w.account.address;
      const newMain = key("sec-thief-next");
      const newPub = pubHex(newMain);
      const newPop = keyPop(newMain, v, victim.id, OpType.StartRecovery);
      const data = enc.recovery(thiefAddr, newPub);
      const forged: [Hex, string][] = [
        [structuredRandomSig(1), "BadSignature"],
        [await signFor(env, victim, OpType.StartRecovery, data, { k: thief.rec, leaf: 1 }), "BadSignature"],
        // Main-key signatures (public on chain) over the recovery digest are not accepted.
        [mutate(listSig, (b) => setU32(b, 0, 1)), "BadSignature"],
        [openPop(victim.rec, victim.main, victim.rec, v, victim.w.account.address), "BadLeaf"],
        ["0x", "BadSignature"],
      ];
      for (const from of [victim.w, thief.w]) {
        for (const [sig, err] of forged) {
          await expectError(
            env,
            env.vault.write.startRecovery([victim.id, thiefAddr, newPub, newPop, DL, sig], { account: from.account }),
            err,
          );
        }
      }
      assert.equal((await env.vault.read.getRecovery([victim.id])).readyAt, 0n);
      await expectError(env, env.vault.write.finalizeRecovery([victim.id], { account: victim.w.account }), "NoRecovery");
      assert.equal((await env.vault.read.getAccount([victim.id])).recoveryNextLeaf, 1);
    });
  });

  describe("2. thief holds only the LMS main master secret", () => {
    it("signs valid ops for every op type but cannot send them from any other wallet or contract", async () => {
      const env = await deploySecure();
      const { victim, thief, col, listingId, nfts } = await victimSetup(env);
      const v = env.vault.address;
      const thiefAddr = thief.w.account.address;
      const relay = await env.viem.deployContract("HostileReceiver");
      const nextKey = key("sec-victim", KeyPurpose.Main, 1n);
      const before = await snapshot(env, victim, nfts);

      const ops: [number, Hex][] = [
        [OpType.WithdrawEth, enc.withdraw(thiefAddr, parseEther("3"))],
        [OpType.UnvaultNft, enc.nft(col.address, 1n, thiefAddr)],
        [OpType.TransferNft, enc.transfer(col.address, 1n, thief.id)],
        [OpType.List, enc.list(col.address, 1n, 1n)],
        [OpType.Cancel, enc.uint(listingId)],
        [OpType.RotateKey, enc.rotate(pubHex(nextKey), keyPop(nextKey, v, victim.id, OpType.RotateKey))],
        [OpType.SetCosigner, enc.address(thiefAddr)],
        [OpType.CancelRecovery, "0x"],
        [OpType.BurnNft, enc.burn(col.address, 1n)],
      ];
      for (const [op, data] of ops) {
        const sig = await signFor(env, victim, op, data); // fully valid LMS signature
        await expectError(env, env.vault.write.execute([victim.id, op, data, DL, sig], { account: thief.w.account }), "NotCosigner");
        const call = encodeFunctionData({ abi: env.vault.abi, functionName: "execute", args: [victim.id, op, data, DL, sig] });
        await expectError(env, relay.write.forward([v, call], { account: thief.w.account }), "NotCosigner");
      }
      assert.deepEqual(await snapshot(env, victim, nfts), before);

      // The main key cannot stand in for the recovery key.
      const newMain = key("sec-thief-next");
      const recData = enc.recovery(thiefAddr, pubHex(newMain));
      await expectError(
        env,
        env.vault.write.startRecovery(
          [
            victim.id,
            thiefAddr,
            pubHex(newMain),
            keyPop(newMain, v, victim.id, OpType.StartRecovery),
            DL,
            await signFor(env, victim, OpType.StartRecovery, recData, { leaf: 1 }),
          ],
          { account: thief.w.account },
        ),
        "BadSignature",
      );
      // The thief cannot register the stolen key in an account of his own.
      await expectError(
        env,
        env.vault.write.openAccount(
          [pubHex(victim.main), pubHex(key("sec-thief-alt", KeyPurpose.Recovery)), ...openPops(victim.main, key("sec-thief-alt", KeyPurpose.Recovery), v, thiefAddr)],
          { account: thief.w.account },
        ),
        "KeyAlreadyUsed",
      );
      // The owner, who has both factors, is unaffected.
      await exec(env, victim, OpType.WithdrawEth, enc.withdraw(victim.w.account.address, parseEther("1")));
      await checkAccounting(env);
    });
  });

  describe("3. replay", () => {
    it("rejects a second submission of the same signed op", async () => {
      const env = await deploySecure();
      const { victim, creator, col } = await victimSetup(env);
      const data = enc.transfer(col.address, 1n, creator.id);
      const sig = await exec(env, victim, OpType.TransferNft, data);
      // The NFT came back; the old transfer signature must not move it again.
      await exec(env, creator, OpType.TransferNft, enc.transfer(col.address, 1n, victim.id));
      await expectError(env, env.vault.write.execute([victim.id, OpType.TransferNft, data, DL, sig], { account: victim.w.account }), "BadLeaf");
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), victim.id);
    });

    it("binds a signature to account, chain, vault, key epoch, op type and exact op data", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      const b = await openAcct(env, 4, "sec-bob"); // same cosigner wallet, so only the LMS check differs
      await env.vault.write.depositETH([a.id], { value: parseEther("2") });
      await env.vault.write.depositETH([b.id], { value: parseEther("2") });
      const to = a.w.account.address;
      const data = enc.withdraw(to, parseEther("1"));
      const send = (id: bigint, op: number, d: Hex, sig: Hex) =>
        env.vault.write.execute([id, op, d, DL, sig], { account: a.w.account });

      // A's signature on B; and A's key signing B's exact digest.
      const sigA = await signFor(env, a, OpType.WithdrawEth, data);
      await expectError(env, send(b.id, OpType.WithdrawEth, data, sigA), "BadSignature");
      await expectError(env, send(b.id, OpType.WithdrawEth, data, await signFor(env, a, OpType.WithdrawEth, data, { accountId: b.id })), "BadSignature");
      // Other chain, other vault address, other key epoch.
      await expectError(env, send(a.id, OpType.WithdrawEth, data, await signFor(env, a, OpType.WithdrawEth, data, { chainId: 1n })), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, data, await signFor(env, a, OpType.WithdrawEth, data, { chainId: 46630n })), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, data, await signFor(env, a, OpType.WithdrawEth, data, { vault: env.factory.address })), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, data, await signFor(env, a, OpType.WithdrawEth, data, { epoch: 1n })), "BadSignature");
      // Same signature under every other op type.
      for (const op of [OpType.UnvaultNft, OpType.TransferNft, OpType.List, OpType.Cancel, OpType.RotateKey, OpType.SetCosigner, OpType.CancelRecovery]) {
        await expectError(env, send(a.id, op, data, sigA), "BadSignature");
      }
      // Op data: other amount, other recipient, and the same values with trailing bytes
      // (abi.decode would accept them, the digest must not).
      await expectError(env, send(a.id, OpType.WithdrawEth, enc.withdraw(to, parseEther("2")), sigA), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, enc.withdraw(env.wallets[9]!.account.address, parseEther("1")), sigA), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, `${data}00` as Hex, sigA), "BadSignature");
      await expectError(env, send(a.id, OpType.WithdrawEth, `${data}${"00".repeat(32)}` as Hex, sigA), "BadSignature");

      // Nothing was consumed: the original signature still works exactly once.
      await send(a.id, OpType.WithdrawEth, data, sigA);
      await expectError(env, send(a.id, OpType.WithdrawEth, data, sigA), "BadLeaf");
      assert.equal((await env.vault.read.getAccount([b.id])).balance, parseEther("2"));
      await checkAccounting(env);
    });

    it("rejects a signature made for a second vault deployment that shares the same LMS key", async () => {
      const env = await deploySecure();
      const second = await deployStack(env);
      const a1 = await openAcct(env, 4, "sec-alice");
      const a2 = await openAcct(env, 4, "sec-alice", second.vault);
      assert.equal(a1.id, a2.id); // same id, same key, same leaf: only the vault address differs
      await env.vault.write.depositETH([a1.id], { value: parseEther("1") });
      await second.vault.write.depositETH([a2.id], { value: parseEther("1") });
      const data = enc.withdraw(a1.w.account.address, parseEther("1"));
      const sigFor2 = await signFor(env, a1, OpType.WithdrawEth, data, { vault: second.vault.address });
      await expectError(env, env.vault.write.execute([a1.id, OpType.WithdrawEth, data, DL, sigFor2], { account: a1.w.account }), "BadSignature");
      const sigFor1 = await signFor(env, a1, OpType.WithdrawEth, data);
      await env.viem.assertions.revertWithCustomError(
        second.vault.write.execute([a2.id, OpType.WithdrawEth, data, DL, sigFor1], { account: a1.w.account }),
        second.vault,
        "BadSignature",
      );
    });

    it("kills signatures made before a key rotation, even unused ones with a high leaf", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      await env.vault.write.depositETH([a.id], { value: parseEther("2") });
      const data = enc.withdraw(a.w.account.address, parseEther("2"));
      const preSigned = await signFor(env, a, OpType.WithdrawEth, data, { leaf: 5 });
      const preSignedNextEpoch = await signFor(env, a, OpType.WithdrawEth, data, { leaf: 6, epoch: 1n });
      const next = key("sec-alice", KeyPurpose.Main, 1n);
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), keyPop(next, env.vault.address, a.id, OpType.RotateKey)));
      const acct = await env.vault.read.getAccount([a.id]);
      assert.equal(acct.keyEpoch, 1);
      assert.equal(acct.nextLeaf, 1); // leaf 5 and 6 are "in range" again
      for (const sig of [preSigned, preSignedNextEpoch]) {
        await expectError(env, env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: a.w.account }), "BadSignature");
      }
      a.main = next;
      await exec(env, a, OpType.WithdrawEth, data);
      await checkAccounting(env);
    });
  });

  describe("4. leaf attacks", () => {
    it("rejects reused, out-of-range, backward and mismatched leaf indexes", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      const d = (n: bigint) => enc.withdraw(a.w.account.address, n);
      const send = (data: Hex, sig: Hex) => env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: a.w.account });
      const nextLeaf = async () => (await env.vault.read.getAccount([a.id])).nextLeaf;

      for (let i = 0; i < 3; i++) await exec(env, a, OpType.WithdrawEth, d(1n)); // leaves 1..3
      assert.equal(await nextLeaf(), 4);
      // Below nextLeaf, with a fresh message (a reused one-time key).
      for (const leaf of [0, 1, 2, 3]) {
        await expectError(env, send(d(2n), await signFor(env, a, OpType.WithdrawEth, d(2n), { leaf })), "BadLeaf");
      }
      // Out of range: take a valid leaf-4 signature and rewrite its index.
      const valid4 = await signFor(env, a, OpType.WithdrawEth, d(3n));
      for (const q of [1024, 1025, 0x7fffffff, 0x80000000, 0xffffffff]) {
        await expectError(env, send(d(3n), mutate(valid4, (b) => setU32(b, 0, q))), "BadLeaf");
      }
      // Leaf index in the signature differs from the leaf in the digest.
      await expectError(env, send(d(3n), mutate(valid4, (b) => setU32(b, 0, 5))), "BadSignature");
      await expectError(env, send(d(3n), await signFor(env, a, OpType.WithdrawEth, d(3n), { leaf: 4, signLeaf: 5 })), "BadSignature");
      await expectError(env, send(d(3n), await signFor(env, a, OpType.WithdrawEth, d(3n), { leaf: 5, signLeaf: 4 })), "BadSignature");
      assert.equal(await nextLeaf(), 4);

      // Skip forward, then try to go back.
      await exec(env, a, OpType.WithdrawEth, d(1n), { leaf: 500 });
      assert.equal(await nextLeaf(), 501);
      for (const leaf of [4, 250, 499, 500]) {
        await expectError(env, send(d(5n), await signFor(env, a, OpType.WithdrawEth, d(5n), { leaf })), "BadLeaf");
      }
      // The pre-signed leaf-4 signature was skipped over and is now dead.
      await expectError(env, send(d(3n), valid4), "BadLeaf");
      await exec(env, a, OpType.WithdrawEth, d(1n), { leaf: 501 });

      // Last leaf, then nothing.
      await exec(env, a, OpType.WithdrawEth, d(1n), { leaf: 1023 });
      await expectError(env, send(d(1n), mutate(await signFor(env, a, OpType.WithdrawEth, d(1n), { leaf: 1023 }), (b) => setU32(b, 0, 1024))), "BadLeaf");
      await checkAccounting(env);
    });

    it("applies the same leaf rules to the recovery key", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      const newW = env.wallets[5]!.account.address;
      const newMain = key("sec-alice-recovered");
      const data = enc.recovery(newW, pubHex(newMain));
      const newPop = keyPop(newMain, env.vault.address, a.id, OpType.StartRecovery);
      const start = (sig: Hex) => env.vault.write.startRecovery([a.id, newW, pubHex(newMain), newPop, DL, sig]);
      const valid = await signFor(env, a, OpType.StartRecovery, data, { k: a.rec, leaf: 1 });
      await expectError(env, start(await signFor(env, a, OpType.StartRecovery, data, { k: a.rec, leaf: 0 })), "BadLeaf");
      await expectError(env, start(mutate(valid, (b) => setU32(b, 0, 1024))), "BadLeaf");
      await expectError(env, start(mutate(valid, (b) => setU32(b, 0, 2))), "BadSignature");
      await start(valid);
      assert.equal((await env.vault.read.getAccount([a.id])).recoveryNextLeaf, 2);
    });
  });

  describe("5. malformed signatures", () => {
    it("rejects bad type codes, wrong lengths, and a flipped bit anywhere in C, every y chain and every path node", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      const data = enc.withdraw(a.w.account.address, parseEther("1"));
      const sig = await signFor(env, a, OpType.WithdrawEth, data);
      assert.equal(bytes(sig).length, 2508);
      const leaf = (await env.vault.read.getAccount([a.id])).nextLeaf;

      const variants: [string, Hex][] = [];
      for (const t of [0, 1, 2, 4, 5, 0xffffffff]) variants.push([`ots type ${t}`, mutate(sig, (b) => setU32(b, OFF_OTS_TYPE, t))]);
      for (const t of [0, 5, 7, 8, 9, 0xffffffff]) variants.push([`lms type ${t}`, mutate(sig, (b) => setU32(b, OFF_LMS_TYPE, t))]);
      variants.push(["trailing byte", `${sig}00` as Hex]);
      variants.push(["trailing 32 bytes", `${sig}${"00".repeat(32)}` as Hex]);
      variants.push(["one byte short", sig.slice(0, -2) as Hex]);
      variants.push(["path dropped", sig.slice(0, 2 + 2 * OFF_PATH) as Hex]);
      variants.push(["all zero", mutate(hex(new Uint8Array(2508)), (b) => setU32(b, 0, leaf))]);
      variants.push(["all 0xff", mutate(hex(new Uint8Array(2508).fill(0xff)), (b) => setU32(b, 0, leaf))]);
      for (const bit of [0, 7]) variants.push([`C bit ${bit}`, mutate(sig, (b) => void (b[OFF_C + 31] ^= 1 << bit))]);
      for (let i = 0; i < P; i++) variants.push([`y[${i}]`, mutate(sig, (b) => void (b[OFF_Y + 32 * i + (i % 32)] ^= 0x01))]);
      for (let j = 0; j < H; j++) variants.push([`path[${j}]`, mutate(sig, (b) => void (b[OFF_PATH + 32 * j + 31] ^= 0x80))]);
      // Two path nodes swapped, and y chains taken from another leaf's signature.
      variants.push([
        "path nodes swapped",
        mutate(sig, (b) => {
          const t = Buffer.from(b.subarray(OFF_PATH, OFF_PATH + 32));
          b.copy(b, OFF_PATH, OFF_PATH + 32, OFF_PATH + 64);
          t.copy(b, OFF_PATH + 32);
        }),
      ]);
      const other = bytes(await signFor(env, a, OpType.WithdrawEth, data, { leaf: leaf + 1 }));
      variants.push(["y chains from another leaf", mutate(sig, (b) => void other.copy(b, OFF_Y, OFF_Y, OFF_LMS_TYPE))]);
      // A correct signature, but over another message.
      variants.push(["valid sig, other message", await signFor(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, 1n))]);

      for (const [label, bad] of variants) {
        if (!/byte|dropped/.test(label)) assert.equal(bytes(bad).length, QWADDLE_SIG_LENGTH, label);
        await expectError(
          env,
          env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, bad], { account: a.w.account }),
          "BadSignature",
        ).catch((e) => {
          throw new Error(`${label}: ${(e as Error).message}`);
        });
      }
      // None of the attempts consumed the leaf; the genuine signature still works.
      await env.vault.write.execute([a.id, OpType.WithdrawEth, data, DL, sig], { account: a.w.account });
      await checkAccounting(env);
    });
  });

  describe("6. proof of possession", () => {
    it("rejects an openAccount copied from another user's pending transaction", async () => {
      const env = await deploySecure();
      const v = env.vault.address;
      const alice = env.wallets[4]!;
      const mallory = env.wallets[6]!;
      const m = key("sec-alice");
      const r = key("sec-alice", KeyPurpose.Recovery);
      const args = [pubHex(m), pubHex(r), ...openPops(m, r, v, alice.account.address)] as const;
      await expectError(env, env.vault.write.openAccount([...args], { account: mallory.account }), "BadSignature");
      // Mixing: Alice's main key with Mallory's recovery key, and the other way round.
      const mr = key("sec-mallory", KeyPurpose.Recovery);
      const mm = key("sec-mallory");
      await expectError(
        env,
        env.vault.write.openAccount([args[0], pubHex(mr), args[2], openPop(mr, m, mr, v, mallory.account.address)], { account: mallory.account }),
        "BadSignature",
      );
      await expectError(
        env,
        env.vault.write.openAccount([pubHex(mm), args[1], openPop(mm, mm, r, v, mallory.account.address), args[3]], { account: mallory.account }),
        "BadSignature",
      );
      // Alice's own transaction still goes through afterwards.
      await env.vault.write.openAccount([...args], { account: alice.account });
      assert.equal((await env.vault.read.getAccount([2n])).cosigner.toLowerCase(), alice.account.address.toLowerCase());
    });

    it("rejects proofs for another cosigner, another key, another vault, another chain or another leaf", async () => {
      const env = await deploySecure();
      const v = env.vault.address;
      const alice = env.wallets[4]!;
      const aliceAddr = alice.account.address;
      const m = key("sec-alice");
      const r = key("sec-alice", KeyPurpose.Recovery);
      const other = key("sec-bob");
      const goodR = openPop(r, m, r, v, aliceAddr);
      const popWith = (o: { chainId?: bigint; vault?: Hex; leaf?: number }) =>
        hex(
          m.sign(
            o.leaf ?? 0,
            opDigest({
              chainId: o.chainId ?? CHAIN_ID,
              vault: o.vault ?? v,
              accountId: 0n,
              keyEpoch: 0n,
              leaf: o.leaf ?? 0,
              opType: OpType.Open,
              deadline: 0n,
              opData: Buffer.concat([m.publicKey(), r.publicKey(), bytes(aliceAddr)]),
            }),
          ),
        );
      const open = (mainPop: Hex, mainPub = pubHex(m)) =>
        env.vault.write.openAccount([mainPub, pubHex(r), mainPop, goodR], { account: alice.account });

      await expectError(env, open(openPop(m, m, r, v, env.wallets[6]!.account.address)), "BadSignature"); // other cosigner
      await expectError(env, open(openPop(other, m, r, v, aliceAddr)), "BadSignature"); // other key's proof
      await expectError(env, open(openPop(m, m, r, v, aliceAddr), pubHex(other)), "BadSignature"); // proof for m, key other
      await expectError(env, open(keyPop(m, v, 2n, OpType.RotateKey)), "BadSignature"); // a rotation proof of m
      await expectError(env, open(popWith({ vault: env.factory.address })), "BadSignature");
      await expectError(env, open(popWith({ chainId: 46630n })), "BadSignature");
      await expectError(env, open(popWith({ leaf: 1 })), "BadLeaf");
      await expectError(env, open(mutate(openPop(m, m, r, v, aliceAddr), (b) => void (b[OFF_Y] ^= 1))), "BadSignature");
      await expectError(env, open(structuredRandomSig(0)), "BadSignature");
      await open(openPop(m, m, r, v, aliceAddr));
    });

    it("a third party cannot reuse a rotation proof seen in a pending transaction", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      const mallory = env.wallets[6]!;
      const next = key("sec-alice", KeyPurpose.Main, 1n);
      const rotPop = keyPop(next, env.vault.address, a.id, OpType.RotateKey);
      const mr = key("sec-mallory", KeyPurpose.Recovery);
      await expectError(
        env,
        env.vault.write.openAccount([pubHex(next), pubHex(mr), rotPop, openPop(mr, next, mr, env.vault.address, mallory.account.address)], {
          account: mallory.account,
        }),
        "BadSignature",
      );
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), rotPop));
    });

    it("a cosigner-key holder cannot front-run openAccount and pair the victim's main key with his own recovery key", async () => {
      // Threat: the attacker derived the cosigner's ECDSA key (it shares the victim's address)
      // and sees the victim's openAccount calldata before it is included.
      const env = await deploySecure();
      const v = env.vault.address;
      const victimWallet = env.wallets[4]!;
      const vAddr = victimWallet.account.address;
      const vMain = key("sec-alice");
      const vRec = key("sec-alice", KeyPurpose.Recovery);
      const vMainPop = openPop(vMain, vMain, vRec, v, vAddr);
      const attackerRec = key("sec-mallory", KeyPurpose.Recovery);

      let hijacked = true;
      try {
        await env.vault.write.openAccount([pubHex(vMain), pubHex(attackerRec), vMainPop, openPop(attackerRec, vMain, attackerRec, v, vAddr)], {
          account: victimWallet.account,
        });
      } catch {
        hijacked = false;
      }
      if (hijacked) {
        // The victim's own transaction now fails, and the only account holding the victim's
        // main key has a recovery key the attacker controls.
        await expectError(
          env,
          env.vault.write.openAccount([pubHex(vMain), pubHex(vRec), vMainPop, openPop(vRec, vMain, vRec, v, vAddr)], { account: victimWallet.account }),
          "KeyAlreadyUsed",
        );
        const id = await env.vault.read.accountCount();
        assert.equal((await env.vault.read.getAccount([id])).recovery.I.toLowerCase(), toHex(attackerRec.I).toLowerCase());
      }
      assert.equal(hijacked, false, "the main key's proof of possession does not commit to the recovery key");
      // The victim's own transaction still goes through.
      await env.vault.write.openAccount([pubHex(vMain), pubHex(vRec), vMainPop, openPop(vRec, vMain, vRec, v, vAddr)], {
        account: victimWallet.account,
      });
    });

    it("a cosigner-key holder cannot burn the victim's next-epoch key and block rotation", async () => {
      // rotateKey() in app/src/lib/session.ts always derives tree(master, Main, chainId, keyEpoch + 1),
      // so once that key id is claimed elsewhere the app can never rotate this account.
      const env = await deploySecure();
      const v = env.vault.address;
      const a = await openAcct(env, 4, "sec-alice");
      const cosigner = a.w.account.address;
      const next = key("sec-alice", KeyPurpose.Main, 1n);
      const rotPop = keyPop(next, v, a.id, OpType.RotateKey); // public once the rotate tx is broadcast
      const attackerRec = key("sec-mallory", KeyPurpose.Recovery);

      let squatted = true;
      try {
        await env.vault.write.openAccount([pubHex(next), pubHex(attackerRec), rotPop, openPop(attackerRec, next, attackerRec, v, cosigner)], {
          account: a.w.account, // sent with the stolen cosigner key
        });
      } catch {
        squatted = false;
      }
      if (squatted) {
        await expectError(env, exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), rotPop)), "KeyAlreadyUsed");
        // Moving to a fresh cosigner first does not help: the key id is gone.
      }
      assert.equal(squatted, false, "a rotation proof of possession can be used to open a different account");
      // A key with the same I but the attacker's own seed (so a valid leaf-0 proof) does not
      // block the victim either: keys are registered by I and T together.
      const { LmsPrivateKey, QWADDLE_LMOTS, QWADDLE_LMS } = await import("@qwaddle/pq-signer");
      const twin = new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, next.I, new Uint8Array(32).fill(0xaa));
      const attackerW = env.wallets[7]!;
      await env.vault.write.openAccount(
        [pubHex(twin), pubHex(attackerRec), ...openPops(twin, attackerRec, v, attackerW.account.address)],
        { account: attackerW.account },
      );
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), rotPop));
      assert.equal((await env.vault.read.getAccount([a.id])).keyEpoch, 1);
    });
  });

  describe("7. recovery", () => {
    it("cannot be finalized before 3 days, can be finalized at exactly 3 days, and kills the old factors", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const a = await openAcct(env, 4, "sec-alice");
      const col = await createCollection(env, creator);
      await col.write.mint([1n, a.id], { account: a.w.account });
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      await exec(env, a, OpType.List, enc.list(col.address, 1n, parseEther("1")));
      const listingId = await env.vault.read.listingCount();
      const oldSig = await signFor(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, 1n), { leaf: 9 });

      assert.equal(await env.vault.read.RECOVERY_DELAY(), RECOVERY_DELAY);
      const newW = env.wallets[8]!;
      const newMain = key("sec-alice-recovered");
      const data = enc.recovery(newW.account.address, pubHex(newMain));
      await env.vault.write.startRecovery(
        [a.id, newW.account.address, pubHex(newMain), keyPop(newMain, env.vault.address, a.id, OpType.StartRecovery), DL, await signFor(env, a, OpType.StartRecovery, data, { k: a.rec, leaf: 1 })],
        { account: env.wallets[9]!.account },
      );
      const started = BigInt(await env.networkHelpers.time.latest());
      const { readyAt } = await env.vault.read.getRecovery([a.id]);
      assert.equal(readyAt, started + RECOVERY_DELAY);

      await env.networkHelpers.time.setNextBlockTimestamp(readyAt - 1n);
      await expectError(env, env.vault.write.finalizeRecovery([a.id], { account: newW.account }), "RecoveryNotReady");
      // The listing is still live during the delay; it dies at finalization.
      await env.networkHelpers.time.setNextBlockTimestamp(readyAt);
      await env.vault.write.finalizeRecovery([a.id], { account: newW.account });
      await expectError(env, env.vault.write.finalizeRecovery([a.id], { account: newW.account }), "NoRecovery");

      await expectError(env, env.vault.write.buy([listingId, creator.id], { value: parseEther("1"), account: creator.w.account }), "ListingInactive");
      const d = enc.withdraw(a.w.account.address, 1n);
      await expectError(env, env.vault.write.execute([a.id, OpType.WithdrawEth, d, DL, oldSig], { account: a.w.account }), "NotCosigner");
      await expectError(env, env.vault.write.execute([a.id, OpType.WithdrawEth, d, DL, oldSig], { account: newW.account }), "BadSignature");
      const recovered: Acct = { ...a, w: newW, main: newMain };
      await exec(env, recovered, OpType.UnvaultNft, enc.nft(col.address, 1n, newW.account.address));
      await exec(env, recovered, OpType.WithdrawEth, enc.withdraw(newW.account.address, parseEther("1")));
      await checkAccounting(env);
    });

    it("the owner cancels a recovery started with a leaked recovery key; it cannot be replayed", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      const thief = env.wallets[6]!;
      const thiefMain = key("sec-thief-next");
      const data = enc.recovery(thief.account.address, pubHex(thiefMain));
      const recSig = await signFor(env, a, OpType.StartRecovery, data, { k: a.rec, leaf: 1 });
      const args = [a.id, thief.account.address, pubHex(thiefMain), keyPop(thiefMain, env.vault.address, a.id, OpType.StartRecovery), DL, recSig] as const;
      await env.vault.write.startRecovery([...args], { account: thief.account });

      // The thief cannot cancel-and-restart on the owner's behalf, nor cancel with forged sigs.
      await expectError(env, env.vault.write.execute([a.id, OpType.CancelRecovery, "0x", DL, structuredRandomSig(1)], { account: a.w.account }), "BadSignature");
      await exec(env, a, OpType.CancelRecovery, "0x");
      await expectError(env, env.vault.write.startRecovery([...args], { account: thief.account }), "BadLeaf");
      await env.networkHelpers.time.increase(Number(RECOVERY_DELAY) * 2);
      await expectError(env, env.vault.write.finalizeRecovery([a.id], { account: thief.account }), "NoRecovery");
      assert.equal((await env.vault.read.getAccount([a.id])).cosigner.toLowerCase(), a.w.account.address.toLowerCase());
    });

    it("a key rotation cancels a pending recovery and voids recovery signatures made for the old epoch", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      const thief = env.wallets[6]!;
      const thiefMain = key("sec-thief-next");
      const data = enc.recovery(thief.account.address, pubHex(thiefMain));
      const thiefPop = keyPop(thiefMain, env.vault.address, a.id, OpType.StartRecovery);
      await env.vault.write.startRecovery([a.id, thief.account.address, pubHex(thiefMain), thiefPop, DL, await signFor(env, a, OpType.StartRecovery, data, { k: a.rec, leaf: 1 })]);
      // A second request, pre-signed for epoch 0 with another new main key.
      const thiefMain2 = key("sec-thief-next-2");
      const data2 = enc.recovery(thief.account.address, pubHex(thiefMain2));
      const preSigned = await signFor(env, a, OpType.StartRecovery, data2, { k: a.rec, leaf: 2, epoch: 0n });

      const next = key("sec-alice", KeyPurpose.Main, 1n);
      await exec(env, a, OpType.RotateKey, enc.rotate(pubHex(next), keyPop(next, env.vault.address, a.id, OpType.RotateKey)));
      assert.equal((await env.vault.read.getRecovery([a.id])).readyAt, 0n);
      // A recovery request signed before the rotation names epoch 0 and is refused.
      const thiefPop2 = keyPop(thiefMain2, env.vault.address, a.id, OpType.StartRecovery);
      await expectError(env, env.vault.write.startRecovery([a.id, thief.account.address, pubHex(thiefMain2), thiefPop2, DL, preSigned]), "BadSignature");
    });

    it("listings die after a cosigner change and stay dead if the NFT comes back", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const a = await openAcct(env, 4, "sec-alice");
      const col = await createCollection(env, creator);
      await col.write.mint([2n, a.id], { account: a.w.account });
      await exec(env, a, OpType.List, enc.list(col.address, 1n, 1n));
      const l1 = await env.vault.read.listingCount();
      const fresh = env.wallets[7]!;
      await exec(env, a, OpType.SetCosigner, enc.address(fresh.account.address));
      await env.vault.write.acceptCosigner([a.id], { account: fresh.account });
      await expectError(env, env.vault.write.buy([l1, creator.id], { value: 1n, account: creator.w.account }), "ListingInactive");
      a.w = fresh;
      // A new listing after the change is valid; listing the old token again is allowed.
      await exec(env, a, OpType.List, enc.list(col.address, 1n, 2n));
      const l2 = await env.vault.read.listingCount();
      assert.equal(await env.vault.read.isListingValid([l1]), false);
      assert.equal(await env.vault.read.isListingValid([l2]), true);
    });
  });

  describe("8. marketplace", () => {
    it("stale listings stay unbuyable after transfer, unvault + re-deposit, and rotation", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const seller = await openAcct(env, 4, "sec-alice");
      const buyer = await openAcct(env, 5, "sec-bob");
      const col = await createCollection(env, creator);
      await col.write.mint([3n, seller.id], { account: seller.w.account });
      const price = parseEther("1");
      const buy = (id: bigint) => env.vault.write.buy([id, buyer.id], { value: price, account: buyer.w.account });

      await exec(env, seller, OpType.List, enc.list(col.address, 1n, price));
      const l1 = await env.vault.read.listingCount();
      await exec(env, seller, OpType.TransferNft, enc.transfer(col.address, 1n, creator.id));
      await exec(env, creator, OpType.TransferNft, enc.transfer(col.address, 1n, seller.id)); // back to the seller
      await expectError(env, buy(l1), "ListingInactive");

      await exec(env, seller, OpType.List, enc.list(col.address, 2n, price));
      const l2 = await env.vault.read.listingCount();
      await exec(env, seller, OpType.UnvaultNft, enc.nft(col.address, 2n, seller.w.account.address));
      await expectError(env, buy(l2), "ListingInactive");
      await col.write.approve([env.vault.address, 2n], { account: seller.w.account });
      await env.vault.write.depositNFT([col.address, 2n, seller.id], { account: seller.w.account });
      await expectError(env, buy(l2), "ListingInactive");

      await exec(env, seller, OpType.List, enc.list(col.address, 3n, price));
      const l3 = await env.vault.read.listingCount();
      const next = key("sec-alice", KeyPurpose.Main, 1n);
      await exec(env, seller, OpType.RotateKey, enc.rotate(pubHex(next), keyPop(next, env.vault.address, seller.id, OpType.RotateKey)));
      await expectError(env, buy(l3), "ListingInactive");

      for (const id of [1n, 2n, 3n]) assert.equal(await env.vault.read.ownerAccount([col.address, id]), seller.id);
      await checkAccounting(env);
    });

    it("needs the exact price, an existing account, and cannot be switched to a higher price", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const seller = await openAcct(env, 4, "sec-alice");
      const buyer = await openAcct(env, 5, "sec-bob");
      const col = await createCollection(env, creator);
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const price = parseEther("1");
      await exec(env, seller, OpType.List, enc.list(col.address, 1n, price));
      const l1 = await env.vault.read.listingCount();
      for (const value of [0n, price - 1n, price + 1n, price * 2n]) {
        await expectError(env, env.vault.write.buy([l1, buyer.id], { value, account: buyer.w.account }), "WrongPrice");
      }
      for (const to of [0n, 999n]) {
        await expectError(env, env.vault.write.buy([l1, to], { value: price, account: buyer.w.account }), "NoAccount");
      }
      await expectError(env, env.vault.write.buy([999n, buyer.id], { value: price, account: buyer.w.account }), "ListingInactive");
      // Price switch: the seller cancels and relists higher; a buy aimed at the old listing fails
      // instead of paying the new price.
      await exec(env, seller, OpType.Cancel, enc.uint(l1));
      await exec(env, seller, OpType.List, enc.list(col.address, 1n, price * 3n));
      await expectError(env, env.vault.write.buy([l1, buyer.id], { value: price, account: buyer.w.account }), "ListingInactive");
      // Zero-price listings are refused.
      await expectError(env, exec(env, seller, OpType.List, enc.list(col.address, 1n, 0n)), "WrongPrice");
      await checkAccounting(env);
    });

    it("a buyer without enough ETH cannot buy, and nothing changes", async () => {
      const env = await deploySecure();
      const creator = await openAcct(env, 1, "sec-creator");
      const seller = await openAcct(env, 4, "sec-alice");
      const buyer = await openAcct(env, 5, "sec-bob");
      const col = await createCollection(env, creator);
      await col.write.mint([1n, seller.id], { account: seller.w.account });
      const price = parseEther("1");
      await exec(env, seller, OpType.List, enc.list(col.address, 1n, price));
      const l1 = await env.vault.read.listingCount();
      await env.networkHelpers.setBalance(buyer.w.account.address, parseEther("0.5"));
      await assert.rejects(env.vault.write.buy([l1, buyer.id], { value: price, account: buyer.w.account }));
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), seller.id);
      assert.equal(await env.vault.read.isListingValid([l1]), true);
      await checkAccounting(env);
    });

    it("a hostile receiver cannot re-enter the vault during unvault or withdraw, even as the cosigner with valid signatures", async () => {
      const env = await deploySecure();
      const v = env.vault.address;
      const creator = await openAcct(env, 1, "sec-creator");
      const hostile = await env.viem.deployContract("HostileReceiver");
      const driver = env.wallets[6]!;
      const main = key("sec-mallory");
      const rec = key("sec-mallory", KeyPurpose.Recovery);
      const call = (fn: "openAccount" | "execute", args: readonly unknown[]) =>
        encodeFunctionData({ abi: env.vault.abi, functionName: fn, args: args as never });
      await hostile.write.forward(
        [v, call("openAccount", [pubHex(main), pubHex(rec), ...openPops(main, rec, v, hostile.address)])],
        { account: driver.account },
      );
      const h: Acct = { id: await env.vault.read.accountCount(), w: driver, main, rec };
      const col = await createCollection(env, creator);
      await col.write.mint([2n, h.id], { account: driver.account });
      await env.vault.write.depositETH([h.id], { value: parseEther("2") });
      const viaHostile = async (op: number, data: Hex, sig: Hex) =>
        hostile.write.forward([v, call("execute", [h.id, op, data, DL, sig])], { account: driver.account });

      // Unvault to the hostile contract; on receipt it re-enters with a valid leaf-2 withdraw.
      const wData = enc.withdraw(hostile.address, parseEther("1"));
      const sig2 = await signFor(env, h, OpType.WithdrawEth, wData, { leaf: 2 });
      await hostile.write.arm([v, call("execute", [h.id, OpType.WithdrawEth, wData, DL, sig2])]);
      await viaHostile(OpType.UnvaultNft, enc.nft(col.address, 1n, hostile.address), await signFor(env, h, OpType.UnvaultNft, enc.nft(col.address, 1n, hostile.address), { leaf: 1 }));
      assert.equal(await hostile.read.reentered(), true);
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal((await hostile.read.reentryResult()).slice(0, 10), REENTRANT_SELECTOR);
      assert.equal((await col.read.ownerOf([1n])).toLowerCase(), hostile.address.toLowerCase());
      let acct = await env.vault.read.getAccount([h.id]);
      assert.equal(acct.nextLeaf, 2);
      assert.equal(acct.balance, parseEther("2"));

      // Withdraw to the hostile contract; on receipt it re-enters with a valid leaf-3 withdraw.
      const sig3 = await signFor(env, h, OpType.WithdrawEth, wData, { leaf: 3 });
      await hostile.write.arm([v, call("execute", [h.id, OpType.WithdrawEth, wData, DL, sig3])]);
      await viaHostile(OpType.WithdrawEth, wData, sig2);
      assert.equal(await hostile.read.reentered(), true);
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal((await hostile.read.reentryResult()).slice(0, 10), REENTRANT_SELECTOR);
      acct = await env.vault.read.getAccount([h.id]);
      assert.equal(acct.balance, parseEther("1"));
      assert.equal(acct.nextLeaf, 3);

      // The blocked leaf-3 signature was genuine: sent on its own, it works once.
      await hostile.write.arm([env.factory.address, "0x"]); // re-entry target that does nothing useful
      await viaHostile(OpType.WithdrawEth, wData, sig3);
      assert.equal((await env.vault.read.getAccount([h.id])).balance, 0n);

      // Withdraw-time re-entry into depositNFT() (pulling the unvaulted NFT back) is blocked too.
      await env.vault.write.depositETH([h.id], { value: 1n });
      await hostile.write.arm([v, encodeFunctionData({ abi: env.vault.abi, functionName: "depositNFT", args: [col.address, 1n, h.id] })]);
      const small = enc.withdraw(hostile.address, 1n);
      await viaHostile(OpType.WithdrawEth, small, await signFor(env, h, OpType.WithdrawEth, small));
      assert.equal(await hostile.read.reentrySucceeded(), false);
      assert.equal((await hostile.read.reentryResult()).slice(0, 10), REENTRANT_SELECTOR);
      assert.equal(await env.vault.read.ownerAccount([col.address, 1n]), 0n);
      await checkAccounting(env);
    });
  });

  describe("9. caps", () => {
    it("withdrawals, unvaults and transfers keep working when the TVL cap is full", async () => {
      const env = await deploySecure({ account: parseEther("1"), tvl: parseEther("2") });
      const creator = await openAcct(env, 1, "sec-creator");
      const a = await openAcct(env, 4, "sec-alice");
      const b = await openAcct(env, 5, "sec-bob");
      const col = await createCollection(env, creator);
      await col.write.mint([1n, a.id], { account: a.w.account });
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      await env.vault.write.depositETH([b.id], { value: parseEther("1") });
      assert.equal(await env.vault.read.totalBalances(), parseEther("2"));

      await expectError(env, env.vault.write.depositETH([creator.id], { value: 1n }), "CapExceeded");
      await expectError(env, env.vault.write.depositETH([a.id], { value: 1n }), "CapExceeded");

      await exec(env, a, OpType.TransferNft, enc.transfer(col.address, 1n, b.id));
      await exec(env, b, OpType.List, enc.list(col.address, 1n, 1n));
      await exec(env, b, OpType.Cancel, enc.uint(await env.vault.read.listingCount()));
      await exec(env, b, OpType.UnvaultNft, enc.nft(col.address, 1n, b.w.account.address));

      const before = await env.publicClient.getBalance({ address: a.w.account.address });
      await exec(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, parseEther("1")), { from: env.wallets[4]! });
      assert.ok((await env.publicClient.getBalance({ address: a.w.account.address })) > before + parseEther("0.99"));
      await exec(env, b, OpType.WithdrawEth, enc.withdraw(b.w.account.address, parseEther("1")));
      assert.equal(await env.vault.read.totalBalances(), 0n);
      await env.vault.write.depositETH([a.id], { value: parseEther("1") });
      await checkAccounting(env);
    });

    it("the per-account cap stops deposits above 5 ETH and the full balance can always be withdrawn", async () => {
      const env = await deploySecure();
      const a = await openAcct(env, 4, "sec-alice");
      assert.equal(await env.vault.read.ACCOUNT_BALANCE_CAP(), ACCOUNT_CAP);
      assert.equal(await env.vault.read.GLOBAL_TVL_CAP(), TVL_CAP);
      await env.vault.write.depositETH([a.id], { value: ACCOUNT_CAP });
      await expectError(env, env.vault.write.depositETH([a.id], { value: 1n }), "CapExceeded");
      await expectError(env, env.vault.write.depositETH([999n], { value: 1n }), "NoAccount");
      await expectError(env, exec(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, ACCOUNT_CAP + 1n)), "InsufficientBalance");
      await expectError(env, exec(env, a, OpType.WithdrawEth, enc.withdraw("0x0000000000000000000000000000000000000000", ACCOUNT_CAP)), "ZeroAddress");
      await exec(env, a, OpType.WithdrawEth, enc.withdraw(a.w.account.address, ACCOUNT_CAP));
      assert.equal((await env.vault.read.getAccount([a.id])).balance, 0n);
      await checkAccounting(env);
    });
  });
});
