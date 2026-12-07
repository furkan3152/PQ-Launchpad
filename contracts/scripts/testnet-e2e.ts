/**
 * Qwaddle end-to-end test on Robinhood Chain testnet (chain id 46630), v4 contracts
 * (vault and factory from app/public/deployments/46630.json, Genesis from GENESIS or the
 * v4 default below; the script checks that Genesis belongs to that vault).
 *
 * Real LMS signatures, real transactions, eight independent wallets (A–H), each with its
 * own PQ account. Resumable: progress lives in ~/.qwaddle-testnet/e2e-state-<E2E_TAG>.json
 * (E2E_TAG defaults to v4). EOAs A–F are read from ~/.qwaddle-testnet/e2e-wallets.json and
 * the EOAs G and H from e2e-wallets-v3.json (both read only), so leftovers from earlier runs
 * are used before the deployer funds anything. The LMS masters of every account are new
 * for each tag and live in ~/.qwaddle-testnet/e2e-wallets-<E2E_TAG>.json (chmod 600).
 * Secrets are never printed.
 *
 * Env: RPC_URL (default: the public testnet RPC). With a proxied RPC, run Node with
 * NODE_USE_ENV_PROXY=1.
 *
 *   npx tsx scripts/testnet-e2e.ts            run (or resume) every scenario
 *   npx tsx scripts/testnet-e2e.ts probe      print on-chain state only
 *   npx tsx scripts/testnet-e2e.ts sweep      send leftover test wallet ETH back to the deployer
 *   npx tsx scripts/testnet-e2e.ts report [extra.md]   write docs/testnet-test-raporu.md
 *
 * Leaf safety: every LMS signature is recorded per (key, leaf) with its digest before it
 * leaves this process, and signing a different digest with a recorded leaf throws. The
 * next leaf of a key is max(on-chain counter, highest recorded leaf + 1), so a leaf that
 * was signed is never handed out again, landed or not. Signatures that are meant to fail
 * without reaching the op body use high "burn" leaves (>= 900) the normal sequence never
 * reaches. Account G is driven through the app's own code (app/src/lib/session.ts) with
 * an in-process stand-in for the signing worker and for localStorage.
 *
 * The test never sends a transaction from or to OWNER_WALLET and never touches the
 * factory admin role.
 */
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  decodeFunctionData,
  defineChain,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  nonceManager,
  parseAbi,
  parseEther,
  parseEventLogs,
  toHex,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import {
  KeyPurpose,
  OpType,
  buildTree,
  keyPopDigest,
  openPopDigest,
  opDigest,
  type LmsPrivateKey,
} from "@qwaddle/pq-signer";
import { collectionAbi, factoryAbi, vaultAbi } from "../../app/src/abi.generated.js";

// ------------------------------------------------------------------ config

const CHAIN_ID = 46630n;
const RPC = process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const EXPLORER = "https://explorer.testnet.chain.robinhood.com";
const DIR = "/root/.qwaddle-testnet";
const TAG = process.env.E2E_TAG ?? "v4";
const STATE_FILE = `${DIR}/e2e-state-${TAG}.json`;
const BASE_WALLETS_FILE = `${DIR}/e2e-wallets.json`;
/** EOAs G and H of the v3 run (read only; their LMS masters are not reused). */
const OLD_EOA_FILE = `${DIR}/e2e-wallets-v3.json`;
const WALLETS_FILE = `${DIR}/e2e-wallets-${TAG}.json`;
const DEPLOYMENT = JSON.parse(readFileSync(new URL("../../app/public/deployments/46630.json", import.meta.url), "utf8")) as {
  chainId: number;
  vault: Address;
  factory: Address;
  deployBlock: number;
};
const VAULT = DEPLOYMENT.vault.toLowerCase() as Address;
const FACTORY = DEPLOYMENT.factory.toLowerCase() as Address;
const GENESIS = (process.env.GENESIS ?? "0x94E665d3E68666aA8Fc223368B9Aa10ad8cf9530") as Address;
/** The previous (v3) vault: used only as a wrong-domain value in signatures. */
const OTHER_VAULT = "0x07595a9d1144a1e40d52b54269e39559881de890" as Address;
/** The owner's wallet: pending factory admin. Never sent from, never sent to. */
const OWNER_WALLET = "0x08b2b32E932D5f429073a441E6eFd8e3D42369b2".toLowerCase();
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const TREASURY_ID = 1n;
const NAMES = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
type Name = (typeof NAMES)[number];

const PRICE = parseEther("0.0014");
const LIST_PRICE = parseEther("0.0005");
const D_PRICE = parseEther("0.0006");
const FUND: Record<Name, bigint> = {
  A: parseEther("0.0059"), // 3 mints + the reverting 4th mint's value + gas
  B: parseEther("0.0031"), // 2 mints + gas (wrong-payment calls run before the mint)
  C: parseEther("0.0017"), // 1 mint + gas
  D: parseEther("0.0017"), // 1 mint + gas
  E: parseEther("0.0013"), // 1 buy + the reverting buy of the dead listing (0.0006 value) + gas
  F: parseEther("0.0003"), // gas only
  G: parseEther("0.0005"), // app flow: deposit 0.0002 + gas
  H: parseEther("0.0003"), // gas only (reveal, acceptCosigner, listing for E)
};
const MIN_DEPLOYER_RESERVE = parseEther("0.003");
/** Hard cap on what this run may spend in total (gas), checked at the end. */
const SPEND_CAP = parseEther("0.015");

const chain = defineChain({
  id: Number(CHAIN_ID),
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  contracts: { multicall3: { address: MULTICALL3 } },
});
const transport = http(RPC, { retryCount: 6, retryDelay: 1500, timeout: 60_000 });
const pub = createPublicClient({ chain, transport }) as PublicClient;
const ALL_ABI = [...vaultAbi, ...factoryAbi, ...collectionAbi] as unknown as Abi;
const VABI = vaultAbi as unknown as Abi;
const CABI = collectionAbi as unknown as Abi;
const FABI = factoryAbi as unknown as Abi;

// ------------------------------------------------------------------ persistence

type TxRec = {
  label: string;
  scenario: string;
  kind: string;
  hash: Hex;
  from?: string;
  status?: string;
  gasUsed?: string;
  gasUsedForL1?: string;
  effectiveGasPrice?: string;
  feeWei?: string;
  value?: string;
  block?: string;
};
type Result = { id: string; scenario: string; test: string; expected: string; actual: string; pass: boolean; txs: string[] };
type State = {
  done: Record<string, boolean>;
  txs: Record<string, TxRec>;
  results: Record<string, Result>;
  vals: Record<string, unknown>;
  sigs: Record<string, Record<string, string>>; // keyId -> leaf -> digest
  acct: Record<string, { id?: string }>;
  notes: string[];
};
type BaseWallets = Record<string, { privateKey: Hex; address: Address }>;
type V3Wallets = Record<string, { privateKey?: Hex; address?: Address; mainMaster: Hex; recMaster: Hex; extra: Record<string, Hex> }>;

function loadJson<T>(f: string, dflt: T): T {
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : dflt;
}
const st: State = loadJson<State>(STATE_FILE, { done: {}, txs: {}, results: {}, vals: {}, sigs: {}, acct: {}, notes: [] });
function save() {
  writeFileSync(STATE_FILE, JSON.stringify(st, (_k, v) => (typeof v === "bigint" ? `${v}n` : v), 2), { mode: 0o600 });
}
const big = (v: unknown): bigint => (typeof v === "string" && v.endsWith("n") ? BigInt(v.slice(0, -1)) : BigInt(v as never));
async function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (key in st.vals) {
    const v = st.vals[key];
    return (typeof v === "string" && /^-?\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v) as T;
  }
  const v = await fn();
  st.vals[key] = v as unknown;
  save();
  return v;
}

// ------------------------------------------------------------------ keys and wallets

const deployerJson = JSON.parse(readFileSync(`${DIR}/deployer.json`, "utf8")) as { privateKey: Hex; address: Address };
const deployer = privateKeyToAccount(deployerJson.privateKey);
const BASE = loadJson<BaseWallets>(BASE_WALLETS_FILE, {});
for (const [n, w] of Object.entries(loadJson<V3Wallets>(OLD_EOA_FILE, {}))) {
  if (!BASE[n] && w.privateKey && w.address) BASE[n] = { privateKey: w.privateKey, address: w.address };
}
const W: V3Wallets = loadJson<V3Wallets>(WALLETS_FILE, {});
function saveWallets() {
  writeFileSync(WALLETS_FILE, JSON.stringify(W, null, 2), { mode: 0o600 });
  chmodSync(WALLETS_FILE, 0o600);
}
function ensureWallets() {
  let changed = false;
  const fresh = () => toHex(randomBytes(32));
  for (const n of NAMES) {
    if (!W[n]) {
      // EOAs come from e2e-wallets.json (A–F) and e2e-wallets-v3.json (G, H); only a missing one is made here. LMS masters are always new.
      W[n] = { mainMaster: fresh(), recMaster: fresh(), extra: {} };
      if (!BASE[n]) {
        const pk = fresh();
        W[n]!.privateKey = pk;
        W[n]!.address = privateKeyToAccount(pk).address;
      }
      changed = true;
    }
  }
  const extras: [Name, string][] = [
    ["F", "newRec"],
    ["F", "recNewMain"],
    ["H", "evilRec"],
  ];
  for (const [n, x] of extras) {
    if (!W[n]!.extra[x]) {
      W[n]!.extra[x] = fresh();
      changed = true;
    }
  }
  if (changed) saveWallets();
}
ensureWallets();
const pkOf = (n: Name): Hex => W[n]!.privateKey ?? BASE[n]!.privateKey;
const acc = (n: Name): PrivateKeyAccount => privateKeyToAccount(pkOf(n));
const addr = (n: Name | "deployer"): Address => (n === "deployer" ? deployer.address : acc(n).address);
const wallet = (a: PrivateKeyAccount) => createWalletClient({ account: a, chain, transport });
for (const n of NAMES) if (addr(n).toLowerCase() === OWNER_WALLET) throw new Error("test wallet equals the owner wallet");

const treeCache = new Map<string, LmsPrivateKey>();
const unhex = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
function tree(master: Hex, purpose: KeyPurpose, epoch: bigint): LmsPrivateKey {
  const k = `${master}/${purpose}/${epoch}`;
  let t = treeCache.get(k);
  if (!t) {
    t = buildTree(unhex(master), purpose, CHAIN_ID, VAULT, epoch);
    treeCache.set(k, t);
  }
  return t;
}
const mainKey = (n: Name, epoch = 0n) => tree(W[n]!.mainMaster, KeyPurpose.Main, epoch);
const recKey = (n: Name) => tree(W[n]!.recMaster, KeyPurpose.Recovery, 0n);
const extraKey = (n: Name, x: string, purpose: KeyPurpose, epoch = 0n) => tree(W[n]!.extra[x]!, purpose, epoch);
const pubOf = (k: LmsPrivateKey): Hex => toHex(k.publicKey());
const keyId = (k: LmsPrivateKey) => toHex(k.I);

/** Signs `digest` with leaf `leaf`, refusing to ever sign two different digests with one leaf. */
function lmsSign(k: LmsPrivateKey, leaf: number, digest: Uint8Array): Hex {
  const id = keyId(k);
  const d = toHex(digest);
  st.sigs[id] ??= {};
  const prev = st.sigs[id]![String(leaf)];
  if (prev && prev !== d) throw new Error(`LEAF REUSE BLOCKED key ${id} leaf ${leaf}`);
  st.sigs[id]![String(leaf)] = d;
  save();
  return toHex(k.sign(leaf, digest));
}
/** First leaf above the on-chain counter and above every leaf this script ever signed (burn leaves excluded). */
function nextLeafFor(k: LmsPrivateKey, onchainNext: number): number {
  const used = Object.keys(st.sigs[keyId(k)] ?? {})
    .map(Number)
    .filter((l) => l < 900);
  return Math.max(onchainNext, used.length ? Math.max(...used) + 1 : 0);
}
function digestOf(accountId: bigint, keyEpoch: bigint, leaf: number, op: OpType, deadline: bigint, data: Hex, over: { chainId?: bigint; vault?: Address } = {}) {
  return opDigest({ chainId: over.chainId ?? CHAIN_ID, vault: over.vault ?? VAULT, accountId, keyEpoch, leaf, opType: op, deadline, opData: unhex(data) });
}
function openPops(main: LmsPrivateKey, rec: LmsPrivateKey, cosigner: Address): [Hex, Hex] {
  const d = openPopDigest({ chainId: CHAIN_ID, vault: VAULT, mainPub: main.publicKey(), recoveryPub: rec.publicKey(), cosigner });
  return [lmsSign(main, 0, d), lmsSign(rec, 0, d)];
}
function keyPop(k: LmsPrivateKey, accountId: bigint, op: OpType): Hex {
  return lmsSign(k, 0, keyPopDigest({ chainId: CHAIN_ID, vault: VAULT, accountId, opType: op, pub: k.publicKey() }));
}

const enc = {
  withdraw: (to: Address, amount: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount]),
  nft: (c: Address, id: bigint, to: Address) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "address" }], [c, id, to]),
  transfer: (c: Address, id: bigint, toAccount: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [c, id, toAccount]),
  list: (c: Address, id: bigint, price: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [c, id, price]),
  uint: (x: bigint) => encodeAbiParameters([{ type: "uint256" }], [x]),
  address: (a: Address) => encodeAbiParameters([{ type: "address" }], [a]),
  keyPair: (p: Hex, s: Hex) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [p, s]),
  recovery: (c: Address, p: Hex) => encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [c, p]),
};

// ------------------------------------------------------------------ chain helpers

const rv = <T>(fn: string, args: unknown[] = [], address: Address = VAULT, abi: Abi = VABI, blockNumber?: bigint) =>
  pub.readContract({ address, abi, functionName: fn, args, blockNumber } as never) as Promise<T>;
const rg = <T>(fn: string, args: unknown[] = [], blockNumber?: bigint) => rv<T>(fn, args, GENESIS, CABI, blockNumber);
type AccountView = {
  cosigner: Address;
  nextLeaf: number;
  recoveryNextLeaf: number;
  keyEpoch: number;
  listingGen: number;
  balance: bigint;
  main: { I: Hex; T: Hex };
  recovery: { I: Hex; T: Hex };
};
const getAccount = (id: bigint) => rv<AccountView>("getAccount", [id]);
const holdingsIds = async (id: bigint) => (await rv<{ collection: Address; tokenId: bigint }[]>("holdingsOf", [id])).map((h) => h.tokenId.toString()).sort();
const ownerOf = (id: bigint) => rg<Address>("ownerOf", [id]);
const ethBal = (a: Address) => pub.getBalance({ address: a });
const latestTs = async () => (await pub.getBlock({ blockTag: "latest" })).timestamp;
const parentBlockNumber = (blockNumber?: bigint) =>
  pub.readContract({ address: MULTICALL3, abi: parseAbi(["function getBlockNumber() view returns (uint256)"]), functionName: "getBlockNumber", blockNumber } as never) as Promise<bigint>;
const sameAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function errName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.signature ?? r.reason ?? "revert(no data)";
    return e.shortMessage;
  }
  return String(e);
}
function opErr(reason: Hex): string {
  if (reason === "0x") return "(empty)";
  try {
    return decodeErrorResult({ abi: ALL_ABI, data: reason }).errorName;
  } catch {
    return reason;
  }
}
function logsOf(r: TransactionReceipt, eventName: string) {
  return parseEventLogs({ abi: ALL_ABI, logs: r.logs, eventName } as never) as unknown as { args: Record<string, unknown>; address: Address }[];
}

function result(id: string, scenario: string, test: string, expected: string, actual: string, pass: boolean, txs: string[] = []) {
  st.results[id] = { id, scenario, test, expected, actual, pass, txs };
  save();
  console.log(`${pass ? "PASS" : "FAIL"} [${scenario}] ${test}: expected ${expected}, got ${actual}`);
}

type Call = { from: Address; address: Address; fn: string; args: unknown[]; value?: bigint; abi?: Abi };
async function simulate(call: Call): Promise<{ error: string | null; result?: unknown }> {
  try {
    const r = await pub.simulateContract({ account: call.from, address: call.address, abi: call.abi ?? ALL_ABI, functionName: call.fn, args: call.args, value: call.value } as never);
    return { error: null, result: (r as { result: unknown }).result };
  } catch (e) {
    return { error: errName(e) };
  }
}
/** Expects a call to revert with `expected` (eth_call). */
async function expectRevert(id: string, scenario: string, test: string, expected: string, call: Call) {
  const s = await simulate(call);
  const actual = s.error ?? "no revert";
  result(id, scenario, test, expected, actual, actual === expected);
  return actual;
}

