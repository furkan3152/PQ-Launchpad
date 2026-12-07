/**
 * Measures the gas limit that every LMS-signed vault call needs, for the fixed limits in
 * app/src/lib/opGas.ts (the app never estimates gas with a real signature: see there).
 *
 *   npx hardhat run scripts/measure-execute-gas.ts            # 300 samples per op
 *   SAMPLES=20 npx hardhat run scripts/measure-execute-gas.ts # quick run
 *
 * For each op type it sends SAMPLES real transactions on the in-process Hardhat chain, each
 * with a fresh leaf, a fresh message and the heaviest normal op data (see opGas.ts), and
 * records eth_estimateGas with the real signature (the smallest limit that works) and the
 * op body's own estimate (runOp from the vault address, no signature). LMS W4 verification
 * costs one SHA-256 per chain step; the steps of each signature are computed here, a linear
 * fit gives gas per step, and the worst case moves the largest sample to 990 steps per
 * signature (the maximum for any message). The suggested limit adds 30% and rounds up.
 * Exits with code 1 when a limit in opGas.ts is below the measured worst case (a warning
 * when it is only inside the 30% margin, which small runs can show from a noisy fit).
 */
import { Worker } from "node:worker_threads";
import { sha256 } from "@noble/hashes/sha2.js";
import { encodeAbiParameters, keccak256, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import {
  checksum,
  coef,
  concat,
  keyPopDigest,
  KeyPurpose,
  LmsPrivateKey,
  opDigest,
  OpType,
  QWADDLE_LMOTS,
  u16str,
} from "@qwaddle/pq-signer";
import { CHAIN_ID, DL, deploy, enc, openPops, pubHex, TEST_SCOPE } from "../testkit/qwaddle.js";
import { EXECUTE_GAS, EXECUTE_OVERHEAD_GAS, GAS_MARGIN_PCT, START_RECOVERY_GAS } from "../../app/src/lib/opGas.ts";

const SAMPLES = Number(process.env.SAMPLES ?? 300);
/** Most W4 chain steps any message can need: 960 for the digits plus 30 for the checksum digits (X = 960 = 0x3C0). */
const WORST_STEPS = 990;

// ------------------------------------------------------------------ key pool
const workers = Array.from({ length: 4 }, () => new Worker(new URL("./measure-execute-gas.worker.mjs", import.meta.url)));
const pending = new Map<number, (k: LmsPrivateKey) => void>();
let nextId = 0;
let rr = 0;
for (const w of workers) {
  w.on("message", ({ id, key }) => {
    pending.get(id)!(Object.assign(Object.create(LmsPrivateKey.prototype), key) as LmsPrivateKey);
    pending.delete(id);
  });
}
function buildKey(label: string, purpose: KeyPurpose): Promise<LmsPrivateKey> {
  const id = nextId++;
  return new Promise((res) => {
    pending.set(id, res);
    workers[rr++ % workers.length]!.postMessage({ id, label, purpose, scope: TEST_SCOPE });
  });
}

/** SHA-256 chain steps the verifier runs for `sig` over `message` (RFC 8554 Algorithm 4b). */
function steps(k: LmsPrivateKey, sig: Uint8Array, message: Uint8Array): number {
  const Q = sha256(concat(k.I, sig.subarray(0, 4), u16str(0x8181), sig.subarray(8, 40), message));
  const S = concat(Q, u16str(checksum(Q, QWADDLE_LMOTS)));
  let s = 0;
  for (let i = 0; i < QWADDLE_LMOTS.p; i++) s += 15 - coef(S, i, QWADDLE_LMOTS.w);
  return s;
}

// ------------------------------------------------------------------ chain
const env = await deploy();
const { vault, publicClient, wallets } = env;
const V = vault.address;
const bytes = (h: Hex) => Buffer.from(h.slice(2), "hex");

type Acct = { id: bigint; w: (typeof wallets)[number]; main: LmsPrivateKey; rec: LmsPrivateKey };
async function open(wi: number, label: string): Promise<Acct> {
  const [main, rec] = await Promise.all([buildKey(`${label}/main`, KeyPurpose.Main), buildKey(`${label}/rec`, KeyPurpose.Recovery)]);
  const w = wallets[wi]!;
  await vault.write.openAccount([pubHex(main), pubHex(rec), ...openPops(main, rec, V, w.account.address)], { account: w.account });
  return { id: await vault.read.accountCount(), w, main, rec };
}

const pop = (k: LmsPrivateKey, accountId: bigint, opType: OpType) => {
  const msg = keyPopDigest({ chainId: CHAIN_ID, vault: V, accountId, opType, pub: k.publicKey() });
  const sig = k.sign(0, msg);
  return { sig: toHex(sig), steps: steps(k, sig, msg) };
};

type Sample = { est: bigint; used: bigint; body: bigint | null; steps: number; opSteps: number; sigs: number };
const results = new Map<string, Sample[]>();
const record = (name: string, s: Sample) => {
  if (!results.has(name)) results.set(name, []);
  results.get(name)!.push(s);
};

/** Signs `op(data)` with the account's next main leaf and sends execute() with exactly the estimated gas. */
async function exec(a: Acct, op: OpType, data: Hex, extra?: { steps: number }) {
  const acct = await vault.read.getAccount([a.id]);
  const leaf = Number(acct.nextLeaf);
  const msg = opDigest({ chainId: CHAIN_ID, vault: V, accountId: a.id, keyEpoch: BigInt(acct.keyEpoch), leaf, opType: op, deadline: DL, opData: bytes(data) });
  const sig = a.main.sign(leaf, msg);
  const args = [a.id, op, data, DL, toHex(sig)] as const;
  const body = await publicClient
    .estimateContractGas({ address: V, abi: vault.abi, functionName: "runOp", args: [a.id, op, data], account: V })
    .catch((e) => {
      throw new Error(`runOp estimate failed for op ${op}: ${(e as Error).message.split("\n")[0]}`);
    });
  const est = await publicClient.estimateContractGas({ address: V, abi: vault.abi, functionName: "execute", args, account: a.w.account });
  const hash = await vault.write.execute(args, { account: a.w.account, gas: est });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`execute op ${op} reverted at its own estimate`);
  const failed = r.logs.some((l) => l.topics[0] === OP_FAILED);
  if (failed) throw new Error(`op ${op} failed in its body; the sample would not be the op's real cost`);
  const opSteps = steps(a.main, sig, msg);
  record(OpType[op]!, { est, used: r.gasUsed, body, steps: opSteps + (extra?.steps ?? 0), opSteps, sigs: extra ? 2 : 1 });
}
const OP_FAILED = keccak256(new TextEncoder().encode("OpFailed(uint256,uint32,uint8,bytes)"));