/**
 * The deployer's nonce is shared with the reveal keeper, so a send from it can race the
 * keeper. A "nonce too low" or "replacement" error means the tx was not taken: retry.
 */
async function nonceRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const m = e instanceof BaseError ? `${e.shortMessage} ${e.details ?? ""}` : String(e);
      if (i >= 4 || !/nonce|replacement/i.test(m)) throw e;
      console.log(`  nonce clash, retrying (${m.slice(0, 80)})`);
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

function guardAddr(a: string) {
  if (a.toLowerCase() === OWNER_WALLET) throw new Error("refusing to touch the owner wallet");
}

async function waitRec(rec: TxRec) {
  const r = await pub.waitForTransactionReceipt({ hash: rec.hash, timeout: 240_000, pollingInterval: 1500 });
  const raw = (await pub.request({ method: "eth_getTransactionReceipt", params: [rec.hash] } as never)) as Record<string, string>;
  rec.status = r.status;
  rec.gasUsed = r.gasUsed.toString();
  rec.effectiveGasPrice = r.effectiveGasPrice.toString();
  rec.feeWei = (r.gasUsed * r.effectiveGasPrice).toString();
  rec.block = r.blockNumber.toString();
  rec.from = r.from;
  if (raw?.gasUsedForL1) rec.gasUsedForL1 = BigInt(raw.gasUsedForL1).toString();
  save();
  return r;
}
async function trackHash(label: string, scenario: string, kind: string, hash: Hex, value = 0n) {
  st.txs[label] = { label, scenario, kind, hash, value: value.toString() };
  save();
  console.log(`  tx ${label}: ${hash}`);
  return waitRec(st.txs[label]!);
}

/**
 * Sends a contract write once (idempotent by label) and waits for its receipt.
 * `expectFail` sends with a fixed gas limit so a reverting call still lands on-chain.
 */
async function send(label: string, scenario: string, kind: string, from: PrivateKeyAccount, call: Omit<Call, "from">, opts: { expectFail?: boolean; gas?: bigint } = {}) {
  guardAddr(from.address);
  guardAddr(call.address);
  let rec = st.txs[label];
  if (!rec) {
    let gas = opts.gas;
    if (!gas && !opts.expectFail) {
      const est = await pub.estimateContractGas({ account: from, address: call.address, abi: call.abi ?? ALL_ABI, functionName: call.fn, args: call.args, value: call.value } as never);
      gas = (est * 3n) / 2n;
    }
    const hash = await nonceRetry(() => wallet(from).writeContract({ address: call.address, abi: call.abi ?? ALL_ABI, functionName: call.fn, args: call.args, value: call.value, gas: gas ?? 1_500_000n } as never));
    return checkStatus(await trackHash(label, scenario, kind, hash, call.value ?? 0n), label, opts.expectFail);
  }
  return checkStatus(await waitRec(rec), label, opts.expectFail);
}
function checkStatus(r: TransactionReceipt, label: string, expectFail?: boolean) {
  if (!expectFail && r.status !== "success") throw new Error(`tx ${label} reverted: ${r.transactionHash}`);
  return r;
}
async function sendEth(label: string, scenario: string, from: PrivateKeyAccount, to: Address, value: bigint) {
  guardAddr(from.address);
  guardAddr(to);
  const rec = st.txs[label];
  if (rec) return waitRec(rec);
  const hash = await nonceRetry(() => wallet(from).sendTransaction({ to, value } as never));
  return trackHash(label, scenario, "eth transfer", hash, value);
}

/** Sends a call that must revert: checks the error with eth_call first, then lands it with a fixed gas limit. */
async function revertOnchain(id: string, scenario: string, test: string, expected: string, from: PrivateKeyAccount, call: Omit<Call, "from">, gas: bigint) {
  const label = `${id}-tx`;
  let simErr = st.vals[`sim:${label}`] as string | undefined;
  if (!st.txs[label]) {
    simErr = (await simulate({ ...call, from: from.address })).error ?? "no revert";
    st.vals[`sim:${label}`] = simErr;
    save();
    if (simErr !== expected) {
      result(id, scenario, test, `${expected}, tx reverted`, `eth_call: ${simErr} (tx not sent)`, false);
      return;
    }
  }
  const rc = await send(label, scenario, `${call.fn} (revert)`, from, call, { expectFail: true, gas });
  result(id, scenario, test, `${expected}, tx reverted`, `eth_call: ${simErr}, tx ${rc.status}, gas ${rc.gasUsed}`, simErr === expected && rc.status === "reverted", [label]);
}

async function step(name: string, fn: () => Promise<void>) {
  if (st.done[name]) return;
  console.log(`\n== ${name}`);
  await fn();
  st.done[name] = true;
  save();
}

// ------------------------------------------------------------------ PQ accounts

const idOf = (n: Name) => BigInt(st.acct[n]!.id!);

/** Main key of `n` for the account's current epoch, checked against the chain. */
async function currentMainKey(n: Name) {
  const a = await getAccount(idOf(n));
  const k = mainKey(n, BigInt(a.keyEpoch));
  if (!sameAddr(toHex(k.I), a.main.I)) throw new Error(`local key of ${n} does not match the chain`);
  return { k, a };
}

type Prepared = { leaf: number; deadline: string; epoch: number; sig: Hex; data: Hex; op: number };
/** Signs (op, data) for account `n` with a fresh leaf and a 30 minute deadline. Stable on resume. */
async function prepare(label: string, n: Name, op: OpType, data: Hex): Promise<Prepared> {
  const key = `prep:${label}`;
  const prev = st.vals[key] as Prepared | undefined;
  if (prev && (st.txs[label] || BigInt(prev.deadline) > (await latestTs()) + 120n)) return prev;
  const { k, a } = await currentMainKey(n);
  const leaf = nextLeafFor(k, a.nextLeaf);
  const deadline = (await latestTs()) + 1800n;
  const sig = lmsSign(k, leaf, digestOf(idOf(n), BigInt(a.keyEpoch), leaf, op, deadline, data));
  const p: Prepared = { leaf, deadline: deadline.toString(), epoch: a.keyEpoch, sig, data, op };
  st.vals[key] = p;
  save();
  return p;
}
const execArgs = (n: Name, p: Prepared) => [idOf(n), p.op, p.data, BigInt(p.deadline), p.sig];

/** Signs and sends execute() for `n` from its cosigner (or `from`). Throws on OpFailed unless `expectOpFailed`. */
async function exec(label: string, scenario: string, kind: string, n: Name, op: OpType, data: Hex, opts: { from?: PrivateKeyAccount; expectOpFailed?: boolean } = {}) {
  const p = await prepare(label, n, op, data);
  const r = await send(label, scenario, kind, opts.from ?? acc(n), { address: VAULT, fn: "execute", args: execArgs(n, p) });
  const failed = logsOf(r, "OpFailed");
  const used = logsOf(r, "LeafUsed");
  if (used.length !== 1 || Number(used[0]!.args.leaf) !== p.leaf) throw new Error(`${label}: LeafUsed missing or wrong`);
  if (failed.length && !opts.expectOpFailed) throw new Error(`${label}: OpFailed ${opErr(failed[0]!.args.reason as Hex)}`);
  return { r, p, opFailed: failed.length ? opErr(failed[0]!.args.reason as Hex) : null };
}

/** Burn-leaf signature for a call that must be rejected before the op body runs. */
function burnSign(n: Name, k: LmsPrivateKey, accountId: bigint, epoch: bigint, op: OpType, data: Hex, deadline: bigint, tag: string, over: { chainId?: bigint; vault?: Address } = {}) {
  const lk = `burn:${keyId(k)}:${tag}`;
  let leaf = st.vals[lk] as number | undefined;
  if (leaf === undefined) {
    const used = Object.keys(st.vals).filter((x) => x.startsWith(`burn:${keyId(k)}:`)).length;
    leaf = 900 + used;
    st.vals[lk] = leaf;
    st.vals[`${lk}:deadline`] = deadline.toString();
    save();
  }
  const dl = BigInt(st.vals[`${lk}:deadline`] as string);
  void n;
  return { sig: lmsSign(k, leaf, digestOf(accountId, epoch, leaf, op, dl, data, over)), leaf, deadline: dl };
}

async function checkAccounting(tag: string) {
  const total = await rv<bigint>("totalBalances");
  const n = await rv<bigint>("accountCount");
  let sum = 0n;
  for (let i = 1n; i <= n; i++) sum += (await getAccount(i)).balance;
  const held = await ethBal(VAULT);
  result(`acct-${tag}`, "muhasebe", `Bakiye tutarlılığı (${tag})`, "sum(balance) == totalBalances == vault ETH", `sum=${sum} total=${total} held=${held}`, sum === total && held === total);
}

// ------------------------------------------------------------------ scenarios

async function probe() {
  const [count, lc, tb, open, admin, pending] = await Promise.all([
    rv<bigint>("accountCount"),
    rv<bigint>("listingCount"),
    rv<bigint>("totalBalances"),
    rv<boolean>("launchesOpen", [], FACTORY, FABI),
    rv<Address>("admin", [], FACTORY, FABI),
    rv<Address>("pendingAdmin", [], FACTORY, FABI),
  ]);
  const t = await getAccount(1n);
  console.log({
    vault: VAULT,
    accountCount: count,
    listingCount: lc,
    totalBalances: tb,
    launchesOpen: open,
    admin,
    pendingAdmin: pending,
    genesis: { totalMinted: await rg("totalMinted"), commitCount: await rg("commitCount"), revealedBatches: await rg("revealedBatches") },
    treasury: { cosigner: t.cosigner, nextLeaf: t.nextLeaf, balance: t.balance },
    deployerBal: await ethBal(deployer.address),
    wallets: Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, { addr: addr(n), bal: await ethBal(addr(n)), id: st.acct[n]?.id }]))),
  });
}

async function s0Fund() {
  await step("0-start", async () => {
    st.vals["start.deployer"] = (await ethBal(deployer.address)).toString();
    st.vals["start.wallets"] = Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, (await ethBal(addr(n))).toString()])));
    st.vals["start.block"] = (await pub.getBlockNumber()).toString();
    const [admin, pending, open] = await Promise.all([
      rv<Address>("admin", [], FACTORY, FABI),
      rv<Address>("pendingAdmin", [], FACTORY, FABI),
      rv<boolean>("launchesOpen", [], FACTORY, FABI),
    ]);
    st.vals["start.factory"] = { admin, pending, open };
    save();
  });
  for (const n of NAMES) {
    await step(`fund-${n}`, async () => {
      const bal = await ethBal(addr(n));
      const need = FUND[n] - bal;
      if (need <= 0n) return;
      const dbal = await ethBal(deployer.address);
      if (dbal - need < MIN_DEPLOYER_RESERVE) throw new Error(`deployer too low to fund ${n}: ${dbal}`);
      await sendEth(`fund-${n}`, "0-fonlama", deployer, addr(n), need);
    });
  }
}

async function s1Open() {
  // The pairing attack needs H's keys before H's account exists.
  await step("1-pairing", async () => {
    const hm = mainKey("H");
    const hr = recKey("H");
    const evil = extraKey("H", "evilRec", KeyPurpose.Recovery);
    // Genuine pops for (H main, H rec, H). An attacker swaps in his own recovery key and signs that one himself.
    const [mainPop] = openPops(hm, hr, addr("H"));
    const evilPop = lmsSign(evil, 0, openPopDigest({ chainId: CHAIN_ID, vault: VAULT, mainPub: hm.publicKey(), recoveryPub: evil.publicKey(), cosigner: addr("B") }));
    await expectRevert("1-pair-swap", "1", "H'nin ana anahtar kanıtı, başka bir kurtarma anahtarı ve başka cosigner (B) ile", "BadSignature", {
      from: addr("B"),
      address: VAULT,
      fn: "openAccount",
      args: [pubOf(hm), pubOf(evil), mainPop, evilPop],
    });
  });
  for (const n of NAMES.filter((x) => x !== "G")) {
    await step(`open-${n}`, async () => {
      const m = mainKey(n);
      const r = recKey(n);
      const [mp, rp] = openPops(m, r, addr(n));
      const rc = await send(`open-${n}`, "1", "openAccount", acc(n), { address: VAULT, fn: "openAccount", args: [pubOf(m), pubOf(r), mp, rp] });
      const id = logsOf(rc, "AccountOpened")[0]!.args.accountId as bigint;
      st.acct[n] = { id: id.toString() };
      save();
      const a = await getAccount(id);
      result(`1-open-${n}`, "1", `${n} PQ hesap açar (hesap ${id})`, "cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0, anahtar kayıtlı", `cosigner=${sameAddr(a.cosigner, addr(n))} nextLeaf=${a.nextLeaf} rec=${a.recoveryNextLeaf} epoch=${a.keyEpoch} keyUsed=${await rv<boolean>("isKeyUsed", [pubOf(m)])}`, sameAddr(a.cosigner, addr(n)) && a.nextLeaf === 1 && a.recoveryNextLeaf === 1 && a.keyEpoch === 0, [`open-${n}`]);
    });
  }
  await step("1-attacks", async () => {
    const m = mainKey("A");
    const r = recKey("A");
    const args = [pubOf(m), pubOf(r), ...openPops(m, r, addr("A"))];
    await expectRevert("1-foreign-pop", "1", "B, A'nın (A cüzdanına bağlı) açılış kanıtlarını kendi cüzdanından gönderir", "BadSignature", { from: addr("B"), address: VAULT, fn: "openAccount", args });
    await revertOnchain("1-reuse-key", "1", "Kayıtlı anahtarlarla tekrar hesap açma (A, aynı kanıtlar)", "KeyAlreadyUsed", acc("A"), { address: VAULT, fn: "openAccount", args }, 1_500_000n);
  });
}

async function mintTx(n: Name, qty: bigint, label: string) {
  const rc = await send(label, "2", `mint x${qty}`, acc(n), { address: GENESIS, fn: "mint", args: [qty, idOf(n)], value: PRICE * qty });
  const ev = logsOf(rc, "NftMinted")[0]!;
  const first = ev.args.firstTokenId as bigint;
  return { rc, ids: Array.from({ length: Number(qty) }, (_, i) => (first + BigInt(i)).toString()) };
}
const tokens = () => (st.vals["tokens"] ??= {}) as Record<string, string[]>;

async function s2Mint() {
  await step("2-wrongpay", async () => {
    for (const [id, v, t] of [
      ["2-wrongpay-low", "0.0013", "Eksik ödeme (B, 1 adet, 0.0013 ETH)"],
      ["2-wrongpay-high", "0.0015", "Fazla ödeme (B, 1 adet, 0.0015 ETH)"],
    ] as const) {
      await expectRevert(id, "2", t, "WrongPayment", { from: addr("B"), address: GENESIS, fn: "mint", args: [1n, idOf("B")], value: parseEther(v) });
    }
  });
  await step("2-mint", async () => {
    await memo("2.treasuryBefore", async () => (await getAccount(1n)).balance);
    await memo("2.mintedBefore", () => rg<bigint>("totalMinted"));
    for (const [n, q] of [["B", 2n], ["A", 3n]] as [Name, bigint][]) {
      if (tokens()[n]) continue;
      tokens()[n] = (await mintTx(n, q, `mint-${n}`)).ids;
      save();
    }
  });
  await step("2-pending-list", async () => {
    // D mints one token and, right behind it from the same wallet, lists it with a signature
    // made before the mint landed. The list lands in the mint block or the target block, where
    // the seed cannot be stored yet: the vault must refuse it (OpFailed NotRevealed, leaf spent).
    const D = idOf("D");
    if (!st.txs["mint-D"]) {
      const expected = (await rg<bigint>("totalMinted")) + 1n;
      st.vals["2p.expected"] = expected.toString();
      const p = await prepare("list-D-pending", "D", OpType.List, enc.list(GENESIS, expected, LIST_PRICE));
      const a = acc("D");
      const nonce = await pub.getTransactionCount({ address: a.address, blockTag: "pending" });
      const gp = await pub.getGasPrice();
      const common = { chainId: Number(CHAIN_ID), type: "eip1559" as const, maxFeePerGas: gp * 2n, maxPriorityFeePerGas: 0n };
      const raw1 = await a.signTransaction({ ...common, nonce, to: GENESIS, value: PRICE, gas: 800_000n, data: encodeFunctionData({ abi: CABI, functionName: "mint", args: [1n, D] } as never) });
      const raw2 = await a.signTransaction({ ...common, nonce: nonce + 1, to: VAULT, value: 0n, gas: 1_500_000n, data: encodeFunctionData({ abi: VABI, functionName: "execute", args: execArgs("D", p) } as never) });
      const h1 = await pub.sendRawTransaction({ serializedTransaction: raw1 });
      const h2 = await pub.sendRawTransaction({ serializedTransaction: raw2 });
      st.txs["mint-D"] = { label: "mint-D", scenario: "2", kind: "mint x1", hash: h1, value: PRICE.toString() };
      st.txs["list-D-pending"] = { label: "list-D-pending", scenario: "2", kind: "execute List (OpFailed)", hash: h2, value: "0" };
      save();
      console.log(`  tx mint-D: ${h1}\n  tx list-D-pending: ${h2}`);
    }
    const mrc = checkStatus(await waitRec(st.txs["mint-D"]!), "mint-D");
    const lrc = await waitRec(st.txs["list-D-pending"]!);
    const id = logsOf(mrc, "NftMinted")[0]!.args.firstTokenId as bigint;
    tokens().D = [id.toString()];
    save();
    const p = st.vals["prep:list-D-pending"] as Prepared;
    const failed = logsOf(lrc, "OpFailed").map((l) => opErr(l.args.reason as Hex));
    const leafUsed = logsOf(lrc, "LeafUsed").map((l) => Number(l.args.leaf));
    const listed = logsOf(lrc, "Listed").length;
    const revAtMint = await rg<boolean>("isRevealed", [id], mrc.blockNumber);
    const target = mrc.blockNumber + 1n;
    const a = await getAccount(D);
    result(
      "2-pending-list",
      "2",
      `D token #${id}'i mint eder ve hemen arkasından (aynı cüzdan, sıradaki nonce) listeler; mint L2 ${mrc.blockNumber}, hedef L2 ${target}, listeleme L2 ${lrc.blockNumber}`,
      `listeleme hedef bloktan önce/hedef blokta, tx başarılı, OpFailed(NotRevealed), LeafUsed(${p.leaf}), listing yok, isRevealed(mint bloğu)=false`,
      `tx ${lrc.status}, OpFailed=${failed.join(",") || "yok"}, LeafUsed=${leafUsed.join(",") || "yok"}, Listed=${listed}, activeListing=${await rv<bigint>("activeListing", [GENESIS, id])}, isRevealed(mint bloğu)=${revAtMint}, nextLeaf=${a.nextLeaf}, beklenen token=${st.vals["2p.expected"]}`,
      lrc.status === "success" && lrc.blockNumber <= target && failed.join() === "NotRevealed" && leafUsed.join() === String(p.leaf) && listed === 0 && !revAtMint && a.nextLeaf === p.leaf + 1 && String(id) === st.vals["2p.expected"],
      ["mint-D", "list-D-pending"],
    );
    if (listed) {
      // The race was lost (the list landed after the target block): take the listing down so later steps hold.
      const lid = logsOf(lrc, "Listed")[0]!.args.listingId as bigint;
      await exec("cancel-D-pending", "2", "execute Cancel", "D", OpType.Cancel, enc.uint(lid));
    }
    // The burnt leaf is never used again: the script's guard refuses a new message on it,
    // the app's leaf picker starts above it, and the chain refuses the same signature.
    let refused = "imzaladı";
    try {
      const { k } = await currentMainKey("D");
      lmsSign(k, p.leaf, digestOf(D, BigInt(a.keyEpoch), p.leaf, OpType.List, BigInt(p.deadline), enc.list(GENESIS, id, LIST_PRICE * 2n)));
    } catch (e) {
      refused = (e as Error).message.split(" key ")[0]!;
    }
    const m = await app();
    const appNext = m.keystore.nextSafeLeaf(keyId(mainKey("D")), a.nextLeaf);
    result("2-pending-guard", "2", `Yakılan leaf ${p.leaf} ile yeni bir mesaj (aynı token, başka fiyat) imzalanmak istenir; uygulamanın leaf seçicisi (keystore.nextSafeLeaf)`, `betik: LEAF REUSE BLOCKED; uygulama > ${p.leaf}`, `betik: ${refused}; uygulama: ${appNext} (zincir nextLeaf ${a.nextLeaf})`, refused === "LEAF REUSE BLOCKED" && appNext > p.leaf);
    await revertOnchain("2-pending-replay", "2", `NotRevealed ile yakılan leaf ${p.leaf} imzasının aynen tekrarı`, "BadLeaf", acc("D"), { address: VAULT, fn: "execute", args: execArgs("D", p) }, 1_500_000n);
  });
  await step("2-limits", async () => {
    await revertOnchain("2-walletlimit", "2", "A'nın 4. mint'i (cüzdan başı 3)", "WalletLimit", acc("A"), { address: GENESIS, fn: "mint", args: [1n, idOf("A")], value: PRICE }, 600_000n);
    // There is no per-account limit any more (mintedTo was removed): maxPerWallet counts
    // mints by the sending wallet only, so a stranger cannot use up an account's allowance.
  });
  await step("2-commit-reveal", async () => {
    // C mints last, so its batch is the newest commit and nothing auto-reveals it.
    if (!tokens().C) {
      tokens().C = (await mintTx("C", 1n, "mint-C")).ids;
      save();
    }
    const rc = await waitRec(st.txs["mint-C"]!);
    const id = BigInt(tokens().C![0]!);
    const mintBlock = rc.blockNumber;
    const parentAtMint = await parentBlockNumber(mintBlock);
    const atMint = async (fn: string) => {
      try {
        await rg(fn, [id], mintBlock);
        return "no revert";
      } catch (e) {
        return errName(e);
      }
    };
    const [t0, s0, u0] = [await atMint("traitsOf"), await atMint("seedOf"), await atMint("tokenURI")];
    const r0 = await rg<boolean>("isRevealed", [id], mintBlock);
    result("2-cr-mintblock", "2", `C'nin token #${id}'i: mint bloğunda (L2 ${mintBlock}, Solidity block.number ${parentAtMint}) traitsOf / seedOf / tokenURI / isRevealed`, "NotRevealed / NotRevealed / NotRevealed / false", `${t0} / ${s0} / ${u0} / ${r0}`, t0 === "NotRevealed" && s0 === "NotRevealed" && u0 === "NotRevealed" && !r0, ["mint-C"]);
    const commitsBefore = await rg<bigint>("commitCount");
    const revealedBefore = await rg<bigint>("revealedBatches");
    st.vals["cr.commits"] = commitsBefore.toString();
    st.vals["cr.revealedBefore"] = revealedBefore.toString();
    // The seed is stored only by a later mint, transfer, vault touch or reveal() within 256
    // L2 blocks of the target (else the batch gets the fallback traits). Wait for the target
    // L2 block to exist, check the token still reads NotRevealed, then H calls reveal().
    const [, target] = await rg<[bigint, bigint, Hex, boolean]>("commitOf", [commitsBefore - 1n]);
    const t0ms = Date.now();
    while ((await pub.getBlockNumber({ cacheTime: 0 })) < target && Date.now() - t0ms < 5 * 60_000) {
      await new Promise((r) => setTimeout(r, 1000));
    }
    let pending = "no revert";
    try {
      await rg("traitsOf", [id]);
    } catch (e) {
      pending = errName(e);
    }
    const r1 = await rg<boolean>("isRevealed", [id]);
    pending += `, isRevealed=${r1}`;
    st.vals["cr.wait"] = `${Math.round((Date.now() - t0ms) / 1000)}s until L2 block ${target}`;
    save();
    result("2-cr-pending", "2", `Hedef blok (L2 ${target}) oluştu, reveal() çağrılmadı: traitsOf(#${id})`, "NotRevealed (seed henüz saklanmadı)", `${pending} (${st.vals["cr.wait"]})`, (pending.startsWith("NotRevealed") && !r1) || revealedBefore >= commitsBefore, ["mint-C"]);
    // reveal() is public: H stores the pending seeds. A reveal mined in the target block itself
    // stores nothing, so send again (at most twice more) until revealedBatches goes up.
    let rrc = await send("reveal-H", "2", "reveal()", acc("H"), { address: GENESIS, fn: "reveal", args: [10n] });
    for (let k = 1; k < 3 && (await rg<bigint>("revealedBatches", [], rrc.blockNumber)) < commitsBefore; k++) {
      rrc = await send(`reveal-H-${k}`, "2", "reveal() (tekrar)", acc("H"), { address: GENESIS, fn: "reveal", args: [10n] });
    }
    const revealed = logsOf(rrc, "Revealed").map((l) => `batch ${l.args.batch} (ilk token ${l.args.firstId})`);
    const revealedAfter = await rg<bigint>("revealedBatches");
    let traits: bigint[] | null = null;
    try {
      traits = await rg<bigint[]>("traitsOf", [id]);
    } catch {
      traits = null;
    }
    const [, , storedSeed, missed] = await rg<[bigint, bigint, Hex, boolean]>("commitOf", [commitsBefore - 1n]);
    const r2 = await rg<boolean>("isRevealed", [id]);
    result("2-cr-reveal", "2", "H (mint etmeyen herhangi biri) reveal(10) çağırır", `revealedBatches=${commitsBefore}, batch seed saklı (missed=false), isRevealed=true, traitsOf okunur`, `H'nin tx'indeki Revealed: ${revealed.join(", ") || "yok (batch'i başka bir işlem saklamış)"}; revealedBatches ${revealedBefore} -> ${revealedAfter}; seed=${storedSeed.slice(0, 10)}…, missed=${missed}, isRevealed=${r2}; traits=${traits ? `[${traits}]` : "NotRevealed"}`, revealedAfter >= commitsBefore && !!traits && r2 && !missed && BigInt(storedSeed) !== 0n, ["reveal-H"]);
    if (!traits) return;
    // A settled batch never changes: a second reveal and a later read give the same seed.
    const seedBefore = await rg<Hex>("seedOf", [id]);
    await send("reveal-H-again", "2", "reveal() (yine)", acc("H"), { address: GENESIS, fn: "reveal", args: [10n] });
    const seedAfter = await rg<Hex>("seedOf", [id]);
    const traitsAfter = await rg<bigint[]>("traitsOf", [id]);
    result("2-cr-final", "2", "İkinci reveal() sonrası seed ve trait'ler", "değişmez", `seed aynı=${seedBefore === seedAfter}; traits aynı=${String(traits) === String(traitsAfter)}`, seedBefore === seedAfter && String(traits) === String(traitsAfter), ["reveal-H-again"]);
  });
  await step("2-checks", async () => {
    const plan: [Name, number][] = [["A", 3], ["B", 2], ["C", 1], ["D", 1]];
    let paid = 0n;
    for (const [n, q] of plan) {
      paid += PRICE * BigInt(q);
      const h = await holdingsIds(idOf(n));
      const exp = [...tokens()[n]!].sort();
      const owners = await Promise.all(tokens()[n]!.map((t) => ownerOf(BigInt(t))));
      const ownAcc = await Promise.all(tokens()[n]!.map((t) => rv<bigint>("ownerAccount", [GENESIS, BigInt(t)])));
      const by = await rg<bigint>("mintedBy", [addr(n)]);
      const ok = JSON.stringify(h) === JSON.stringify(exp) && owners.every((o) => sameAddr(o, VAULT)) && ownAcc.every((x) => x === idOf(n)) && by === BigInt(q);
      result(`2-hold-${n}`, "2", `${n}: ${q} mint (token ${tokens()[n]!.join(",")})`, `holdings=[${exp}], ownerOf=vault, ownerAccount=${idOf(n)}, mintedBy=${q}`, `holdings=[${h}], ownerOf=${[...new Set(owners.map((o) => (sameAddr(o, VAULT) ? "vault" : o)))]}, ownerAccount=${[...new Set(ownAcc)]}, mintedBy=${by}`, ok, [`mint-${n}`]);
    }
    const before = await memo<bigint>("2.mintedBefore", async () => 0n);
    const after = await rg<bigint>("totalMinted");
    result("2-totalMinted", "2", "totalMinted artışı", `+7`, `${big(before)} -> ${after}`, after === big(before) + 7n);
    const tAfter = (await getAccount(1n)).balance;
    const tBefore = await memo<bigint>("2.treasuryBefore", async () => 0n);
    const fee = (paid * 250n) / 10_000n;
    result("2-treasury", "2", "Hazine (hesap 1, Genesis'in creator'ı) mint gelirinin tamamını alır", `+${paid} wei (ücret ${fee} + creator ${paid - fee})`, `+${tAfter - big(tBefore)} wei`, tAfter - big(tBefore) === paid);
    const tid = BigInt(tokens().A![0]!);
    const uri = await rg<string>("tokenURI", [tid]);
    let ok = false;
    let detail = "";
    try {
      const prefix = "data:application/json;base64,";
      if (!uri.startsWith(prefix)) throw new Error("prefix");
      const json = JSON.parse(Buffer.from(uri.slice(prefix.length), "base64").toString("utf8"));
      const ip = "data:image/svg+xml;base64,";
      const svg = Buffer.from(String(json.image).slice(ip.length), "base64").toString("utf8");
      const attrs = json.attributes as { trait_type: string; value: string }[];
      ok = String(json.image).startsWith(ip) && svg.startsWith("<svg") && svg.includes("</svg>") && attrs.length > 0;
      detail = `name="${json.name}", svg ${svg.length} bayt, ${attrs.length} trait: ${attrs.map((x) => `${x.trait_type}=${x.value}`).join("; ")}`;
    } catch (e) {
      detail = `parse error ${String(e)}`;
    }
    result("2-tokenURI", "2", `tokenURI(${tid}) eth_call`, "base64 JSON + SVG + trait'ler", detail, ok);
    await checkAccounting("mint");
  });
}

async function s3ListBuy() {
  await step("3-list", async () => {
    const X = BigInt(tokens().A![0]!);
    st.vals["X"] = X.toString();
    const data = enc.list(GENESIS, X, LIST_PRICE);
    const p = await prepare("list-X", "A", OpType.List, data);
    const args = execArgs("A", p);
    const A = idOf("A");
    // Attacks with A's genuine, not yet landed signature.
    await revertOnchain("4-tamper-price", "4", "A'nın gerçek imzası, opData'da fiyat 0.0005 -> 0.0000001 değiştirilmiş", "BadSignature", acc("A"), { address: VAULT, fn: "execute", args: [A, OpType.List, enc.list(GENESIS, X, parseEther("0.0000001")), BigInt(p.deadline), p.sig] }, 1_500_000n);
    await expectRevert("4-tamper-deadline", "4", "A'nın gerçek imzası, deadline +1 gün uzatılmış", "BadSignature", { from: addr("A"), address: VAULT, fn: "execute", args: [A, OpType.List, data, BigInt(p.deadline) + 86_400n, p.sig] });
    const flipped = (p.sig.slice(0, 100) + (p.sig[100] === "0" ? "1" : "0") + p.sig.slice(101)) as Hex;
    await expectRevert("4-tamper-sig", "4", "A'nın imzasında tek bir hex hanesi değiştirilmiş", "BadSignature", { from: addr("A"), address: VAULT, fn: "execute", args: [A, OpType.List, data, BigInt(p.deadline), flipped] });
    await expectRevert("4-optype", "4", "Aynı imza/veri başka op tipiyle (List imzası TransferNft olarak)", "BadSignature", { from: addr("A"), address: VAULT, fn: "execute", args: [A, OpType.TransferNft, data, BigInt(p.deadline), p.sig] });
    await revertOnchain("4-notcosigner", "4", "B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir", "NotCosigner", acc("B"), { address: VAULT, fn: "execute", args }, 1_500_000n);
    await expectRevert("4-crossacct", "4", "A'nın imzası B'nin hesap id'siyle (B cüzdanından)", "BadSignature", { from: addr("B"), address: VAULT, fn: "execute", args: [idOf("B"), OpType.List, data, BigInt(p.deadline), p.sig] });
    const { r } = await exec("list-X", "3", "execute List", "A", OpType.List, data);
    const lid = logsOf(r, "Listed")[0]!.args.listingId as bigint;
    st.vals["listX.id"] = lid.toString();
    save();
    result("3-list", "3", `A token #${X}'i 0.0005 ETH'ye listeler (listing ${lid}, leaf ${p.leaf}, deadline +30 dk)`, "isListingValid=true", `isListingValid=${await rv<boolean>("isListingValid", [lid])}`, await rv<boolean>("isListingValid", [lid]), ["list-X"]);
  });
  await step("3-buy", async () => {
    const X = BigInt(st.vals["X"] as string);
    const lid = BigInt(st.vals["listX.id"] as string);
    const A = idOf("A");
    const E = idOf("E");
    const aBefore = await memo("3.aBefore", async () => (await getAccount(A)).balance);
    const tBefore = await memo("3.tBefore", async () => (await getAccount(1n)).balance);
    await expectRevert("3-price-high", "3", "Fazla msg.value ile satın alma (0.0006)", "WrongPrice", { from: addr("E"), address: VAULT, fn: "buy", args: [lid, E], value: parseEther("0.0006") });
    await revertOnchain("3-price-low", "3", "Eksik msg.value ile satın alma (0.0004)", "WrongPrice", acc("E"), { address: VAULT, fn: "buy", args: [lid, E], value: parseEther("0.0004") }, 400_000n);
    await send("buy-X", "3", "buy", acc("E"), { address: VAULT, fn: "buy", args: [lid, E], value: LIST_PRICE });
    const fee = (LIST_PRICE * 100n) / 10_000n;
    const roy = (LIST_PRICE * 500n) / 10_000n;
    const aAfter = (await getAccount(A)).balance;
    const tAfter = (await getAccount(1n)).balance;
    result("3-seller", "3", "A'nın vault bakiyesi", `+${LIST_PRICE - fee - roy} wei (fiyat - %1 ücret - %5 royalty)`, `+${aAfter - big(aBefore)} wei`, aAfter - big(aBefore) === LIST_PRICE - fee - roy, ["buy-X"]);
    result("3-treasury", "3", "Hazine ücret + royalty alır", `+${fee + roy} wei`, `+${tAfter - big(tBefore)} wei`, tAfter - big(tBefore) === fee + roy, ["buy-X"]);
    const own = await rv<bigint>("ownerAccount", [GENESIS, X]);
    const eh = await holdingsIds(E);
    const ah = await holdingsIds(A);
    result("3-move", "3", `NFT #${X} E'nin hesabına geçer, listing kapanır`, `ownerAccount=${E}, E'de var, A'da yok, isListingValid=false`, `ownerAccount=${own}, E=[${eh}], A=[${ah}], valid=${await rv<boolean>("isListingValid", [lid])}`, own === E && eh.includes(X.toString()) && !ah.includes(X.toString()) && !(await rv<boolean>("isListingValid", [lid])), ["buy-X"]);
    await checkAccounting("buy");
  });
}