const layer = (c: number) => {
  const out: number[] = [];
  for (let i = 0; i < 1024; i += 255) out.push(Math.min(255, 1024 - i), c);
  return ("0x" + Buffer.from(out).toString("hex")) as Hex;
};

// Keys for the chained ops are built while the other ops run.
const rotKeys = Array.from({ length: SAMPLES }, (_, i) => buildKey(`rot/${i}`, KeyPurpose.Main));
const rotRecKeys = Array.from({ length: SAMPLES }, (_, i) => buildKey(`rotrec/${i}`, KeyPurpose.Recovery));
const recMains = Array.from({ length: SAMPLES }, (_, i) => buildKey(`recmain/${i}`, KeyPurpose.Main));

const [W, U, T, L, S, R, K, RR, B] = await Promise.all(["w", "u", "t", "l", "s", "r", "k", "rr", "b"].map((n, i) => open(i + 1, `acct-${n}`)));
console.log("accounts open");

// An on-chain trait collection, so list/unvault/transfer settle reveal batches themselves.
await env.factory.write.createCollection(
  [{ name: "Gas", symbol: "GAS", description: "", baseURI: "", maxSupply: 100_000n, price: 0n, maxPerWallet: 100_000n, startTime: 0n, endTime: 0n, royaltyBps: 500, creatorAccountId: W.id }],
  { account: W.w.account },
);
const [colAddr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
const col = await env.viem.getContractAt("QwaddleCollection", colAddr!);
{
  const as = { account: W.w.account };
  await col.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
  for (let c = 0; c < 4; c++) {
    await col.write.addCategory([`Cat${c}`], as);
    await col.write.addTraits([BigInt(c), ["A", "B", "C"], [50, 30, 20], [layer(1), layer(2), layer(3)]], as);
  }
  await col.write.seal(as);
}
// The launch pass (Genesis): an official on-chain trait collection made by the factory admin
// for the house account, set as the vault's launchPass, so OP_BURN_NFT can burn its tokens.
const admin = wallets[0]!;
await env.factory.write.createCollection(
  [{ name: "Genesis", symbol: "GEN", description: "", baseURI: "", maxSupply: 100_000n, price: 0n, maxPerWallet: 100_000n, startTime: 0n, endTime: 0n, royaltyBps: 500, creatorAccountId: 1n }],
  { account: admin.account },
);
const [genAddr] = await env.factory.read.collections([(await env.factory.read.collectionCount()) - 1n, 1n]);
if (!(await env.factory.read.isOfficial([genAddr!]))) throw new Error("Genesis is not official");
const gen = await env.viem.getContractAt("QwaddleCollection", genAddr!);
{
  const as = { account: admin.account };
  await gen.write.setPalette(["0x0a0e241c2b5eff9a3c"], as);
  for (let c = 0; c < 4; c++) {
    await gen.write.addCategory([`Cat${c}`], as);
    await gen.write.addTraits([BigInt(c), ["A", "B", "C"], [50, 30, 20], [layer(1), layer(2), layer(3)]], as);
  }
  await gen.write.seal(as);
  await vault.write.setLaunchPass([gen.address], as);
}

/** Mints two tokens of `c` in two blocks (two reveal batches) and mines one more block; returns the first id. */
async function freshToken(a: Acct, c = col): Promise<bigint> {
  await c.write.mint([1n, a.id], { account: a.w.account });
  const id = await c.read.totalMinted();
  await c.write.mint([1n, a.id], { account: a.w.account });
  await env.networkHelpers.mine(1);
  return id;
}
const freshAddress = () => privateKeyToAddress(generatePrivateKey());

await vault.write.depositETH([W.id], { value: 10n ** 19n, account: W.w.account });

for (let i = 0; i < SAMPLES; i++) {
  await exec(W, OpType.WithdrawEth, enc.withdraw(freshAddress(), 1000n + BigInt(i)));
  await exec(S, OpType.SetCosigner, enc.address(freshAddress()));

  let t = await freshToken(U);
  await exec(U, OpType.UnvaultNft, enc.nft(col.address, t, freshAddress()));

  t = await freshToken(L);
  await exec(L, OpType.List, enc.list(col.address, t, 10n ** 15n + BigInt(i)));
  await exec(L, OpType.Cancel, enc.uint(await vault.read.listingCount()));

  t = await freshToken(T);
  await exec(T, OpType.List, enc.list(col.address, t, 10n ** 15n + BigInt(i)));
  await freshToken(T);
  await exec(T, OpType.TransferNft, enc.transfer(col.address, t, U.id));

  // Burn a listed launch-pass token while two newer reveal batches are pending (the burn's
  // touch stores them), with the account's unarmed credits at 0 (a fresh storage slot).
  t = await freshToken(B, gen);
  await exec(B, OpType.List, enc.list(gen.address, t, 10n ** 15n + BigInt(i)));
  await freshToken(B, gen);
  await exec(B, OpType.BurnNft, enc.burn(gen.address, t));
  // Arm: disarm everything, then arm all credits; each writes a zero slot to non-zero.
  await exec(B, OpType.ArmLaunch, enc.uint(0n));
  await exec(B, OpType.ArmLaunch, enc.uint(BigInt(i + 1)));
  if (i % 50 === 49) console.log(`${i + 1} / ${SAMPLES} (simple ops)`);
}

// Key rotation chain: each rotation is signed by the key the previous one installed.
for (let i = 0; i < SAMPLES; i++) {
  const next = await rotKeys[i]!;
  const p = pop(next, K.id, OpType.RotateKey);
  await exec(K, OpType.RotateKey, enc.rotate(pubHex(next), p.sig), { steps: p.steps });
  K.main = next;

  const nextRec = await rotRecKeys[i]!;
  const q = pop(nextRec, RR.id, OpType.RotateRecovery);
  await exec(RR, OpType.RotateRecovery, enc.rotate(pubHex(nextRec), q.sig), { steps: q.steps });

  // startRecovery with the recovery key, then the main key cancels it.
  const newMain = await recMains[i]!;
  const acct = await vault.read.getAccount([R.id]);
  const leaf = Number(acct.recoveryNextLeaf);
  const np = pop(newMain, R.id, OpType.StartRecovery);
  const data = encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [R.w.account.address, pubHex(newMain)]);
  const msg = opDigest({ chainId: CHAIN_ID, vault: V, accountId: R.id, keyEpoch: BigInt(acct.keyEpoch), leaf, opType: OpType.StartRecovery, deadline: DL, opData: bytes(data) });
  const sig = R.rec.sign(leaf, msg);
  const args = [R.id, R.w.account.address, pubHex(newMain), np.sig, DL, toHex(sig)] as const;
  const est = await publicClient.estimateContractGas({ address: V, abi: vault.abi, functionName: "startRecovery", args, account: R.w.account });
  const r = await publicClient.waitForTransactionReceipt({ hash: await vault.write.startRecovery(args, { account: R.w.account, gas: est }) });
  if (r.status !== "success") throw new Error("startRecovery reverted at its own estimate");
  const st = steps(R.rec, sig, msg);
  record("StartRecovery", { est, used: r.gasUsed, body: null, steps: st + np.steps, opSteps: st, sigs: 2 });
  await exec(R, OpType.CancelRecovery, "0x");
  if (i % 50 === 49) console.log(`${i + 1} / ${SAMPLES} (rotations and recovery)`);
}
for (const w of workers) void w.terminate();