async function s4Attacks() {
  await step("4-replay", async () => {
    const p = st.vals["prep:list-X"] as Prepared;
    await revertOnchain("4-replay", "4", "A'nın zincire inmiş list imzasının aynen tekrarı", "BadLeaf", acc("A"), { address: VAULT, fn: "execute", args: execArgs("A", p) }, 1_500_000n);
    await expectRevert("4-lowleaf", "4", "Kullanılmış leaf'in imzası başka op'a taşınır (withdraw)", "BadLeaf", { from: addr("A"), address: VAULT, fn: "execute", args: [idOf("A"), OpType.WithdrawEth, enc.withdraw(addr("A"), 1n), BigInt(p.deadline), p.sig] });
    const [pop0] = openPops(mainKey("A"), recKey("A"), addr("A")); // same digest as at open: no new leaf-0 message
    await expectRevert("4-leaf0", "4", "Leaf 0 (hesap açılış kanıtı) ile op", "BadLeaf", { from: addr("A"), address: VAULT, fn: "execute", args: [idOf("A"), OpType.WithdrawEth, enc.withdraw(addr("A"), 1n), BigInt(p.deadline), pop0] });
  });
  await step("4-expired", async () => {
    const { k, a } = await currentMainKey("A");
    const data = enc.withdraw(addr("A"), 1n);
    const past = (await latestTs()) - 60n;
    const s = burnSign("A", k, idOf("A"), BigInt(a.keyEpoch), OpType.WithdrawEth, data, past, "expired");
    await revertOnchain("4-expired", "4", `Süresi geçmiş deadline (blok zamanı - 60 s, leaf ${s.leaf})`, "Expired", acc("A"), { address: VAULT, fn: "execute", args: [idOf("A"), OpType.WithdrawEth, data, s.deadline, s.sig] }, 1_500_000n);
  });
  await step("4-forged", async () => {
    const a = await getAccount(idOf("A"));
    // Right shape (leaf, LM-OTS type, LMS type, 2508 bytes), random hashes.
    const leaf = a.nextLeaf + 50;
    const forged = Buffer.from(randomBytes(2508));
    forged.writeUInt32BE(leaf, 0);
    forged.writeUInt32BE(3, 4); // LMOTS_SHA256_N32_W4
    forged.writeUInt32BE(6, 40 + 32 * 67); // LMS_SHA256_M32_H10
    const sig = toHex(forged);
    st.vals["forged.sig.leaf"] = leaf;
    const deadline = (await latestTs()) + 1800n;
    const data = enc.withdraw(addr("A"), 1n);
    await revertOnchain("4-forged", "4", `Sahte imza (doğru biçim, rastgele hash'ler, leaf ${leaf})`, "BadSignature", acc("A"), { address: VAULT, fn: "execute", args: [idOf("A"), OpType.WithdrawEth, data, deadline, sig] }, 1_500_000n);
    const after = await getAccount(idOf("A"));
    result("4-forged-state", "4", "Sahte imzalı tx sonrası A'nın nextLeaf'i", `${a.nextLeaf} (değişmez)`, `${after.nextLeaf}`, after.nextLeaf === a.nextLeaf);
  });
  await step("4-domain", async () => {
    const { k, a } = await currentMainKey("A");
    const data = enc.list(GENESIS, BigInt(tokens().A![1]!), LIST_PRICE);
    const dl = (await latestTs()) + 3600n;
    const A = idOf("A");
    const cases: [string, string, { chainId?: bigint; vault?: Address }, bigint][] = [
      ["4-dom-chain", "chainId 31337 için imza", { chainId: 31337n }, BigInt(a.keyEpoch)],
      ["4-dom-vault", "Başka vault adresi (v3 vault) için imza", { vault: OTHER_VAULT }, BigInt(a.keyEpoch)],
      ["4-dom-epoch", "keyEpoch+1 için imza", {}, BigInt(a.keyEpoch) + 1n],
    ];
    for (const [id, t, over, ep] of cases) {
      const s = burnSign("A", k, A, ep, OpType.List, data, dl, id, over);
      await expectRevert(id, "4", `${t} (leaf ${s.leaf})`, "BadSignature", { from: addr("A"), address: VAULT, fn: "execute", args: [A, OpType.List, data, s.deadline, s.sig] });
    }
  });
  await step("4-foreign", async () => {
    const { k, a } = await currentMainKey("B");
    const B = idOf("B");
    const Y = BigInt(tokens().A![1]!);
    const dl = (await latestTs()) + 3600n;
    for (const [id, t, op, data] of [
      ["4-foreign-list", `B, A'nın token #${Y}'sini kendi hesabından listeler`, OpType.List, enc.list(GENESIS, Y, LIST_PRICE)],
      ["4-foreign-unvault", `B, A'nın token #${Y}'sini kendi cüzdanına çıkarır`, OpType.UnvaultNft, enc.nft(GENESIS, Y, addr("B"))],
    ] as const) {
      const s = burnSign("B", k, B, BigInt(a.keyEpoch), op, data, dl, id);
      // A valid signature reaches the op body: the call succeeds, returns false and would emit OpFailed(NotHolder).
      const sim = await simulate({ from: addr("B"), address: VAULT, fn: "execute", args: [B, op, data, s.deadline, s.sig] });
      result(id, "4", `${t} (eth_call, leaf ${s.leaf})`, "execute false döner (op gövdesi NotHolder ile düşer), NFT yerinde", `error=${sim.error ?? "yok"}, sonuç=${String(sim.result)}, ownerAccount=${await rv<bigint>("ownerAccount", [GENESIS, Y])}`, sim.error === null && sim.result === false && (await rv<bigint>("ownerAccount", [GENESIS, Y])) === idOf("A"));
    }
  });
  await step("4-admin", async () => {
    await expectRevert("4-recordmint", "4", "Koleksiyon olmayan çağıran recordMint", "NotCollection", { from: addr("A"), address: VAULT, fn: "recordMint", args: [1n, 1n, idOf("A")] });
    await expectRevert("4-allow", "4", "Admin olmayan setCreatorAllowed", "NotAdmin", { from: addr("A"), address: FACTORY, fn: "setCreatorAllowed", args: [addr("A"), true], abi: FABI });
    await expectRevert("4-open", "4", "Admin olmayan openLaunches", "NotAdmin", { from: addr("A"), address: FACTORY, fn: "openLaunches", args: [], abi: FABI });
    await expectRevert("4-accept", "4", "Bekleyen admin olmayan cüzdan acceptAdmin", "NotAdmin", { from: addr("A"), address: FACTORY, fn: "acceptAdmin", args: [], abi: FABI });
    const cfg = { name: "Rogue", symbol: "RG", description: "x", baseURI: "ipfs://x/", maxSupply: 10n, price: 1n, maxPerWallet: 1n, startTime: 0n, endTime: 0n, royaltyBps: 500, creatorAccountId: idOf("A") };
    await expectRevert("4-create", "4", "Allowlist dışı cüzdan createCollection", "LaunchesClosed", { from: addr("A"), address: FACTORY, fn: "createCollection", args: [cfg], abi: FABI });
    await revertOnchain("4-allow-onchain", "4", "Admin olmayan setCreatorAllowed zincirde", "NotAdmin", acc("A"), { address: FACTORY, fn: "setCreatorAllowed", args: [addr("A"), true], abi: FABI }, 100_000n);
    const [admin, pending, open, allowed] = await Promise.all([
      rv<Address>("admin", [], FACTORY, FABI),
      rv<Address>("pendingAdmin", [], FACTORY, FABI),
      rv<boolean>("launchesOpen", [], FACTORY, FABI),
      rv<boolean>("allowedCreator", [addr("A")], FACTORY, FABI),
    ]);
    result("4-factory-state", "4", "Fabrika durumu değişmedi", "admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false, allowedCreator(A)=false", `admin=${sameAddr(admin, deployer.address) ? "deployer" : admin}, pendingAdmin=${sameAddr(pending, OWNER_WALLET) ? "sahip cüzdanı" : pending}, launchesOpen=${open}, allowed=${allowed}`, sameAddr(admin, deployer.address) && sameAddr(pending, OWNER_WALLET) && !open && !allowed);
  });
}

async function s5CancelOpFailed() {
  await step("5-cancel", async () => {
    const Z = BigInt(tokens().A![2]!);
    st.vals["Z"] = Z.toString();
    const r1 = await exec("list-Z", "5", "execute List", "A", OpType.List, enc.list(GENESIS, Z, parseEther("0.002")));
    const l1 = logsOf(r1.r, "Listed")[0]!.args.listingId as bigint;
    st.vals["listZ.id"] = l1.toString();
    save();
    // OpFailed: relisting a listed token. The signature verifies, so the leaf is spent and the tx succeeds.
    const before = await getAccount(idOf("A"));
    const r2 = await exec("relist-Z-opfailed", "5", "execute List (OpFailed)", "A", OpType.List, enc.list(GENESIS, Z, parseEther("0.003")), { expectOpFailed: true });
    const after = await getAccount(idOf("A"));
    const L = await rv<{ price: bigint }>("getListing", [l1]);
    result("5-opfailed", "5", `Listeli token'ı tekrar listeleme (leaf ${r2.p.leaf})`, `tx başarılı, OpFailed(AlreadyListed), LeafUsed(${r2.p.leaf}), nextLeaf ${before.nextLeaf} -> ${r2.p.leaf + 1}, eski listing aynı fiyatla geçerli`, `tx ${r2.r.status}, OpFailed(${r2.opFailed}), nextLeaf ${before.nextLeaf} -> ${after.nextLeaf}, listing #${l1} valid=${await rv<boolean>("isListingValid", [l1])} price=${L.price}`, r2.r.status === "success" && r2.opFailed === "AlreadyListed" && after.nextLeaf === r2.p.leaf + 1 && (await rv<boolean>("isListingValid", [l1])) && L.price === parseEther("0.002"), ["relist-Z-opfailed"]);
    // The script's own guard refuses another message on the spent leaf.
    let refused = "imzaladı";
    try {
      const { k } = await currentMainKey("A");
      lmsSign(k, r2.p.leaf, digestOf(idOf("A"), BigInt(after.keyEpoch), r2.p.leaf, OpType.Cancel, BigInt(r2.p.deadline), enc.uint(l1)));
    } catch (e) {
      refused = (e as Error).message.split(" key ")[0]!;
    }
    result("5-guard", "5", `Betik, harcanan leaf ${r2.p.leaf} ile başka bir mesaj (Cancel) imzalamaya çalışır`, "LEAF REUSE BLOCKED", refused, refused === "LEAF REUSE BLOCKED");
    await revertOnchain("5-burned-replay", "5", `OpFailed ile harcanan leaf ${r2.p.leaf} imzasının tekrar gönderilmesi`, "BadLeaf", acc("A"), { address: VAULT, fn: "execute", args: execArgs("A", r2.p) }, 1_500_000n);
    await exec("cancel-Z", "5", "execute Cancel", "A", OpType.Cancel, enc.uint(l1));
    const L1 = await rv<{ active: boolean }>("getListing", [l1]);
    result("5-cancel", "5", `A listing #${l1}'i iptal eder`, "active=false, isListingValid=false, activeListing=0", `active=${L1.active}, valid=${await rv<boolean>("isListingValid", [l1])}, activeListing=${await rv<bigint>("activeListing", [GENESIS, Z])}`, !L1.active && !(await rv<boolean>("isListingValid", [l1])) && (await rv<bigint>("activeListing", [GENESIS, Z])) === 0n, ["list-Z", "cancel-Z"]);
  });
  await step("5-buy-cancelled", async () => {
    // eth_call only; sent "from" the deployer because it holds the 0.002 ETH value the node checks for.
    const l1 = BigInt(st.vals["listZ.id"] as string);
    await expectRevert("5-buy-cancelled", "5", "İptal edilmiş listing'i satın alma (eth_call, değer için gönderen deployer)", "ListingInactive", { from: deployer.address, address: VAULT, fn: "buy", args: [l1, idOf("E")], value: parseEther("0.002") });
  });
}

async function s6TransferUnvault() {
  await step("6-transfer", async () => {
    const T = BigInt(tokens().B![0]!);
    st.vals["T6"] = T.toString();
    await exec("transfer-B-to-C", "6", "execute TransferNft", "B", OpType.TransferNft, enc.transfer(GENESIS, T, idOf("C")));
    const own = await rv<bigint>("ownerAccount", [GENESIS, T]);
    const ch = await holdingsIds(idOf("C"));
    const bh = await holdingsIds(idOf("B"));
    result("6-transfer", "6", `B token #${T}'yi C hesabına gönderir`, `ownerAccount=${idOf("C")}`, `ownerAccount=${own}, C=[${ch}], B=[${bh}]`, own === idOf("C") && ch.includes(T.toString()) && !bh.includes(T.toString()), ["transfer-B-to-C"]);
  });
  await step("6-unvault", async () => {
    const U = BigInt(tokens().C![0]!);
    st.vals["U6"] = U.toString();
    const before = await memo("6.cHoldBefore", async () => await holdingsIds(idOf("C")));
    await exec("unvault-C", "6", "execute UnvaultNft", "C", OpType.UnvaultNft, enc.nft(GENESIS, U, addr("C")));
    const o = await ownerOf(U);
    result("6-unvault", "6", `C token #${U}'yi kendi EOA'sına çıkarır`, "ownerOf=C cüzdanı, everLeft=true, ownerAccount=0", `ownerOf=${sameAddr(o, addr("C")) ? "C" : o}, everLeft=${await rg<boolean>("everLeft", [U])}, ownerAccount=${await rv<bigint>("ownerAccount", [GENESIS, U])}`, sameAddr(o, addr("C")) && (await rg<boolean>("everLeft", [U])) && (await rv<bigint>("ownerAccount", [GENESIS, U])) === 0n, ["unvault-C"]);
    await revertOnchain("6-direct-transfer", "6", `C, token #${U}'yi transferFrom ile doğrudan vault adresine gönderir`, "NoDirectDeposit", acc("C"), { address: GENESIS, fn: "transferFrom", args: [addr("C"), VAULT, U], abi: CABI }, 200_000n);
    await expectRevert("6-direct-safe", "6", "Aynısı safeTransferFrom ile", "NoDirectDeposit", { from: addr("C"), address: GENESIS, fn: "safeTransferFrom", args: [addr("C"), VAULT, U], abi: CABI });
    await expectRevert("6-deposit-thief", "6", "B, C'nin cüzdanındaki token'ı depositNFT ile kendi hesabına çekmeye çalışır (onay yok)", "ERC721InsufficientApproval", { from: addr("B"), address: VAULT, fn: "depositNFT", args: [GENESIS, U, idOf("B")] });
    await send("approve-C", "6", "ERC721 approve", acc("C"), { address: GENESIS, fn: "approve", args: [VAULT, U], abi: CABI });
    await expectRevert("6-deposit-thief-approved", "6", "Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT ile çeker", "ERC721IncorrectOwner", { from: addr("B"), address: VAULT, fn: "depositNFT", args: [GENESIS, U, idOf("B")] });
    await send("deposit-C", "6", "depositNFT", acc("C"), { address: VAULT, fn: "depositNFT", args: [GENESIS, U, idOf("C")] });
    const after = await holdingsIds(idOf("C"));
    result("6-deposit", "6", `C token #${U}'yi depositNFT ile geri koyar`, `ownerOf=vault, ownerAccount=${idOf("C")}, holdings=[${before}]`, `ownerOf=${sameAddr(await ownerOf(U), VAULT) ? "vault" : "?"}, ownerAccount=${await rv<bigint>("ownerAccount", [GENESIS, U])}, holdings=[${after}]`, sameAddr(await ownerOf(U), VAULT) && (await rv<bigint>("ownerAccount", [GENESIS, U])) === idOf("C") && JSON.stringify(after) === JSON.stringify(before), ["approve-C", "deposit-C"]);
  });
}

async function s7Withdraw() {
  await step("7-withdraw", async () => {
    const A = idOf("A");
    const balBefore = await memo("7.aVault", async () => (await getAccount(A)).balance);
    const amount = big(balBefore);
    const wBefore = await memo("7.aWallet", () => ethBal(addr("A")));
    const tbBefore = await memo("7.total", () => rv<bigint>("totalBalances"));
    const r = await exec("withdraw-A", "7", "execute WithdrawEth", "A", OpType.WithdrawEth, enc.withdraw(addr("A"), amount));
    const fee = r.r.gasUsed * r.r.effectiveGasPrice;
    const wAfter = await ethBal(addr("A"));
    const balAfter = (await getAccount(A)).balance;
    const tbAfter = await rv<bigint>("totalBalances");
    result("7-withdraw", "7", `A vault bakiyesinin tamamını (${amount} wei, satış geliri) EOA'sına çeker`, `vault -${amount}, cüzdan +${amount} - gas(${fee}), totalBalances -${amount}`, `vault ${balAfter - big(balBefore)}, cüzdan ${wAfter - big(wBefore)}, totalBalances ${tbAfter - big(tbBefore)}`, balAfter === 0n && wAfter === big(wBefore) + amount - fee && tbAfter === big(tbBefore) - amount, ["withdraw-A"]);
    await checkAccounting("withdraw");
  });
}

async function s8Rotate() {
  await step("8-rotate", async () => {
    const D = idOf("D");
    const T0 = BigInt(tokens().D![0]!);
    const pre = await exec("list-D-prerotate", "8", "execute List", "D", OpType.List, enc.list(GENESIS, T0, D_PRICE));
    const preId = logsOf(pre.r, "Listed")[0]!.args.listingId as bigint;
    st.vals["8.preId"] = preId.toString();
    const genBefore = await memo("8.genBefore", async () => (await getAccount(D)).listingGen);
    // A cosigner change proposed with the old key must die with it.
    await exec("propose-cosigner-D", "8", "execute SetCosigner (öneri)", "D", OpType.SetCosigner, enc.address(addr("B")));
    const pendBefore = await rv<Address>("pendingCosigner", [D]);
    const newKey = mainKey("D", 1n);
    const pop = keyPop(newKey, D, OpType.RotateKey);
    // A proof made for another purpose is not accepted for a rotation.
    await rotateWrongPop(D, newKey);
    await exec("rotate-D", "8", "execute RotateKey", "D", OpType.RotateKey, enc.keyPair(pubOf(newKey), pop));
    const a = await getAccount(D);
    result("8-rotate", "8", "D yeni anahtara döner (epoch 1, keyPopDigest kanıtı)", `keyEpoch=1, nextLeaf=1, main.I=${keyId(newKey)}`, `keyEpoch=${a.keyEpoch}, nextLeaf=${a.nextLeaf}, main.I=${a.main.I}`, a.keyEpoch === 1 && a.nextLeaf === 1 && sameAddr(a.main.I, keyId(newKey)), ["rotate-D"]);
    const pendAfter = await rv<Address>("pendingCosigner", [D]);
    result("8-pending-cleared", "8", "Rotasyondan önce D, B cüzdanını cosigner olarak önerir; rotasyon öneriyi siler", "önce pendingCosigner=B, sonra 0; cosigner hâlâ D", `önce ${sameAddr(pendBefore, addr("B")) ? "B" : pendBefore}, sonra ${pendAfter}, cosigner=${sameAddr(a.cosigner, addr("D")) ? "D" : a.cosigner}`, sameAddr(pendBefore, addr("B")) && /^0x0+$/.test(pendAfter) && sameAddr(a.cosigner, addr("D")), ["propose-cosigner-D", "rotate-D"]);
    await revertOnchain("8-accept-dead", "8", "B, rotasyonla silinen öneriyi acceptCosigner ile kabul etmeye çalışır", "NotCosigner", acc("B"), { address: VAULT, fn: "acceptCosigner", args: [D] }, 200_000n);
    result("8-listing-dead", "8", `Rotasyondan önceki listing #${preId}`, `isListingValid=false, listingGen ${genBefore} -> ${Number(genBefore) + 1}`, `isListingValid=${await rv<boolean>("isListingValid", [preId])}, listingGen ${genBefore} -> ${a.listingGen}`, !(await rv<boolean>("isListingValid", [preId])) && a.listingGen === Number(genBefore) + 1, ["list-D-prerotate", "rotate-D"]);
    await revertOnchain("8-buy-dead", "8", `E, rotasyon öncesi listing'i (#${preId}) satın almaya çalışır`, "ListingInactive", acc("E"), { address: VAULT, fn: "buy", args: [preId, idOf("E")], value: D_PRICE }, 400_000n);
    const ldata = enc.list(GENESIS, T0, parseEther("0.0008"));
    const dl = (await latestTs()) + 3600n;
    const old = mainKey("D", 0n);
    const s1 = burnSign("D", old, D, 1n, OpType.List, ldata, dl, "old-key-epoch1");
    await expectRevert("8-old-key", "8", `Eski anahtarla yeni epoch digest'i (leaf ${s1.leaf})`, "BadSignature", { from: addr("D"), address: VAULT, fn: "execute", args: [D, OpType.List, ldata, s1.deadline, s1.sig] });
    const s2 = burnSign("D", old, D, 0n, OpType.List, ldata, dl, "old-key-epoch0");
    await expectRevert("8-old-key-epoch0", "8", `Eski anahtarla eski epoch digest'i (leaf ${s2.leaf})`, "BadSignature", { from: addr("D"), address: VAULT, fn: "execute", args: [D, OpType.List, ldata, s2.deadline, s2.sig] });
    const r = await exec("list-D-newkey", "8", "execute List", "D", OpType.List, ldata);
    const lid = logsOf(r.r, "Listed")[0]!.args.listingId as bigint;
    st.vals["8.newId"] = lid.toString();
    result("8-newkey", "8", `Yeni anahtarla token #${T0} yeniden listelenir`, "yeni listing geçerli, eski geçersiz", `#${lid} valid=${await rv<boolean>("isListingValid", [lid])}, #${preId} valid=${await rv<boolean>("isListingValid", [preId])}`, (await rv<boolean>("isListingValid", [lid])) && !(await rv<boolean>("isListingValid", [preId])), ["list-D-newkey"]);
  });
}

/**
 * Rotation to a key whose proof was made for another purpose (RotateRecovery instead of
 * RotateKey). eth_call only, with a burn leaf: the signature verifies, so execute returns
 * false (the op body fails with BadSignature) and nothing changes. The throwaway key is
 * never registered, so its leaf 0 signs only this one wrong-purpose message.
 */
async function rotateWrongPop(D: bigint, _newKey: LmsPrivateKey) {
  const { k, a } = await currentMainKey("D");
  W.D!.extra.throwaway ??= toHex(randomBytes(32));
  saveWallets();
  const tk = extraKey("D", "throwaway", KeyPurpose.Main, 1n);
  const wrongPop = keyPop(tk, D, OpType.RotateRecovery);
  const data = enc.keyPair(pubOf(tk), wrongPop);
  const dl = (await latestTs()) + 3600n;
  const s = burnSign("D", k, D, BigInt(a.keyEpoch), OpType.RotateKey, data, dl, "rotate-wrong-purpose");
  const sim = await simulate({ from: addr("D"), address: VAULT, fn: "execute", args: [D, OpType.RotateKey, data, s.deadline, s.sig] });
  result("8-rotate-wrong-pop", "8", `RotateKey, yeni anahtarın kanıtı başka amaç (RotateRecovery) için imzalanmış (eth_call, leaf ${s.leaf})`, "execute false döner (op gövdesi BadSignature), anahtar değişmez", `error=${sim.error ?? "yok"}, sonuç=${String(sim.result)}`, sim.error === null && sim.result === false);
}

async function s9Cosigner() {
  await step("9-cosigner", async () => {
    const E = idOf("E");
    const X = BigInt(st.vals["X"] as string);
    const pre = await exec("list-E-precosigner", "9", "execute List", "E", OpType.List, enc.list(GENESIS, X, parseEther("0.0007")));
    const preId = logsOf(pre.r, "Listed")[0]!.args.listingId as bigint;
    st.vals["9.preId"] = preId.toString();
    const genBefore = await memo("9.genBefore", async () => (await getAccount(E)).listingGen);
    await exec("propose-cosigner-E", "9", "execute SetCosigner (öneri)", "E", OpType.SetCosigner, enc.address(addr("H")));
    const pending = await rv<Address>("pendingCosigner", [E]);
    result("9-propose", "9", "E, H cüzdanını cosigner olarak önerir", "pendingCosigner=H, cosigner hâlâ E, listing hâlâ geçerli", `pending=${sameAddr(pending, addr("H")) ? "H" : pending}, cosigner=${sameAddr(await rv<Address>("cosignerOf", [E]), addr("E")) ? "E" : "?"}, listing valid=${await rv<boolean>("isListingValid", [preId])}`, sameAddr(pending, addr("H")) && sameAddr(await rv<Address>("cosignerOf", [E]), addr("E")) && (await rv<boolean>("isListingValid", [preId])), ["propose-cosigner-E"]);
    // H cannot act before accepting.
    const data = enc.list(GENESIS, X, parseEther("0.0009"));
    const p = await prepare("list-E-via-H", "E", OpType.List, data);
    await expectRevert("9-h-before-accept", "9", "H, kabul etmeden E imzalı op gönderir", "NotCosigner", { from: addr("H"), address: VAULT, fn: "execute", args: execArgs("E", p) });
    await revertOnchain("9-wrong-accept", "9", "B (önerilmeyen cüzdan) acceptCosigner çağırır", "NotCosigner", acc("B"), { address: VAULT, fn: "acceptCosigner", args: [E] }, 200_000n);
    await send("accept-cosigner-H", "9", "acceptCosigner", acc("H"), { address: VAULT, fn: "acceptCosigner", args: [E] });
    const a = await getAccount(E);
    const ofH = await rv<bigint[]>("accountsOf", [addr("H")]);
    result("9-accept", "9", "H kabul eder", `cosignerOf(E)=H, pendingCosigner=0, accountsOf(H) ${E} içerir, listing #${preId} ölür (listingGen +1)`, `cosigner=${sameAddr(a.cosigner, addr("H")) ? "H" : a.cosigner}, pending=${await rv<Address>("pendingCosigner", [E])}, accountsOf(H)=[${ofH}], valid=${await rv<boolean>("isListingValid", [preId])}, listingGen ${genBefore} -> ${a.listingGen}`, sameAddr(a.cosigner, addr("H")) && /^0x0+$/.test(await rv<Address>("pendingCosigner", [E])) && ofH.includes(E) && !(await rv<boolean>("isListingValid", [preId])) && a.listingGen === Number(genBefore) + 1, ["accept-cosigner-H"]);
    await revertOnchain("9-old-wallet", "9", "E'nin eski cüzdanı E imzalı op'u gönderir", "NotCosigner", acc("E"), { address: VAULT, fn: "execute", args: execArgs("E", p) }, 1_500_000n);
    const r = await exec("list-E-via-H", "9", "execute List (H cüzdanından)", "E", OpType.List, data, { from: acc("H") });
    const lid = logsOf(r.r, "Listed")[0]!.args.listingId as bigint;
    st.vals["9.newId"] = lid.toString();
    result("9-new-wallet", "9", `H cüzdanı + E'nin LMS anahtarı: token #${X} yeniden listelenir`, "başarılı, listing geçerli", `#${lid} valid=${await rv<boolean>("isListingValid", [lid])}`, await rv<boolean>("isListingValid", [lid]), ["list-E-via-H"]);
  });
}

async function s10Recovery() {
  await step("10-rotate-recovery", async () => {
    const F = idOf("F");
    const newRec = extraKey("F", "newRec", KeyPurpose.Recovery);
    const pop = keyPop(newRec, F, OpType.RotateRecovery);
    await exec("rotate-recovery-F", "10", "execute RotateRecovery", "F", OpType.RotateRecovery, enc.keyPair(pubOf(newRec), pop));
    const a = await getAccount(F);
    result("10-rotate-recovery", "10", "F kurtarma anahtarını değiştirir (ROTATE_RECOVERY, keyPopDigest kanıtı)", `recovery.I=${keyId(newRec)}, recoveryNextLeaf=1`, `recovery.I=${a.recovery.I}, recoveryNextLeaf=${a.recoveryNextLeaf}`, sameAddr(a.recovery.I, keyId(newRec)) && a.recoveryNextLeaf === 1, ["rotate-recovery-F"]);
  });
  await step("10-recovery", async () => {
    const F = idOf("F");
    const delay = await rv<bigint>("RECOVERY_DELAY");
    const nm = extraKey("F", "recNewMain", KeyPurpose.Main, 1n);
    const newPub = pubOf(nm);
    const newPop = keyPop(nm, F, OpType.StartRecovery);
    const data = enc.recovery(addr("F"), newPub);
    const a = await getAccount(F);
    const dl = (await latestTs()) + 3600n;
    // Old recovery key (replaced above).
    const old = burnSign("F", recKey("F"), F, BigInt(a.keyEpoch), OpType.StartRecovery, data, dl, "old-recovery");
    await revertOnchain("10-old-recovery", "10", `Değiştirilen eski kurtarma anahtarıyla startRecovery (leaf ${old.leaf})`, "BadSignature", acc("B"), { address: VAULT, fn: "startRecovery", args: [F, addr("F"), newPub, newPop, old.deadline, old.sig] }, 1_500_000n);
    const newRec = extraKey("F", "newRec", KeyPurpose.Recovery);
    const exp = burnSign("F", newRec, F, BigInt(a.keyEpoch), OpType.StartRecovery, data, (await latestTs()) - 60n, "expired");
    await expectRevert("10-expired", "10", `Yeni kurtarma anahtarı, süresi geçmiş deadline (leaf ${exp.leaf})`, "Expired", { from: addr("B"), address: VAULT, fn: "startRecovery", args: [F, addr("F"), newPub, newPop, exp.deadline, exp.sig] });
    // Real start with the new recovery key, sent by B: no cosigner needed.
    let prep = st.vals["prep:startrecovery-F"] as { leaf: number; deadline: string; sig: Hex } | undefined;
    if (!prep || (!st.txs["startrecovery-F"] && BigInt(prep.deadline) < (await latestTs()) + 120n)) {
      const leaf = nextLeafFor(newRec, a.recoveryNextLeaf);
      const deadline = (await latestTs()) + 1800n;
      prep = { leaf, deadline: deadline.toString(), sig: lmsSign(newRec, leaf, digestOf(F, BigInt(a.keyEpoch), leaf, OpType.StartRecovery, deadline, data)) };
      st.vals["prep:startrecovery-F"] = prep;
      save();
    }
    const rc = await send("startrecovery-F", "10", "startRecovery", acc("B"), { address: VAULT, fn: "startRecovery", args: [F, addr("F"), newPub, newPop, BigInt(prep.deadline), prep.sig] });
    const p1 = await rv<{ newCosigner: Address; readyAt: bigint; newMain: { I: Hex } }>("getRecovery", [F]);
    const blk = await pub.getBlock({ blockNumber: rc.blockNumber });
    result("10-start", "10", `F'nin yeni kurtarma anahtarıyla recovery başlar (leaf ${prep.leaf}; B cüzdanı gönderir)`, `readyAt = blok zamanı + ${delay}s, newMain=${keyId(nm)}`, `readyAt fark=${p1.readyAt - blk.timestamp}s, newMain=${p1.newMain.I}, recoveryNextLeaf=${(await getAccount(F)).recoveryNextLeaf}`, p1.readyAt === blk.timestamp + delay && sameAddr(p1.newMain.I, keyId(nm)), ["startrecovery-F"]);
    await expectRevert("10-replay", "10", "Kullanılmış recovery imzasının tekrarı", "BadLeaf", { from: addr("C"), address: VAULT, fn: "startRecovery", args: [F, addr("F"), newPub, newPop, BigInt(prep.deadline), prep.sig] });
    await expectRevert("10-early", "10", "Gecikme dolmadan finalizeRecovery (yeni cosigner F)", "RecoveryNotReady", { from: addr("F"), address: VAULT, fn: "finalizeRecovery", args: [F] });
    await exec("cancelrecovery-F", "10", "execute CancelRecovery", "F", OpType.CancelRecovery, "0x");
    const p2 = await rv<{ readyAt: bigint }>("getRecovery", [F]);
    await expectRevert("10-norecovery", "10", "İptalden sonra finalizeRecovery", "NoRecovery", { from: addr("F"), address: VAULT, fn: "finalizeRecovery", args: [F] });
    const reuse = burnSign("F", newRec, F, BigInt(a.keyEpoch), OpType.StartRecovery, data, (await latestTs()) + 3600n, "reuse-newmain");
    await expectRevert("10-reuse-newmain", "10", `İptal edilen recovery'nin yeni ana anahtarıyla tekrar (leaf ${reuse.leaf})`, "KeyAlreadyUsed", { from: addr("C"), address: VAULT, fn: "startRecovery", args: [F, addr("F"), newPub, newPop, reuse.deadline, reuse.sig] });
    const af = await getAccount(F);
    result("10-final", "10", "F ana anahtarı recovery'yi iptal eder; son durum", "readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=2", `readyAt=${p2.readyAt}, cosigner=${sameAddr(af.cosigner, addr("F")) ? "F" : af.cosigner}, epoch=${af.keyEpoch}, recoveryNextLeaf=${af.recoveryNextLeaf}`, p2.readyAt === 0n && sameAddr(af.cosigner, addr("F")) && af.keyEpoch === 0 && af.recoveryNextLeaf === 2, ["cancelrecovery-F"]);
  });
}