// ------------------------------------------------------------------ report
const roundUp = (x: number) => Math.ceil(x / 10_000) * 10_000;
// Gas per chain step: one slope fitted over all samples after removing each op's mean (the
// verifier code is the same for every op; pooling keeps the fit stable).
let sxy = 0;
let sxx = 0;
for (const ss of results.values()) {
  const mx = ss.reduce((a, s) => a + s.steps, 0) / ss.length;
  const my = ss.reduce((a, s) => a + Number(s.est), 0) / ss.length;
  for (const s of ss) {
    sxy += (s.steps - mx) * (Number(s.est) - my);
    sxx += (s.steps - mx) ** 2;
  }
}
const all = [...results.values()].flat();
const perStep = sxx === 0 ? 0 : Math.max(0, sxy / sxx);
let bad = false;
let warn = false;
let overheadWorst = 0;
const rows: Record<string, unknown>[] = [];
for (const [name, ss] of results) {
  const worst = Math.max(...ss.map((s) => Number(s.est) + perStep * (WORST_STEPS * s.sigs - s.steps)));
  const limit = roundUp((worst * GAS_MARGIN_PCT) / 100);
  for (const s of ss) {
    if (s.body !== null) overheadWorst = Math.max(overheadWorst, Number(s.est - s.body) + perStep * (WORST_STEPS - s.opSteps));
  }
  const op = name === "StartRecovery" ? null : (OpType as unknown as Record<string, number>)[name]!;
  const have = op === null ? START_RECOVERY_GAS : EXECUTE_GAS[op] ?? 0;
  if (have < worst) bad = true; // below the measured worst case itself
  else if (have < limit) warn = true; // inside the margin: re-check with the full sample count
  rows.push({
    op: name,
    samples: ss.length,
    estMax: Math.max(...ss.map((s) => Number(s.est))),
    usedMax: Math.max(...ss.map((s) => Number(s.used))),
    stepsMin: Math.min(...ss.map((s) => s.steps)),
    stepsMax: Math.max(...ss.map((s) => s.steps)),
    worstCase: Math.round(worst),
    suggested: limit,
    inApp: have,
    ok: have >= limit,
  });
}
const overhead = roundUp((overheadWorst * GAS_MARGIN_PCT) / 100);
if (EXECUTE_OVERHEAD_GAS < overheadWorst) bad = true;
else if (EXECUTE_OVERHEAD_GAS < overhead) warn = true;
console.table(rows);
console.log(`gas per W4 chain step (fit): ${perStep.toFixed(1)}; samples: ${all.length}`);
console.log(`execute() overhead without the op body: worst ${Math.round(overheadWorst)}, suggested ${overhead}, in app ${EXECUTE_OVERHEAD_GAS}`);
if (bad) {
  console.log("FAIL: app/src/lib/opGas.ts has a limit below the measured worst case.");
  process.exitCode = 1;
} else if (warn) {
  console.log("WARN: a limit in app/src/lib/opGas.ts is inside the 30% margin of this run; with few samples the fit is noisy, re-run with the default 300.");
}