// ------------------------------------------------------------------ app code (account G)

type AppMods = {
  session: typeof import("../../app/src/lib/session.js");
  market: typeof import("../../app/src/lib/market.js");
  home: typeof import("../../app/src/lib/home.js");
  keystore: typeof import("../../app/src/lib/keystore.js");
  pq: typeof import("../../app/src/lib/pq.js");
  chain: typeof import("../../app/src/lib/chain.js");
};
let appMods: AppMods | null = null;
/** Labels for the next transactions the app sends, in order. */
const appLabels: string[] = [];
/**
 * Loads the app's modules unchanged, with stand-ins for what the browser and Vite give
 * them: import.meta.env (rewritten by a loader hook in app/src/lib only), the signing
 * Web Worker (run in-process), localStorage (kept in the state file) and the relative
 * fetch of /deployments/<chainId>.json.
 */
async function app(): Promise<AppMods> {
  if (appMods) return appMods;
  (globalThis as Record<string, unknown>).__QWADDLE_ENV__ = {
    VITE_CHAIN_ID: String(CHAIN_ID),
    VITE_RPC_URL: RPC,
    VITE_EXPLORER_URL: EXPLORER,
    VITE_CHAIN_NAME: "Robinhood Chain Testnet",
  };
  const hook = `export async function load(url, ctx, next) {
    const r = await next(url, ctx);
    if (url.includes("/app/src/lib/") && r.source != null) {
      return { ...r, source: String(r.source).replaceAll("import.meta.env", "globalThis.__QWADDLE_ENV__") };
    }
    return r;
  }`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/deployments/")) {
      return new Response(readFileSync(new URL(`../../app/public${input}`, import.meta.url), "utf8"), { status: 200 });
    }
    return realFetch(input, init);
  }) as typeof fetch;
  const store = new Map<string, string>(Object.entries((st.vals["app.localStorage"] as Record<string, string>) ?? {}));
  const persist = () => {
    st.vals["app.localStorage"] = Object.fromEntries(store);
    save();
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
        persist();
      },
      removeItem: (k: string) => {
        store.delete(k);
        persist();
      },
    },
  });
  // The signing worker runs in-process: `self` is its scope, `Worker` the page's handle.
  let page: { onmessage: ((e: { data: unknown }) => void) | null } | null = null;
  const scope = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (data: unknown) => setImmediate(() => page?.onmessage?.({ data })),
  };
  (globalThis as Record<string, unknown>).self = scope;
  (globalThis as Record<string, unknown>).Worker = class {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor() {
      page = this as never;
    }
    postMessage(data: unknown) {
      setImmediate(() => scope.onmessage?.({ data }));
    }
  };
  await import("../../app/src/lib/signer.worker.js");
  appMods = {
    session: await import("../../app/src/lib/session.js"),
    market: await import("../../app/src/lib/market.js"),
    home: await import("../../app/src/lib/home.js"),
    keystore: await import("../../app/src/lib/keystore.js"),
    pq: await import("../../app/src/lib/pq.js"),
    chain: await import("../../app/src/lib/chain.js"),
  };
  return appMods;
}
/** The app's own read client (chain.publicReader). */
async function appReader() {
  const m = await app();
  const r = await m.chain.publicReader();
  if (!sameAddr(r.deployment.vault, VAULT) || r.chainId !== Number(CHAIN_ID)) throw new Error("app reader points elsewhere");
  return r;
}
/** A connected-wallet Chain for the app, backed by a local key; every tx it sends is recorded. */
async function appChain(n: Name, scenario: string) {
  const r = await appReader();
  const account = privateKeyToAccount(pkOf(n), { nonceManager });
  const wc = wallet(account);
  const orig = wc.writeContract.bind(wc);
  (wc as unknown as { writeContract: unknown }).writeContract = async (args: Record<string, unknown>) => {
    guardAddr(String(args.address));
    const label = appLabels.shift() ?? `app-${n}-${Date.now()}`;
    // The app passes its address as `account` (a browser wallet signs); sign locally instead.
    const hash = await orig({ ...args, account } as never);
    st.txs[label] = { label, scenario, kind: `app: ${String(args.functionName)}`, hash, value: String(args.value ?? 0n) };
    save();
    console.log(`  tx ${label} (app): ${hash}`);
    return hash;
  };
  return { ...r, account: account.address, walletClient: wc };
}
const appLog = (s: string) => console.log(`  app: ${s}`);

async function s11App() {
  await step("11-app-open", async () => {
    const m = await app();
    const c = await appChain("G", "11");
    if (!st.txs["app-open-G"]) appLabels.push("app-open-G");
    const out = await m.session.openAccount(c as never, unhex(W.G!.mainMaster), unhex(W.G!.recMaster), appLog);
    appLabels.length = 0;
    await waitRec(st.txs["app-open-G"]!);
    st.acct.G = { id: out.accountId.toString() };
    save();
    const a = await getAccount(out.accountId);
    result("11-open", "11", `G hesabını uygulamanın kendi koduyla açar (session.openAccount, hesap ${out.accountId})`, "cosigner=G, nextLeaf=1, main.I = betiğin bağımsız türettiği anahtar", `cosigner=${sameAddr(a.cosigner, addr("G"))}, nextLeaf=${a.nextLeaf}, main.I eşleşir=${sameAddr(a.main.I, keyId(mainKey("G")))}`, sameAddr(a.cosigner, addr("G")) && a.nextLeaf === 1 && sameAddr(a.main.I, keyId(mainKey("G"))), ["app-open-G"]);
  });
  await step("11-app-deposit", async () => {
    const m = await app();
    const c = await appChain("G", "11");
    if (!st.txs["app-deposit-G"]) {
      appLabels.push("app-deposit-G");
      await m.session.depositETH(c as never, idOf("G"), parseEther("0.0002"));
    }
    await waitRec(st.txs["app-deposit-G"]!);
    const a = await getAccount(idOf("G"));
    result("11-deposit", "11", "G, session.depositETH ile 0.0002 ETH yatırır", "balance=0.0002 ETH", `balance=${a.balance}`, a.balance === parseEther("0.0002"), ["app-deposit-G"]);
  });
  await step("11-app-preflight", async () => {
    const m = await app();
    const c = await appChain("G", "11");
    const G = idOf("G");
    const key = await m.session.unlockMainKey(c as never, unhex(W.G!.mainMaster), G);
    const before = await getAccount(G);
    const recBefore = localStorage.getItem(`qwaddle:leaf:${key.keyId.toLowerCase()}`);
    let msg = "no error";
    try {
      await m.session.execute(c as never, key, G, OpType.WithdrawEth, enc.withdraw(addr("G"), parseEther("0.0003")), appLog);
    } catch (e) {
      msg = (e as Error).message;
    }
    const after = await getAccount(G);
    const recAfter = localStorage.getItem(`qwaddle:leaf:${key.keyId.toLowerCase()}`);
    result("11-preflight", "11", "session.execute: bakiyeden fazla çekim (0.0003, bakiye 0.0002)", "imzalamadan önce reddedilir, leaf harcanmaz", `"${msg}"; nextLeaf ${before.nextLeaf} -> ${after.nextLeaf}; yerel leaf kaydı ${recBefore} -> ${recAfter}`, /Nothing was signed/.test(msg) && after.nextLeaf === before.nextLeaf && recBefore === recAfter);
  });
  await step("11-app-race", async () => {
    const m = await app();
    const c = await appChain("G", "11");
    const G = idOf("G");
    const key = await m.session.unlockMainKey(c as never, unhex(W.G!.mainMaster), G);
    const labels = ["app-withdraw-1-G", "app-withdraw-2-G"];
    // Two withdrawals of 0.00015 started together (two tabs, a double click). Both pass the
    // preflight against a 0.0002 balance; the second to land fails inside the vault.
    let outcomes: string[] = (st.vals["11.outcomes"] as string[]) ?? [];
    if (!labels.every((l) => st.txs[l])) {
      appLabels.push(...labels);
      const settled = await Promise.allSettled(
        [0, 1].map(() => m.session.execute(c as never, key, G, OpType.WithdrawEth, enc.withdraw(addr("G"), parseEther("0.00015")), appLog)),
      );
      appLabels.length = 0;
      outcomes = settled.map((s) => (s.status === "fulfilled" ? "ok" : `${(s.reason as Error).constructor.name}: ${(s.reason as Error).message}`));
      st.vals["11.outcomes"] = outcomes;
      save();
    }
    const rcs = await Promise.all(labels.map((l) => waitRec(st.txs[l]!)));
    const info = rcs.map((rc, i) => {
      const leaf = Number(logsOf(rc, "LeafUsed")[0]?.args.leaf);
      const f = logsOf(rc, "OpFailed")[0];
      return { label: labels[i]!, rc, leaf, failed: f ? opErr(f.args.reason as Hex) : null };
    });
    const bad = info.find((x) => x.failed);
    const good = info.find((x) => !x.failed);
    const a = await getAccount(G);
    result("11-race", "11", "İki eşzamanlı session.execute (her biri 0.00015 çeker, bakiye 0.0002)", "biri başarılı; diğeri tx başarılı + OpFailed(InsufficientBalance), uygulama OpFailedError atar; bakiye 0.00005", `${info.map((x) => `${x.label}: leaf ${x.leaf}, tx ${x.rc.status}, OpFailed=${x.failed ?? "yok"}`).join("; ")}; uygulama: ${outcomes.join(" / ")}; bakiye ${a.balance}`, !!bad && !!good && bad.failed === "InsufficientBalance" && bad.rc.status === "success" && outcomes.some((o) => o.startsWith("OpFailedError")) && outcomes.includes("ok") && a.balance === parseEther("0.00005"), labels);
    if (!bad) return;
    st.vals["11.burnedLeaf"] = bad.leaf;
    save();
    // The client refuses the spent leaf.
    let claim = "kabul etti";
    try {
      m.keystore.claimLeaf(key.keyId, bad.leaf);
    } catch (e) {
      claim = (e as Error).message;
    }
    let sign = "imzaladı";
    try {
      await m.pq.signOp(key, { chainId: Number(CHAIN_ID), vault: VAULT, accountId: G, keyEpoch: a.keyEpoch, leaf: bad.leaf, opType: OpType.WithdrawEth, deadline: (await latestTs()) + 600n, opData: unhex(enc.withdraw(addr("G"), 1n)) });
    } catch (e) {
      sign = (e as Error).message;
    }
    const next = m.keystore.nextSafeLeaf(key.keyId, a.nextLeaf);
    result("11-client-refuses", "11", `İstemci (keystore.claimLeaf, pq.signOp) OpFailed ile harcanan leaf ${bad.leaf}'i tekrar kullanmayı reddeder`, `ikisi de hata, nextSafeLeaf > ${bad.leaf}`, `claimLeaf: "${claim}"; signOp: "${sign}"; nextSafeLeaf=${next}, zincir nextLeaf=${a.nextLeaf}`, /already used/.test(claim) && /already used/.test(sign) && next > bad.leaf);
    // The chain refuses it too: replay the exact burned signature.
    const tx = await pub.getTransaction({ hash: bad.rc.transactionHash });
    const d = decodeFunctionData({ abi: VABI, data: tx.input });
    await revertOnchain("11-chain-refuses", "11", `Harcanan leaf ${bad.leaf}'in imzası (aynı tx girdisi) tekrar gönderilir`, "BadLeaf", acc("G"), { address: VAULT, fn: "execute", args: d.args as unknown[] }, 1_500_000n);
  });
  await step("11-app-withdraw", async () => {
    const m = await app();
    const c = await appChain("G", "11");
    const G = idOf("G");
    const key = await m.session.unlockMainKey(c as never, unhex(W.G!.mainMaster), G);
    const wBefore = await memo("11.gWallet", () => ethBal(addr("G")));
    if (!st.txs["app-withdraw-G"]) {
      appLabels.push("app-withdraw-G");
      await m.session.execute(c as never, key, G, OpType.WithdrawEth, enc.withdraw(addr("G"), parseEther("0.00005")), appLog);
      appLabels.length = 0;
    }
    const rc = await waitRec(st.txs["app-withdraw-G"]!);
    const leaf = Number(logsOf(rc, "LeafUsed")[0]!.args.leaf);
    const a = await getAccount(G);
    const wAfter = await ethBal(addr("G"));
    const fee = rc.gasUsed * rc.effectiveGasPrice;
    result("11-withdraw", "11", "session.execute ile kalan 0.00005 ETH çekilir", `harcanan leaf'ten büyük leaf, bakiye 0, cüzdan +0.00005 - gas`, `leaf ${leaf}, bakiye ${a.balance}, cüzdan ${wAfter - big(wBefore)} (gas ${fee})`, leaf > Number(st.vals["11.burnedLeaf"] ?? -1) && a.balance === 0n && wAfter - big(wBefore) === parseEther("0.00005") - fee, ["app-withdraw-G"]);
    await checkAccounting("app");
  });
}

async function s12AppReads() {
  await step("12-app-reads", async () => {
    const m = await app();
    const r = await appReader();
    const ids = NAMES.map((n) => idOf(n));
    const bad: string[] = [];
    for (const [i, id] of ids.entries()) {
      const fromApp = (await m.session.holdings(r as never, id)).map((h) => `${h.collection.toLowerCase()}:${h.tokenId}`).sort();
      const fromChain = (await rv<{ collection: Address; tokenId: bigint }[]>("holdingsOf", [id])).map((h) => `${h.collection.toLowerCase()}:${h.tokenId}`).sort();
      const count = await rv<bigint>("holdingsCount", [id]);
      if (JSON.stringify(fromApp) !== JSON.stringify(fromChain) || BigInt(fromApp.length) !== count) bad.push(`${NAMES[i]}`);
    }
    result("12-holdings", "12", "session.holdings (holdingsCount + holdingsPage) her hesap için holdingsOf ile aynı", "8/8 eşleşir", bad.length ? `farklı: ${bad.join(",")}` : "8/8 eşleşir", bad.length === 0);
    const appListings = (await m.market.activeListings(r as never)).map((l) => l.id).sort((a, b) => Number(a - b));
    const n = await rv<bigint>("listingCount");
    const chainListings: bigint[] = [];
    for (let i = 1n; i <= n; i++) if (await rv<boolean>("isListingValid", [i])) chainListings.push(i);
    result("12-listings", "12", "market.activeListings, 1..listingCount isListingValid taramasıyla aynı", `[${chainListings}]`, `[${appListings}]`, JSON.stringify(appListings.map(String)) === JSON.stringify(chainListings.map(String)));
    const all = Object.values(tokens()).flat().map(BigInt);
    const mism: string[] = [];
    for (const t of all) {
      const s = await m.market.tokenState(r as never, GENESIS, t);
      const own = await rv<bigint>("ownerAccount", [GENESIS, t]);
      const act = await rv<bigint>("activeListing", [GENESIS, t]);
      const valid = act !== 0n && (await rv<boolean>("isListingValid", [act]));
      if (s.ownerAccount !== own || (s.listing?.id ?? 0n) !== (valid ? act : 0n)) mism.push(String(t));
      const tr = await m.market.tokenTraits(r as never, GENESIS, t);
      const tc = await rg<bigint[]>("traitsOf", [t]);
      if (tr.join(",") !== tc.map(String).join(",")) mism.push(`traits ${t}`);
    }
    result("12-tokens", "12", `market.tokenState + tokenTraits, ${all.length} token için zincirle aynı`, "hepsi eşleşir", mism.length ? `farklı: ${mism.join(",")}` : "hepsi eşleşir", mism.length === 0);
    const col = await m.market.readCollection(r as never, GENESIS);
    const mb = await Promise.all((["A", "B", "C", "D", "H"] as Name[]).map(async (x) => `${x}=${await m.home.mintedBy(r as never, GENESIS, addr(x))}/${await rg<bigint>("mintedBy", [addr(x)])}`));
    result("12-collection", "12", "market.readCollection + home.mintedBy", `totalMinted=${await rg<bigint>("totalMinted")}, official=true, mintedBy uygulama/zincir eşit`, `totalMinted=${col.totalMinted}, official=${col.official}, price=${col.price}, ${mb.join(" ")}`, col.totalMinted === (await rg<bigint>("totalMinted")) && col.official && mb.every((x) => x.split("=")[1]!.split("/")[0] === x.split("/")[1]));
    const acts = await m.market.activity(r as never);
    const sold = (await pub.getContractEvents({ address: VAULT, abi: VABI, eventName: "Sold", fromBlock: BigInt(DEPLOYMENT.deployBlock) } as never)).length;
    const sales = acts.filter((a) => a.kind === "sale").length;
    result("12-activity", "12", "market.activity satış satırları = Sold olayları", `${sold}`, `${sales} (toplam ${acts.length} satır)`, sales === sold);
    const ch = await appChain("H", "12");
    const ofH = await m.session.accountsOfWallet(ch as never);
    result("12-accounts-of", "12", "session.accountsOfWallet(H): H'nin cosigner olduğu hesaplar", `[${idOf("H")}, ${idOf("E")}]`, `[${ofH}]`, ofH.includes(idOf("H")) && ofH.includes(idOf("E")) && ofH.length === 2);
    const chE = await appChain("E", "12");
    const ofE = await m.session.accountsOfWallet(chE as never);
    result("12-accounts-of-E", "12", "session.accountsOfWallet(E): cosigner devrinden sonra E cüzdanı", "[] (hesap H'ye geçti)", `[${ofE}]`, ofE.length === 0);
  });
}

async function s13Treasury() {
  await step("13-treasury", async () => {
    await checkAccounting("treasury-before");
    const before = await getAccount(1n);
    st.vals["13.bal"] ??= before.balance.toString();
    st.vals["13.dep"] ??= (await ethBal(deployer.address)).toString();
    save();
    if (!st.txs["treasury-sweep"]) {
      const out = spawnSync("npx", ["tsx", "scripts/treasury-ops.ts", "withdraw", deployer.address, "all"], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" });
      const text = `${out.stdout}\n${out.stderr}`;
      const hash = text.match(/^tx (0x[0-9a-f]{64})/m)?.[1] as Hex | undefined;
      st.vals["13.output"] = text.split("\n").filter((l) => /withdrew|tx 0x|error|Error/.test(l)).join(" | ");
      save();
      if (!hash) throw new Error(`treasury-ops failed: ${text.slice(0, 500)}`);
      await trackHash("treasury-sweep", "13", "treasury-ops withdraw (execute WithdrawEth)", hash);
    }
    const rc = await waitRec(st.txs["treasury-sweep"]!);
    const amount = big(st.vals["13.bal"]);
    const fee = rc.gasUsed * rc.effectiveGasPrice;
    const after = await getAccount(1n);
    const dAfter = await ethBal(deployer.address);
    const failed = logsOf(rc, "OpFailed").length;
    const leaf = Number(logsOf(rc, "LeafUsed")[0]?.args.leaf);
    result("13-treasury", "13", `scripts/treasury-ops.ts withdraw <deployer> all: hazine gelirinin tamamı (${amount} wei) deployer'a (leaf ${leaf})`, `hazine 0, deployer +${amount} - gas(${fee}), OpFailed yok`, `hazine ${after.balance}, deployer ${dAfter - big(st.vals["13.dep"])}, OpFailed=${failed}; çıktı: ${st.vals["13.output"]}`, after.balance === 0n && dAfter - big(st.vals["13.dep"]) === amount - fee && failed === 0, ["treasury-sweep"]);
    const d = decodeFunctionData({ abi: VABI, data: (await pub.getTransaction({ hash: rc.transactionHash })).input });
    await expectRevert("13-notcosigner", "13", "Hazinenin imzalı op'u başka cüzdandan (A) gönderilir", "NotCosigner", { from: addr("A"), address: VAULT, fn: "execute", args: d.args as unknown[] });
    await checkAccounting("treasury");
  });
}

async function s14Leaves() {
  await step("14-leaves", async () => {
    const logs = (await pub.getContractEvents({ address: VAULT, abi: VABI, eventName: "LeafUsed", fromBlock: BigInt(DEPLOYMENT.deployBlock) } as never)) as unknown as { args: { accountId: bigint; recoveryKey: boolean; leaf: number; opType: number }; blockNumber: bigint }[];
    for (const n of [...NAMES, "T"] as const) {
      const id = n === "T" ? 1n : idOf(n);
      const a = await getAccount(id);
      const mine = logs.filter((l) => l.args.accountId === id);
      const main = mine.filter((l) => !l.args.recoveryKey);
      const rec = mine.filter((l) => l.args.recoveryKey);
      const lastMain = main.at(-1);
      const lastRec = rec.at(-1);
      const expMain = lastMain ? lastMain.args.leaf + 1 : n === "T" ? 0 : 1;
      const expRec = lastRec ? lastRec.args.leaf + 1 : n === "T" ? 0 : n === "F" ? 1 : 1;
      const failed = (await pub.getContractEvents({ address: VAULT, abi: VABI, eventName: "OpFailed", args: { accountId: id }, fromBlock: BigInt(DEPLOYMENT.deployBlock) } as never)).length;
      const leaves = main.map((l) => l.args.leaf).join(",");
      result(`14-${n}`, "14", `${n === "T" ? "Hazine" : n} (hesap ${id}): her LeafUsed tam bir kez, nextLeaf = son leaf + 1`, `nextLeaf=${expMain}, recoveryNextLeaf=${expRec}`, `nextLeaf=${a.nextLeaf}, recoveryNextLeaf=${a.recoveryNextLeaf}, epoch=${a.keyEpoch}, ana leaf'ler [${leaves}], kurtarma [${rec.map((l) => l.args.leaf)}], OpFailed=${failed}`, a.nextLeaf === expMain && (n === "F" ? a.recoveryNextLeaf === 2 : a.recoveryNextLeaf === expRec));
    }
  });
}

/**
 * Second try at listing a token before its batch can be stored, for when 2-pending-list lost
 * the race (the list landed after the target block, so it was a valid listing). H mints one
 * token into D's account while D's wallet sends the list at the same moment (two wallets, so
 * no nonce order between them). At most three tries (H's mint limit); a lost try is cancelled.
 * The mint price goes to the treasury and is swept back to the deployer afterwards.
 */
async function s2bPendingRetry() {
  if (st.results["2-pending-list"]?.pass) return;
  // Tries cost H's mint allowance (3); an earlier try whose list could not be sent counts too.
  const firstTry = Number(st.vals["2b.firstTry"] ?? 1);
  await step("2b-pending-retry", async () => {
    const D = idOf("D");
    for (const t of Object.values(st.txs)) if (!t.status) await waitRec(t);
    for (let k = firstTry; k <= 3; k++) {
      if (st.results[`2b-try-${k}`]?.pass) break;
      const mintL = `mint-H-for-D-${k}`;
      const listL = `list-D-pending-${k}`;
      if (!st.txs[mintL]) {
        const need = PRICE + parseEther("0.00005") - (await ethBal(addr("H")));
        if (need > 0n && !st.txs[`fund-H-retry-${k}`]) await sendEth(`fund-H-retry-${k}`, "0-fonlama", deployer, addr("H"), need);
        const needD = parseEther("0.0001") - (await ethBal(addr("D")));
        if (needD > 0n && !st.txs[`fund-D-retry-${k}`]) await sendEth(`fund-D-retry-${k}`, "0-fonlama", deployer, addr("D"), needD);
        const expected = (await rg<bigint>("totalMinted")) + 1n;
        st.vals[`2b.expected.${k}`] = expected.toString();
        const p = await prepare(listL, "D", OpType.List, enc.list(GENESIS, expected, LIST_PRICE));
        const gp = await pub.getGasPrice();
        const common = { chainId: Number(CHAIN_ID), type: "eip1559" as const, maxFeePerGas: gp * 2n, maxPriorityFeePerGas: 0n };
        const h = acc("H");
        const d = acc("D");
        const [nh, nd] = await Promise.all([pub.getTransactionCount({ address: h.address, blockTag: "pending" }), pub.getTransactionCount({ address: d.address, blockTag: "pending" })]);
        const raw1 = await h.signTransaction({ ...common, nonce: nh, to: GENESIS, value: PRICE, gas: 800_000n, data: encodeFunctionData({ abi: CABI, functionName: "mint", args: [1n, D] } as never) });
        const raw2 = await d.signTransaction({ ...common, nonce: nd, to: VAULT, value: 0n, gas: 1_500_000n, data: encodeFunctionData({ abi: VABI, functionName: "execute", args: execArgs("D", p) } as never) });
        const s1 = pub.sendRawTransaction({ serializedTransaction: raw1 });
        await new Promise((r) => setTimeout(r, 25));
        const s2 = pub.sendRawTransaction({ serializedTransaction: raw2 });
        const [h1, h2] = await Promise.all([s1, s2]);
        st.txs[mintL] = { label: mintL, scenario: "2", kind: "mint x1", hash: h1, value: PRICE.toString() };
        st.txs[listL] = { label: listL, scenario: "2", kind: "execute List (bekleyen token)", hash: h2, value: "0" };
        save();
        console.log(`  tx ${mintL}: ${h1}\n  tx ${listL}: ${h2}`);
      }
      const mrc = checkStatus(await waitRec(st.txs[mintL]!), mintL);
      const lrc = await waitRec(st.txs[listL]!);
      const id = logsOf(mrc, "NftMinted")[0]!.args.firstTokenId as bigint;
      const p = st.vals[`prep:${listL}`] as Prepared;
      const failed = logsOf(lrc, "OpFailed").map((l) => opErr(l.args.reason as Hex));
      const listed = logsOf(lrc, "Listed");
      const leafUsed = logsOf(lrc, "LeafUsed").map((l) => Number(l.args.leaf));
      const target = mrc.blockNumber + 1n;
      const a = await getAccount(D);
      result(
        `2b-try-${k}`,
        "2",
        `Deneme ${k}: H, D'nin hesabına token #${id} mint eder, D'nin cüzdanı aynı anda listeler (mint L2 ${mrc.blockNumber}, hedef L2 ${target}, listeleme L2 ${lrc.blockNumber}, aynı blokta sıra ${lrc.blockNumber === mrc.blockNumber ? (lrc.transactionIndex > mrc.transactionIndex ? "mint önce" : "listeleme önce") : "-"})`,
        `listeleme mint'ten sonra ve en geç hedef blokta, tx başarılı, OpFailed(NotRevealed), LeafUsed(${p.leaf}), listing yok`,
        `tx ${lrc.status}, OpFailed=${failed.join(",") || "yok"}, LeafUsed=${leafUsed.join(",") || "yok"}, Listed=${listed.length}, isRevealed(mint bloğu)=${await rg<boolean>("isRevealed", [id], mrc.blockNumber)}, nextLeaf=${a.nextLeaf}, beklenen token=${st.vals[`2b.expected.${k}`]}`,
        lrc.status === "success" && lrc.blockNumber <= target && failed.join() === "NotRevealed" && leafUsed.join() === String(p.leaf) && listed.length === 0 && a.nextLeaf > p.leaf && String(id) === st.vals[`2b.expected.${k}`],
        [mintL, listL],
      );
      if (listed.length) await exec(`cancel-D-pending-${k}`, "2", "execute Cancel", "D", OpType.Cancel, enc.uint(listed[0]!.args.listingId as bigint));
      if (!st.results[`2b-try-${k}`]!.pass) continue;
      let refused = "imzaladı";
      try {
        const { k: key } = await currentMainKey("D");
        lmsSign(key, p.leaf, digestOf(D, BigInt(a.keyEpoch), p.leaf, OpType.List, BigInt(p.deadline), enc.list(GENESIS, id, LIST_PRICE * 2n)));
      } catch (e) {
        refused = (e as Error).message.split(" key ")[0]!;
      }
      const m = await app();
      const appNext = m.keystore.nextSafeLeaf(keyId((await currentMainKey("D")).k), a.nextLeaf);
      result("2b-guard", "2", `NotRevealed ile yakılan leaf ${p.leaf} ile yeni bir mesaj (aynı token, başka fiyat) imzalanmak istenir; uygulamanın leaf seçicisi (keystore.nextSafeLeaf)`, `betik: LEAF REUSE BLOCKED; uygulama > ${p.leaf}`, `betik: ${refused}; uygulama: ${appNext} (zincir nextLeaf ${a.nextLeaf})`, refused === "LEAF REUSE BLOCKED" && appNext > p.leaf);
      await revertOnchain("2b-replay", "2", `NotRevealed ile yakılan leaf ${p.leaf} imzasının aynen tekrarı`, "BadLeaf", acc("D"), { address: VAULT, fn: "execute", args: execArgs("D", p) }, 1_500_000n);
      // Once the batch is stored the same token lists normally; take it down again.
      const ok = await exec(`list-D-after-reveal-${k}`, "2", "execute List", "D", OpType.List, enc.list(GENESIS, id, LIST_PRICE));
      const lid = logsOf(ok.r, "Listed")[0]!.args.listingId as bigint;
      result("2b-after", "2", `Batch saklandıktan sonra aynı token #${id} listelenir`, "isRevealed=true, listing geçerli", `isRevealed=${await rg<boolean>("isRevealed", [id])}, #${lid} valid=${await rv<boolean>("isListingValid", [lid])}`, (await rg<boolean>("isRevealed", [id])) && (await rv<boolean>("isListingValid", [lid])), [`list-D-after-reveal-${k}`]);
      await exec(`cancel-D-after-reveal-${k}`, "2", "execute Cancel", "D", OpType.Cancel, enc.uint(lid));
      break;
    }
    // The extra mint revenue goes back to the deployer the same way as in step 13.
    const bal = (await getAccount(1n)).balance;
    if (bal > 0n && !st.txs["treasury-sweep-2"]) {
      const out = spawnSync("npx", ["tsx", "scripts/treasury-ops.ts", "withdraw", deployer.address, "all"], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" });
      const hash = `${out.stdout}\n${out.stderr}`.match(/^tx (0x[0-9a-f]{64})/m)?.[1] as Hex | undefined;
      if (!hash) throw new Error(`treasury-ops failed: ${out.stderr.slice(0, 300)}`);
      st.vals["13.bal2"] = bal.toString();
      await trackHash("treasury-sweep-2", "13", "treasury-ops withdraw (execute WithdrawEth)", hash);
    }
    await checkAccounting("pending-retry");
  });
}

// ------------------------------------------------------------------ sweep and summary

async function sweep() {
  for (const n of NAMES) {
    const a = acc(n);
    const bal = await ethBal(a.address);
    const gasPrice = await pub.getGasPrice();
    const reserve = 21_000n * gasPrice * 3n + parseEther("0.00001");
    if (bal <= reserve) {
      console.log(`${n}: ${bal} too small to sweep`);
      continue;
    }
    const value = bal - reserve;
    let i = 1;
    while (st.txs[`sweep-${n}-${i}`]) i++;
    await sendEth(`sweep-${n}-${i}`, "temizlik", a, deployer.address, value);
    console.log(`${n}: swept ${value}`);
  }
}

/** reveal() transactions the deployer (keeper) sent to Genesis since `fromBlock`, and their fees. */
async function keeperFees(fromBlock: bigint): Promise<{ wei: bigint; hashes: string[] }> {
  let wei = 0n;
  const hashes: string[] = [];
  let url = `${EXPLORER}/api/v2/addresses/${deployer.address}/transactions?filter=from`;
  for (let page = 0; page < 10; page++) {
    const j = (await (await fetch(url)).json()) as { items: { hash: string; block_number: number; method: string | null; to: { hash: string } | null; fee: { value: string } }[]; next_page_params: Record<string, string> | null };
    for (const t of j.items) {
      if (BigInt(t.block_number) < fromBlock) return { wei, hashes };
      if (t.method === "reveal" && t.to && sameAddr(t.to.hash, GENESIS) && !Object.values(st.txs).some((x) => x.hash === t.hash)) {
        wei += BigInt(t.fee.value);
        hashes.push(t.hash);
      }
    }
    if (!j.next_page_params) break;
    url = `${EXPLORER}/api/v2/addresses/${deployer.address}/transactions?filter=from&${new URLSearchParams(j.next_page_params)}`;
  }
  return { wei, hashes };
}

async function finish() {
  await step("15-sweep", async () => {
    await sweep();
  });
  await step("15-summary", async () => {
    // Give the RPC's load balancer a moment so every node has the sweep receipts.
    await new Promise((r) => setTimeout(r, 8000));
    const depEnd = await ethBal(deployer.address);
    const walletsEnd = Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, (await ethBal(addr(n))).toString()])));
    let vaultLeft = 0n;
    for (const n of NAMES) vaultLeft += (await getAccount(idOf(n))).balance;
    vaultLeft += (await getAccount(1n)).balance;
    const startW = st.vals["start.wallets"] as Record<string, string>;
    const start = big(st.vals["start.deployer"]) + Object.values(startW).reduce((s, v) => s + BigInt(v), 0n);
    const end = depEnd + (Object.values(walletsEnd) as string[]).reduce((s, v) => s + BigInt(v), 0n) + vaultLeft;
    // The treasury sweep also moved treasury revenue that did not come from this test (mints by
    // other users) to the deployer; count it out so the figure is this test's own spending.
    const ours = PRICE * 7n + (LIST_PRICE * 600n) / 10_000n;
    const external = big(st.vals["13.bal"] ?? "0") - ours;
    st.vals["external.treasury"] = external.toString();
    st.vals["end.deployer"] = depEnd.toString();
    st.vals["end.wallets"] = walletsEnd;
    st.vals["end.vaultLeft"] = vaultLeft.toString();
    st.vals["net.spent"] = (start - end + external).toString();
    save();
    const fees = Object.values(st.txs).reduce((s, t) => s + BigInt(t.feeWei ?? "0"), 0n);
    // The reveal keeper sends reveal() from the deployer too; its fees leave the deployer but
    // are not this test's transactions. Count them from the explorer (Blockscout API).
    const keeper = await keeperFees(BigInt(st.vals["start.block"] as string));
    st.vals["keeper.fees"] = keeper.wei.toString();
    st.vals["keeper.txs"] = keeper.hashes;
    const net = start - end + external;
    st.vals["net.spent"] = net.toString();
    save();
    result("15-cost", "15", `Net harcama: başlangıç - son (deployer + 8 cüzdan + vault'taki test/hazine bakiyesi) + hazineden süpürülen dış gelir (${external} wei)`, `= testin gas ücreti ${fees} wei + aynı sürede deployer'dan giden keeper reveal() ücreti (${keeper.hashes.length} tx), < ${eth(SPEND_CAP)} ETH`, `${net} wei (keeper ${keeper.wei} wei)`, net === fees + keeper.wei && net < SPEND_CAP);
    const [admin, pending, open] = await Promise.all([
      rv<Address>("admin", [], FACTORY, FABI),
      rv<Address>("pendingAdmin", [], FACTORY, FABI),
      rv<boolean>("launchesOpen", [], FACTORY, FABI),
    ]);
    result("15-admin", "15", "Son durum: fabrika admin rolüne dokunulmadı", "admin=deployer, pendingAdmin=sahip cüzdanı, launchesOpen=false", `admin=${sameAddr(admin, deployer.address) ? "deployer" : admin}, pendingAdmin=${sameAddr(pending, OWNER_WALLET) ? "sahip cüzdanı" : pending}, launchesOpen=${open}`, sameAddr(admin, deployer.address) && sameAddr(pending, OWNER_WALLET) && !open);
    const touched = Object.values(st.txs).some((t) => (t.from ?? "").toLowerCase() === OWNER_WALLET);
    result("15-owner", "15", "Sahip cüzdanından gönderilen ya da ona giden test işlemi", "yok", touched ? "VAR" : "yok", !touched);
  });
}

// ------------------------------------------------------------------ report

const SCENARIOS: [string, string, string][] = [
  ["0-fonlama", "0. Fonlama", "Önce cüzdanlarda önceki koşulardan kalan ETH kullanıldı (A–F: e2e-wallets.json, G ve H: v3 koşusunun EOA'ları); deployer yalnızca eksik kalanı gönderdi."],
  ["1", "1. Hesap açma (yeni kanıt biçimi)", "A–F ve H betikle, G uygulamanın kendi koduyla hesap açtı. Her hesap için yeni rastgele 32 baytlık ana ve kurtarma master'ları kullanıldı; ağaçlar v4 vault adresine bağlı. Her iki anahtar leaf 0 ile openPopDigest(ana, kurtarma, cosigner) imzalar."],
  ["2", "2. Mint, limitler ve commit-reveal", "Genesis mint'i (0.0014 ETH): B 2, A 3, D 1, C 1 adet. D, mint'inin hemen arkasından (sıradaki nonce, mint'ten önce imzalanmış op) token'ı listelemeye çalışır: hedef blok geçmeden listeleme NotRevealed ile reddedilmeli ve leaf yanmalı. A'nın 4. mint'i (cüzdan limiti) reddedilmeli; limit gönderen cüzdan başınadır (mintedBy). C'nin mint'i commit-reveal için en son yapıldı: hedef L2 bloğundan önce NotRevealed, sonra reveal() ile seed saklanır ve bir daha değişmez. Not: v4 için ayrıca bir reveal keeper (deployer cüzdanı, 10 sn'de bir) çalışıyor; bekleyen batch'leri o da saklayabilir."],
  ["3", "3. Listeleme ve satın alma", "A token'ını LMS imzası ve 30 dk deadline ile 0.0005 ETH'ye listeler, E kendi cüzdanından satın alır. Satıcı payı, hazine (ücret + royalty) ve NFT hareketi wei düzeyinde kontrol edildi."],
  ["4", "4. Saldırılar", "Her biri reddedilmeli. Önce eth_call ile custom error adı doğrulandı; işaretli olanlar ayrıca zincire gönderildi ve revert etti."],
  ["5", "5. İptal ve OpFailed (leaf yakılması)", "İmza doğrulandıktan sonra op gövdesi başarısız olursa tx başarılı olur, OpFailed çıkar ve leaf harcanır. Betiğin leaf koruması ve zincir aynı leaf'i tekrar kabul etmemeli."],
  ["6", "6. Transfer, unvault, doğrudan transfer, yeniden yatırma", "B → C hesap içi transfer; C token'ı EOA'sına çıkarır; vault'a düz transferFrom reddedilir; approve + depositNFT ile geri konur."],
  ["7", "7. ETH çekme", "A satış gelirinin tamamını EOA'sına çeker."],
  ["8", "8. Anahtar rotasyonu listing'leri öldürür", "D listeler ve B cüzdanını cosigner olarak önerir, sonra RotateKey (keyPopDigest kanıtı). Eski listing ölür, bekleyen cosigner önerisi silinir (B artık kabul edemez), satın alma reddedilir, eski anahtar reddedilir, yeni anahtar çalışır."],
  ["9", "9. Cosigner: öneri + kabul", "E, H cüzdanını önerir (SET_COSIGNER), H acceptCosigner ile kabul eder. Kabulden önce H op gönderemez, başka cüzdan kabul edemez; kabulden sonra eski listing ölür, eski cüzdan reddedilir."],
  ["10", "10. Kurtarma anahtarı rotasyonu ve recovery", "F kurtarma anahtarını ROTATE_RECOVERY ile değiştirir. Eski kurtarma anahtarı reddedilir; yeni anahtarla recovery başlar (B gönderir), ana anahtar iptal eder. RECOVERY_DELAY 3 gün olduğu için finalize bu koşuda test edilemedi."],
  ["11", "11. Uygulama kodu (G hesabı)", "G'nin bütün işlemleri app/src/lib/session.ts fonksiyonlarıyla yapıldı (Web Worker, localStorage, import.meta.env ve /deployments fetch'i yerine süreç içi karşılıkları; uygulama dosyalarında değişiklik yok). Uygulama, başarısız olacak bir op'u imzalamadan önce reddeder (preflight). OpFailed'e uygulama üzerinden ancak yarışla (iki sekme, aynı anda iki çekim) ulaşılır: ikinci çekim leaf'i yakar, istemci o leaf'i tekrar kullanmayı reddeder."],
  ["12", "12. Uygulamanın okuma yolları", "app/src/lib/session.ts, market.ts ve home.ts okuma fonksiyonlarının sonuçları doğrudan sözleşme okumalarıyla karşılaştırıldı."],
  ["13", "13. Hazine geliri ve süpürme", "Hazine (hesap 1) gelirinin tamamı scripts/treasury-ops.ts ile deployer'a çekildi (sahip cüzdanına değil)."],
  ["14", "14. Leaf muhasebesi", "Her hesap için LeafUsed olayları ve on-chain sayaçlar karşılaştırıldı."],
  ["muhasebe", "Muhasebe değişmezi", "Ana adımlardan sonra: tüm hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi."],
  ["15", "15. Son durum ve maliyet", "Cüzdanlar deployer'a süpürüldükten sonra net harcama ve yönetici durumu."],
  ["temizlik", "Temizlik", "Test cüzdanlarındaki artan ETH deployer'a geri gönderildi."],
];

function txLink(label: string) {
  const t = st.txs[label];
  return t ? `[${label}](${EXPLORER}/tx/${t.hash})` : label;
}
const eth = (wei: bigint) => {
  const neg = wei < 0n;
  const s = (neg ? -wei : wei).toString().padStart(19, "0");
  return `${neg ? "-" : ""}${s.slice(0, -18)}.${s.slice(-18).replace(/0+$/, "") || "0"}`;
};
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function report(extra: string) {
  const L: string[] = [];
  const res = Object.values(st.results);
  L.push(`# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu (${TAG})`, "");
  L.push(`Tarih: ${new Date().toISOString().slice(0, 10)} · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: ${EXPLORER}`, "");
  L.push("| Sözleşme | Adres |", "|---|---|");
  L.push(`| QwaddleVault (${TAG}) | [${VAULT}](${EXPLORER}/address/${VAULT}) |`);
  L.push(`| QwaddleFactory (${TAG}) | [${FACTORY}](${EXPLORER}/address/${FACTORY}) |`);
  L.push(`| Qwaddle Genesis (${TAG}) | [${GENESIS}](${EXPLORER}/address/${GENESIS}) |`, "");
  L.push(`Test hesapları (her biri ayrı EOA ve ${TAG} için yeni üretilmiş rastgele LMS master'ları):`, "", "| Hesap | Vault hesap id | Cosigner cüzdanı (başlangıç) |", "|---|---|---|");
  for (const n of [...NAMES, "T"] as const) {
    const id = n === "T" ? "1" : st.acct[n]?.id ?? "-";
    const w = n === "T" ? deployer.address : addr(n);
    L.push(`| ${n === "T" ? "Hazine" : n} | ${id} | [${w}](${EXPLORER}/address/${w}) |`);
  }
  L.push("", `**Özet:** ${res.filter((r) => r.pass).length}/${res.length} kontrol geçti. Zincire gönderilen işlem: ${Object.keys(st.txs).length} (beklenen revert: ${Object.values(st.txs).filter((t) => t.status === "reverted").length}).`, "");
  const failed = res.filter((r) => !r.pass);
  if (failed.length) {
    L.push("**Kalan kontroller:**", "");
    for (const r of failed) L.push(`- \`${r.id}\` ${esc(r.test)}: beklenen ${esc(r.expected)}, gerçekleşen ${esc(r.actual)}`);
    L.push("");
  }
  L.push(extra, "");
  for (const [key, title, desc] of SCENARIOS) {
    const rs = res.filter((r) => r.scenario === key);
    const txs = Object.values(st.txs).filter((t) => t.scenario === key);
    if (!rs.length && !txs.length) continue;
    const pass = rs.every((r) => r.pass);
    L.push(`## ${title} — ${rs.length ? (pass ? "GEÇTİ" : "KALDI") : "—"}`, "", desc, "");
    if (rs.length) {
      L.push("| Test | Beklenen | Gerçekleşen | Sonuç | Tx |", "|---|---|---|---|---|");
      for (const r of rs) L.push(`| ${esc(r.test)} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.pass ? "GEÇTİ" : "KALDI"} | ${r.txs.map(txLink).join("<br>") || "eth_call"} |`);
      L.push("");
    }
    if (txs.length) {
      L.push("İşlemler:", "");
      for (const t of txs) L.push(`- ${t.kind} \`${t.label}\` — ${t.status === "success" ? "başarılı" : t.status === "reverted" ? "revert (beklenen)" : t.status} — gas ${t.gasUsed} — [${t.hash}](${EXPLORER}/tx/${t.hash})`);
      L.push("");
    }
  }
  const byKind = new Map<string, TxRec[]>();
  for (const t of Object.values(st.txs)) {
    if (!t.gasUsed) continue;
    byKind.set(t.kind, [...(byKind.get(t.kind) ?? []), t]);
  }
  L.push("## Gas ve maliyet", "");
  L.push("Gas fiyatı koşu boyunca 0.01 gwei idi. Makbuzlardaki `gasUsedForL1` alanı bu testnette 0 geliyor (L1 veri ücreti yansımıyor); mainnet'te calldata'sı büyük işlemlerde (imzalı op ~2.5 KB, hesap açma ~5 KB) L1 bileşeni eklenecektir.", "");
  L.push("| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | Ortalama ücret (ETH) |", "|---|---|---|---|---|");
  for (const [k, ts] of [...byKind.entries()].sort()) {
    const g = ts.map((t) => BigInt(t.gasUsed!));
    const min = g.reduce((a, b) => (a < b ? a : b));
    const max = g.reduce((a, b) => (a > b ? a : b));
    const avg = g.reduce((a, b) => a + b, 0n) / BigInt(g.length);
    const fee = ts.map((t) => BigInt(t.feeWei!)).reduce((a, b) => a + b, 0n) / BigInt(ts.length);
    L.push(`| ${k} | ${ts.length} | ${min}–${max} | ${avg} | ${eth(fee)} |`);
  }
  L.push("");
  const total = Object.values(st.txs).reduce((a, t) => a + BigInt(t.feeWei ?? "0"), 0n);
  L.push(`Toplam gas ücreti: **${eth(total)} ETH** (${Object.keys(st.txs).length} işlem).`);
  if (st.vals["net.spent"]) {
    L.push(`Net harcama (başlangıçtaki deployer + 8 cüzdan bakiyesi eksi sondaki bakiyeler ve vault'ta kalanlar; hazineden süpürülen, testten gelmeyen gelir hariç): **${eth(big(st.vals["net.spent"]))} ETH**. Deployer: ${eth(big(st.vals["start.deployer"]))} → ${eth(big(st.vals["end.deployer"]))} ETH.`);
  }
  L.push("");
  return L.join("\n");
}

// ------------------------------------------------------------------ main

async function main() {
  const mode = process.argv[2] ?? "run";
  if (mode === "probe") return probe();
  if (mode === "sweep") return sweep();
  if (mode === "report") {
    const extra = process.argv[3] ? readFileSync(process.argv[3], "utf8") : "";
    writeFileSync(new URL("../../docs/testnet-test-raporu.md", import.meta.url), report(extra));
    console.log("report written");
    return;
  }
  const [gVault, official] = await Promise.all([rg<Address>("vault"), rv<boolean>("isOfficial", [GENESIS], FACTORY, FABI)]);
  if (!sameAddr(gVault, VAULT) || !official) throw new Error(`Genesis ${GENESIS} does not belong to vault ${VAULT} / factory ${FACTORY}`);
  console.log(`deployer balance ${await ethBal(deployer.address)}`);
  await s0Fund();
  await s1Open();
  await s2Mint();
  await s3ListBuy();
  await s4Attacks();
  await s5CancelOpFailed();
  await s6TransferUnvault();
  await s7Withdraw();
  await s8Rotate();
  await s9Cosigner();
  await s10Recovery();
  await s11App();
  await s12AppReads();
  await s13Treasury();
  await s14Leaves();
  await s2bPendingRetry();
  await finish();
  const res = Object.values(st.results);
  console.log(`\n${res.filter((r) => r.pass).length}/${res.length} checks passed`);
  for (const r of res.filter((x) => !x.pass)) console.log(`FAIL ${r.id}: ${r.actual}`);
  process.exit(0);
}

main().catch((e) => {
  save();
  console.error(e instanceof BaseError ? e.shortMessage + "\n" + e.message.slice(0, 2000) : e);
  process.exit(1);
});
