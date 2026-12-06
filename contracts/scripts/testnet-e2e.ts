/**
 * Qwaddle end-to-end test on Robinhood Chain testnet (chain id 46630).
 *
 * Real LMS signatures, real transactions, several independent wallets.
 * Resumable: progress lives in ~/.qwaddle-testnet/e2e-state.json, test wallet keys and
 * LMS masters in ~/.qwaddle-testnet/e2e-wallets.json (chmod 600). Secrets are never printed.
 *
 *   npx tsx scripts/testnet-e2e.ts            run (or resume) every scenario
 *   npx tsx scripts/testnet-e2e.ts probe      print on-chain state only
 *   npx tsx scripts/testnet-e2e.ts sweep      send leftover test wallet ETH back to the deployer
 *
 * Leaf safety: every LMS signature is recorded per (key, leaf) with its digest before it
 * leaves this process, and signing a different digest with a recorded leaf throws.
 * Signatures that are meant to fail and never land use high "burn" leaves (>= 900) that
 * the normal sequence never reaches.
 *
 * NOTE: this script targets the previous contract version deployed at VAULT below
 * (execute without a deadline, single-step SetCosigner, per-key proofs of possession,
 * key trees not bound to the vault address). It does not run against the current
 * contracts and has to be ported after the testnet redeploy; the scenarios it covers
 * run locally in test/SecurityScenarios.ts and test/SecurityRegressions.ts.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  encodeAbiParameters,
  http,
  keccak256,
  parseEther,
  toHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { KeyPurpose, OpType, buildTree, opDigest, type LmsPrivateKey } from "@qwaddle/pq-signer";
import { collectionAbi, factoryAbi, vaultAbi } from "../../app/src/abi.generated.js";

// ------------------------------------------------------------------ config

const CHAIN_ID = 46630n;
const RPC = "https://rpc.testnet.chain.robinhood.com";
const DIR = "/root/.qwaddle-testnet";
const STATE_FILE = `${DIR}/e2e-state.json`;
const WALLETS_FILE = `${DIR}/e2e-wallets.json`;
// v2 deployment (rotate / setCosigner also kill open listings). v1 run state: e2e-*-v1.json.
const VAULT = "0xfe50c546331b55924966b32b98707bec89883591" as Address;
const FACTORY = "0x6dfa68b4b8b81e361e0368c7f25413ed144b7cfc" as Address;
const GENESIS = "0xeCD1952991Af6d9DE47Ef3ea89482ed8A6adED03" as Address;
const V1_STATE_FILE = `${DIR}/e2e-state-v1.json`;
const V1_WALLETS_FILE = `${DIR}/e2e-wallets-v1.json`;
const TREASURY_ID = 1n;
const NAMES = ["A", "B", "C", "D", "E", "F"] as const;
type Name = (typeof NAMES)[number];

const FUND: Record<Name, bigint> = {
  A: parseEther("0.0062"), // 3 mints + headroom for the reverting 4th mint + gas
  B: parseEther("0.0034"), // 2 mints + headroom for the wrong-payment calls + gas
  C: parseEther("0.0018"), // 1 mint + gas
  D: parseEther("0.0046"), // 3 mints + gas
  E: parseEther("0.0040"), // 1 buy + headroom for the failing buys + gas
  F: parseEther("0.0005"), // gas only
};
const MIN_DEPLOYER_RESERVE = parseEther("0.003");

const chain = defineChain({
  id: Number(CHAIN_ID),
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const transport = http(RPC, { retryCount: 6, retryDelay: 1500, timeout: 60_000 });
const pub = createPublicClient({ chain, transport });

const ALL_ABI = [...vaultAbi, ...factoryAbi, ...collectionAbi] as unknown as Abi;

// ------------------------------------------------------------------ persistence

type TxRec = {
  label: string;
  scenario: string;
  kind: string;
  hash: Hex;
  status?: string;
  gasUsed?: string;
  gasUsedForL1?: string;
  effectiveGasPrice?: string;
  feeWei?: string;
  l1FeeWei?: string;
  value?: string;
};
type Result = { id: string; scenario: string; test: string; expected: string; actual: string; pass: boolean; txs: string[] };
type State = {
  done: Record<string, boolean>;
  txs: Record<string, TxRec>;
  results: Record<string, Result>;
  vals: Record<string, unknown>;
  sigs: Record<string, Record<string, string>>; // keyId -> leaf -> digest
  acct: Record<string, { id?: string; leaf: number; epoch: number; recLeaf: number; ops: number; recOps: number }>;
  anomalies: string[];
};
type Wallets = Record<string, { privateKey: Hex; address: Address; mainMaster: Hex; recMaster: Hex; extra?: Record<string, Hex> }>;

function loadJson<T>(f: string, dflt: T): T {
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : dflt;
}
const st: State = loadJson<State>(STATE_FILE, {
  done: {},
  txs: {},
  results: {},
  vals: {},
  sigs: {},
  acct: {},
  anomalies: [],
});
if (!Object.keys(st.sigs).length && existsSync(V1_STATE_FILE)) {
  // Keep the leaf-reuse guard across deployments: the treasury key is shared with v1.
  st.sigs = (JSON.parse(readFileSync(V1_STATE_FILE, "utf8")) as State).sigs;
}
function save() {
  writeFileSync(STATE_FILE, JSON.stringify(st, (_k, v) => (typeof v === "bigint" ? `${v}n` : v), 2));
}
const W: Wallets = loadJson<Wallets>(WALLETS_FILE, {});
function saveWallets() {
  writeFileSync(WALLETS_FILE, JSON.stringify(W, null, 2), { mode: 0o600 });
  chmodSync(WALLETS_FILE, 0o600);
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
const treasuryJson = JSON.parse(readFileSync(`${DIR}/treasury.json`, "utf8")) as {
  mainSecret: Hex;
  TREASURY_MAIN_PUB: Hex;
};

function ensureWallets() {
  let changed = false;
  const v1 = loadJson<Wallets>(V1_WALLETS_FILE, {});
  for (const n of NAMES) {
    if (W[n]) continue;
    // Reuse the v1 EOA if there is one; LMS masters are always fresh.
    const pk = v1[n]?.privateKey ?? toHex(randomBytes(32));
    W[n] = {
      privateKey: pk,
      address: privateKeyToAccount(pk).address,
      mainMaster: toHex(randomBytes(32)),
      recMaster: toHex(randomBytes(32)),
      extra: {},
    };
    changed = true;
  }
  if (!W.F!.extra) W.F!.extra = {};
  for (const x of ["recNewMain1", "recNewMain2"]) {
    if (!W.F!.extra![x]) {
      W.F!.extra![x] = toHex(randomBytes(32));
      changed = true;
    }
  }
  if (changed) saveWallets();
}
ensureWallets();
const acc = (n: Name): PrivateKeyAccount => privateKeyToAccount(W[n]!.privateKey);
const addr = (n: Name | "deployer"): Address => (n === "deployer" ? deployer.address : W[n]!.address);
const wallet = (a: PrivateKeyAccount) => createWalletClient({ account: a, chain, transport });

const treeCache = new Map<string, LmsPrivateKey>();
const unhex = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
function tree(master: Hex, purpose: KeyPurpose, epoch: bigint): LmsPrivateKey {
  const k = `${master}/${purpose}/${epoch}`;
  let t = treeCache.get(k);
  if (!t) {
    t = buildTree(unhex(master), purpose, CHAIN_ID, epoch);
    treeCache.set(k, t);
  }
  return t;
}
const mainKey = (n: Name, epoch = 0n) => tree(W[n]!.mainMaster, KeyPurpose.Main, epoch);
const recKey = (n: Name) => tree(W[n]!.recMaster, KeyPurpose.Recovery, 0n);
const treasuryKey = () => tree(treasuryJson.mainSecret, KeyPurpose.Main, 0n);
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

function signOp(
  k: LmsPrivateKey,
  accountId: bigint,
  keyEpoch: bigint,
  leaf: number,
  op: OpType,
  data: Hex,
  over: { chainId?: bigint; vault?: Address } = {},
): Hex {
  const digest = opDigest({
    chainId: over.chainId ?? CHAIN_ID,
    vault: over.vault ?? VAULT,
    accountId,
    keyEpoch,
    leaf,
    opType: op,
    opData: unhex(data),
  });
  return lmsSign(k, leaf, digest);
}
function popSig(k: LmsPrivateKey, cosigner: Address): Hex {
  const data = (pubOf(k) + cosigner.slice(2).toLowerCase()) as Hex;
  return signOp(k, 0n, 0n, 0, OpType.Open, data);
}

const enc = {
  withdraw: (to: Address, amount: bigint) => encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount]),
  nft: (c: Address, id: bigint, to: Address) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "address" }], [c, id, to]),
  transfer: (c: Address, id: bigint, toAccount: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [c, id, toAccount]),
  list: (c: Address, id: bigint, price: bigint) =>
    encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [c, id, price]),
  uint: (x: bigint) => encodeAbiParameters([{ type: "uint256" }], [x]),
  address: (a: Address) => encodeAbiParameters([{ type: "address" }], [a]),
  rotate: (p: Hex, s: Hex) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], [p, s]),
};

// ------------------------------------------------------------------ chain helpers

const rv = <T>(fn: string, args: unknown[] = [], address: Address = VAULT, abi: Abi = vaultAbi as unknown as Abi) =>
  pub.readContract({ address, abi, functionName: fn, args } as never) as Promise<T>;

type AccountView = {
  cosigner: Address;
  nextLeaf: number;
  recoveryNextLeaf: number;
  keyEpoch: number;
  listingGen: number;
  balance: bigint;
  main: { I: Hex; T: Hex };
};
const getAccount = (id: bigint) => rv<AccountView>("getAccount", [id]);
const holdings = async (id: bigint) =>
  (await rv<{ collection: Address; tokenId: bigint }[]>("holdingsOf", [id])).map((h) => h.tokenId);
const ownerOf = (id: bigint) => rv<Address>("ownerOf", [id], GENESIS, collectionAbi as unknown as Abi);
const ethBal = (a: Address) => pub.getBalance({ address: a });

function errName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) {
      return r.data?.errorName ?? r.signature ?? r.reason ?? "revert(no data)";
    }
    return e.shortMessage;
  }
  return String(e);
}

function result(id: string, scenario: string, test: string, expected: string, actual: string, pass: boolean, txs: string[] = []) {
  st.results[id] = { id, scenario, test, expected, actual, pass, txs };
  save();
  console.log(`${pass ? "PASS" : "FAIL"} [${scenario}] ${test}: expected ${expected}, got ${actual}`);
}

/** Expects a call to revert with `expected` (simulated with eth_call). */
async function expectRevert(
  id: string,
  scenario: string,
  test: string,
  expected: string,
  call: { from: Address; address: Address; fn: string; args: unknown[]; value?: bigint; abi?: Abi },
) {
  let actual: string;
  try {
    await pub.simulateContract({
      account: call.from,
      address: call.address,
      abi: call.abi ?? ALL_ABI,
      functionName: call.fn,
      args: call.args,
      value: call.value,
    } as never);
    actual = "no revert";
  } catch (e) {
    actual = errName(e);
  }
  result(id, scenario, test, expected, actual, actual === expected);
  return actual;
}

async function waitRec(rec: TxRec) {
  const r = await pub.waitForTransactionReceipt({ hash: rec.hash, timeout: 180_000, pollingInterval: 1500 });
  const raw = (await pub.request({ method: "eth_getTransactionReceipt", params: [rec.hash] } as never)) as Record<
    string,
    string
  >;
  rec.status = r.status;
  rec.gasUsed = r.gasUsed.toString();
  rec.effectiveGasPrice = r.effectiveGasPrice.toString();
  rec.feeWei = (r.gasUsed * r.effectiveGasPrice).toString();
  if (raw?.gasUsedForL1) {
    rec.gasUsedForL1 = BigInt(raw.gasUsedForL1).toString();
    rec.l1FeeWei = (BigInt(raw.gasUsedForL1) * r.effectiveGasPrice).toString();
  }
  save();
  return r;
}

/**
 * Sends a contract write once (idempotent by label) and waits for its receipt.
 * `expectFail` sends with a fixed gas limit so a reverting call still lands on-chain.
 */
async function send(
  label: string,
  scenario: string,
  kind: string,
  from: PrivateKeyAccount,
  call: { address: Address; fn: string; args: unknown[]; value?: bigint; abi?: Abi },
  opts: { expectFail?: boolean; gas?: bigint } = {},
) {
  let rec = st.txs[label];
  if (!rec) {
    const hash = await wallet(from).writeContract({
      address: call.address,
      abi: call.abi ?? ALL_ABI,
      functionName: call.fn,
      args: call.args,
      value: call.value,
      ...(opts.expectFail || opts.gas ? { gas: opts.gas ?? 1_500_000n } : {}),
    } as never);
    rec = { label, scenario, kind, hash, value: (call.value ?? 0n).toString() };
    st.txs[label] = rec;
    save();
    console.log(`  tx ${label}: ${hash}`);
  }
  const r = await waitRec(rec);
  if (!opts.expectFail && r.status !== "success") throw new Error(`tx ${label} reverted: ${rec.hash}`);
  return r;
}

async function sendEth(label: string, scenario: string, from: PrivateKeyAccount, to: Address, value: bigint) {
  let rec = st.txs[label];
  if (!rec) {
    const hash = await wallet(from).sendTransaction({ to, value } as never);
    rec = { label, scenario, kind: "eth transfer", hash, value: value.toString() };
    st.txs[label] = rec;
    save();
    console.log(`  tx ${label}: ${hash}`);
  }
  return waitRec(rec);
}

async function step(name: string, fn: () => Promise<void>) {
  if (st.done[name]) return;
  console.log(`\n== ${name}`);
  await fn();
  st.done[name] = true;
  save();
}

function decodeLogs(r: { logs: { data: Hex; topics: Hex[]; address: Address }[] }) {
  const out: { eventName: string; args: Record<string, unknown>; address: Address }[] = [];
  for (const l of r.logs) {
    try {
      const d = decodeEventLog({ abi: ALL_ABI, data: l.data, topics: l.topics as never });
      out.push({ eventName: d.eventName as unknown as string, args: d.args as unknown as Record<string, unknown>, address: l.address });
    } catch {
      /* foreign event */
    }
  }
  return out;
}

// ------------------------------------------------------------------ PQ accounts

type Acct = { name: Name | "T"; id: bigint; w: PrivateKeyAccount; key: () => LmsPrivateKey };
function acctState(n: string) {
  st.acct[n] ??= { leaf: 1, epoch: 0, recLeaf: 1, ops: 0, recOps: 0 };
  return st.acct[n]!;
}
function A_(n: Name): Acct {
  const s = acctState(n);
  return { name: n, id: BigInt(s.id!), w: acc(n), key: () => mainKey(n, BigInt(s.epoch)) };
}
const T_ = (): Acct => ({ name: "T", id: TREASURY_ID, w: deployer, key: treasuryKey });

/** Signs the account's next leaf for (op, data). Deterministic: re-signing on resume gives the same bytes. */
function signNext(a: Acct, op: OpType, data: Hex, label: string): { sig: Hex; leaf: number } {
  const s = acctState(a.name);
  const lk = `leafFor:${label}`;
  let leaf = st.vals[lk] as number | undefined;
  if (leaf === undefined) {
    leaf = s.leaf;
    st.vals[lk] = leaf;
    save();
  }
  return { sig: signOp(a.key(), a.id, BigInt(s.epoch), leaf, op, data), leaf };
}

/** Signs and sends execute() for `a` from its cosigner; advances the local leaf on success. */
async function exec(a: Acct, op: OpType, data: Hex, label: string, scenario: string, kind: string, from?: PrivateKeyAccount) {
  // Already landed (resume): never re-sign, the account's key or epoch may have changed since.
  if (st.txs[label]?.status === "success" && st.vals[`sig:${label}`]) {
    const r = await waitRec(st.txs[label]!);
    return { r, sig: st.vals[`sig:${label}`] as Hex, leaf: st.vals[`leafFor:${label}`] as number };
  }
  const { sig, leaf } = signNext(a, op, data, label);
  st.vals[`sig:${label}`] = sig;
  save();
  const r = await send(label, scenario, kind, from ?? a.w, { address: VAULT, fn: "execute", args: [a.id, op, data, sig] });
  const s = acctState(a.name);
  if (!st.vals[`counted:${label}`]) {
    s.leaf = leaf + 1;
    s.ops += 1;
    st.vals[`counted:${label}`] = true;
    save();
  }
  return { r, sig, leaf };
}

/** Burn-leaf signature for a call that must fail and never lands. */
function burnSign(a: Acct, op: OpType, data: Hex, tag: string, over: { chainId?: bigint; vault?: Address; epoch?: bigint } = {}) {
  const lk = `burn:${a.name}:${tag}`;
  let leaf = st.vals[lk] as number | undefined;
  if (leaf === undefined) {
    const used = Object.keys(st.vals).filter((k) => k.startsWith(`burn:${a.name}:`)).length;
    leaf = 900 + used;
    st.vals[lk] = leaf;
    save();
  }
  const epoch = over.epoch ?? BigInt(acctState(a.name).epoch);
  return { sig: signOp(a.key(), a.id, epoch, leaf, op, data, over), leaf };
}

async function checkAccounting(tag: string) {
  const total = await rv<bigint>("totalBalances");
  const n = await rv<bigint>("accountCount");
  let sum = 0n;
  for (let i = 1n; i <= n; i++) sum += (await getAccount(i)).balance;
  const held = await ethBal(VAULT);
  result(
    `acct-${tag}`,
    "muhasebe",
    `Toplam bakiye tutarlılığı (${tag})`,
    "sum(balance) == totalBalances == vault ETH",
    `sum=${sum} total=${total} held=${held}`,
    sum === total && held === total,
  );
}

// ------------------------------------------------------------------ scenarios

const PRICE = parseEther("0.0014");

async function probe() {
  const [count, lc, tb, open, admin, isCol, official] = await Promise.all([
    rv<bigint>("accountCount"),
    rv<bigint>("listingCount"),
    rv<bigint>("totalBalances"),
    rv<boolean>("launchesOpen", [], FACTORY, factoryAbi as unknown as Abi),
    rv<Address>("admin", [], FACTORY, factoryAbi as unknown as Abi),
    rv<boolean>("isCollection", [GENESIS], FACTORY, factoryAbi as unknown as Abi),
    rv<boolean>("isOfficial", [GENESIS], FACTORY, factoryAbi as unknown as Abi),
  ]);
  const g = (fn: string, args: unknown[] = []) => rv<unknown>(fn, args, GENESIS, collectionAbi as unknown as Abi);
  const t = await getAccount(1n);
  console.log({
    accountCount: count,
    listingCount: lc,
    totalBalances: tb,
    launchesOpen: open,
    admin,
    isCol,
    official,
    genesis: {
      price: await g("price"),
      maxSupply: await g("maxSupply"),
      maxPerWallet: await g("maxPerWallet"),
      royaltyBps: await g("royaltyBps"),
      creatorAccountId: await g("creatorAccountId"),
      totalMinted: await g("totalMinted"),
      sealed: await g("sealed_"),
    },
    treasury: { cosigner: t.cosigner, nextLeaf: t.nextLeaf, epoch: t.keyEpoch, balance: t.balance },
    treasuryPubMatches: pubOf(treasuryKey()).toLowerCase() === treasuryJson.TREASURY_MAIN_PUB.toLowerCase(),
    marketFee: await rv<bigint>("MARKET_FEE_BPS"),
    primaryFee: await rv<bigint>("PRIMARY_FEE_BPS"),
    recoveryDelay: await rv<bigint>("RECOVERY_DELAY"),
    deployerBal: await ethBal(deployer.address),
    gasPrice: await pub.getGasPrice(),
    wallets: Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, { addr: addr(n), bal: await ethBal(addr(n)) }]))),
  });
}

async function fund(names: readonly Name[]) {
  for (const n of names) {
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

/** Tops a test wallet up so value-bearing eth_calls (and reverting sends) can be made from it. */
async function topup(n: Name, min: bigint) {
  const bal = await ethBal(addr(n));
  if (bal >= min) return;
  let i = 1;
  while (st.txs[`topup-${n}-${i}`]) i++;
  await sendEth(`topup-${n}-${i}`, "0-fonlama", deployer, addr(n), min - bal + parseEther("0.0002"));
}

async function s2Retry() {
  await step("2-wrongpay-retry", async () => {
    await topup("B", parseEther("0.0018"));
    for (const [id, v, t] of [
      ["2-wrongpay-low", "0.0013", "Eksik ödeme (B, 1 adet, 0.0013 ETH)"],
      ["2-wrongpay-high", "0.0015", "Fazla ödeme (B, 1 adet, 0.0015 ETH)"],
    ] as const) {
      await expectRevert(id, "2", t, "WrongPayment", {
        from: addr("B"),
        address: GENESIS,
        fn: "mint",
        args: [1n, A_("B").id],
        value: parseEther(v),
      });
    }
  });
}

async function s1Open(names: readonly Name[] = NAMES) {
  for (const n of names) {
    await step(`open-${n}`, async () => {
      const m = mainKey(n);
      const r = recKey(n);
      const args = [pubOf(m), pubOf(r), popSig(m, addr(n)), popSig(r, addr(n))];
      const rc = await send(`open-${n}`, "1", "openAccount", acc(n), { address: VAULT, fn: "openAccount", args });
      const ev = decodeLogs(rc).find((e) => e.eventName === "AccountOpened")!;
      const id = ev.args.accountId as bigint;
      const s = acctState(n);
      s.id = id.toString();
      save();
      const a = await getAccount(id);
      result(
        `1-open-${n}`,
        "1",
        `${n} PQ hesap açar (id ${id})`,
        "cosigner=cüzdan, nextLeaf=1, recoveryNextLeaf=1, epoch=0",
        `cosigner=${a.cosigner === addr(n)} nextLeaf=${a.nextLeaf} rec=${a.recoveryNextLeaf} epoch=${a.keyEpoch}`,
        a.cosigner === addr(n) && a.nextLeaf === 1 && a.recoveryNextLeaf === 1 && a.keyEpoch === 0,
        [`open-${n}`],
      );
    });
  }
  await step("1-attacks", async () => {
    const mA = mainKey("A");
    const rA = recKey("A");
    // Same (already public) pubkeys and PoPs, resent by A's own wallet: PoPs are valid, keys taken.
    const argsA = [pubOf(mA), pubOf(rA), popSig(mA, addr("A")), popSig(rA, addr("A"))];
    await expectRevert("1-reuse-key", "1", "Kayıtlı anahtarla tekrar hesap açma", "KeyAlreadyUsed", {
      from: addr("A"),
      address: VAULT,
      fn: "openAccount",
      args: argsA,
    });
    // B steals A's public PoPs (bound to A's wallet) and tries to register them as cosigner B.
    await expectRevert("1-foreign-pop", "1", "Başka cosigner'a bağlı PoP (B, A'nın PoP'unu kullanır)", "BadSignature", {
      from: addr("B"),
      address: VAULT,
      fn: "openAccount",
      args: argsA,
    });
    const rc = await send("1-reuse-key-onchain", "1", "openAccount (revert)", acc("A"), {
      address: VAULT,
      fn: "openAccount",
      args: argsA,
    }, { expectFail: true, gas: 1_200_000n });
    result("1-reuse-key-onchain", "1", "Kayıtlı anahtar: zincirde gönderilen tx", "status=reverted", `status=${rc.status}`, rc.status === "reverted", ["1-reuse-key-onchain"]);
  });
}

async function mintTx(n: Name, qty: bigint, label: string) {
  const a = A_(n);
  const rc = await send(label, "2", `mint x${qty}`, a.w, {
    address: GENESIS,
    fn: "mint",
    args: [qty, a.id],
    value: PRICE * qty,
  });
  const ev = decodeLogs(rc).find((e) => e.eventName === "NftMinted")!;
  const first = ev.args.firstTokenId as bigint;
  const ids = Array.from({ length: Number(qty) }, (_, i) => first + BigInt(i));
  return ids;
}

async function s2Mint() {
  await step("2-mint", async () => {
    const tBefore = await memo("2.treasuryBefore", async () => (await getAccount(1n)).balance);
    const mintedBefore = await memo("2.mintedBefore", () => rv<bigint>("totalMinted", [], GENESIS, collectionAbi as unknown as Abi));
    const plan: [Name, bigint][] = [
      ["A", 3n],
      ["B", 2n],
      ["C", 1n],
      ["D", 3n],
    ];
    const tokens: Record<string, string[]> = (st.vals["tokens"] as Record<string, string[]>) ?? {};
    let paid = 0n;
    for (const [n, q] of plan) {
      if (!tokens[n]) {
        const ids = await mintTx(n, q, `mint-${n}`);
        tokens[n] = ids.map(String);
        st.vals["tokens"] = tokens;
        save();
      }
      paid += PRICE * q;
      if (n === "A") {
        const a = A_("A");
        // the 4th-mint attempt needs the value in the wallet (the node checks it before executing)
        if (!st.txs["topup-A"] && (await ethBal(addr("A"))) < PRICE + parseEther("0.0002")) {
          await sendEth("topup-A", "0-fonlama", deployer, addr("A"), PRICE + parseEther("0.0003"));
        }
        await expectRevert("2-walletlimit", "2", "A'nın 4. mint'i", "WalletLimit", {
          from: addr("A"),
          address: GENESIS,
          fn: "mint",
          args: [1n, a.id],
          value: PRICE,
        });
        const rc = await send("2-walletlimit-onchain", "2", "mint (revert)", a.w, {
          address: GENESIS,
          fn: "mint",
          args: [1n, a.id],
          value: PRICE,
        }, { expectFail: true, gas: 600_000n });
        result("2-walletlimit-onchain", "2", "4. mint zincirde gönderildi", "status=reverted, ETH iade", `status=${rc.status}`, rc.status === "reverted", ["2-walletlimit-onchain"]);
        await s2Retry(); // wrong-payment checks from B (before B mints)
      }
    }
    // holdings and ownerOf
    for (const [n] of plan) {
      const a = A_(n);
      const h = (await holdings(a.id)).map(String).sort();
      const exp = [...tokens[n]!].sort();
      const owners = await Promise.all(tokens[n]!.map((t) => ownerOf(BigInt(t))));
      const ownAcc = await Promise.all(tokens[n]!.map((t) => rv<bigint>("ownerAccount", [GENESIS, BigInt(t)])));
      const ok =
        JSON.stringify(h) === JSON.stringify(exp) &&
        owners.every((o) => o.toLowerCase() === VAULT) &&
        ownAcc.every((x) => x === a.id);
      result(`2-hold-${n}`, "2", `${n} vault holdings + ownerOf (token ${tokens[n]!.join(",")})`, `holdings=[${exp}], ownerOf=vault, ownerAccount=${a.id}`, `holdings=[${h}], ownerOf=${[...new Set(owners)]}, ownerAccount=${[...new Set(ownAcc)]}`, ok);
    }
    const mintedAfter = await rv<bigint>("totalMinted", [], GENESIS, collectionAbi as unknown as Abi);
    result("2-totalMinted", "2", "totalMinted artışı", `${mintedBefore + 9n}`, `${mintedAfter}`, mintedAfter === big(mintedBefore) + 9n);
    const tAfter = (await getAccount(1n)).balance;
    const delta = tAfter - big(tBefore);
    const fee = (paid * 250n) / 10_000n;
    result("2-treasury", "2", "Hazine bakiyesi tüm mint gelirini alır (fee %2.5 + creator payı)", `+${paid} wei (fee ${fee} + creator ${paid - fee})`, `+${delta} wei`, delta === paid);
    // tokenURI
    const tid = BigInt(tokens.A![0]!);
    const uri = await rv<string>("tokenURI", [tid], GENESIS, collectionAbi as unknown as Abi);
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
      st.vals["tokenURI.sample"] = detail;
    } catch (e) {
      detail = `parse error ${String(e)}`;
    }
    result("2-tokenURI", "2", `tokenURI(${tid}) eth_call`, "base64 JSON + SVG image + traits", detail, ok);
    await checkAccounting("mint");
  });
}

const LIST_PRICE = parseEther("0.001");

async function s3ListBuy() {
  await step("3-list", async () => {
    const a = A_("A");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const X = BigInt(tokens.A![0]!);
    st.vals["X"] = X.toString();
    const data = enc.list(GENESIS, X, LIST_PRICE);
    const { sig, leaf } = signNext(a, OpType.List, data, "list-X");
    st.vals["listX.sig"] = sig;
    st.vals["listX.data"] = data;
    st.vals["listX.leaf"] = leaf;
    save();
    // 4(b) tampered price with A's genuine signature
    await expectRevert("4b-tamper", "4", "(b) A'nın imzası, opData'da fiyat değiştirilmiş (0.001 -> 0.0000001)", "BadSignature", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, enc.list(GENESIS, X, parseEther("0.0000001")), sig],
    });
    // 4(l) op-type confusion: same signature/data presented as a transfer op
    await expectRevert("4l-optype", "4", "(ek) Aynı imza başka op tipiyle (List imzası TransferNft olarak)", "BadSignature", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.TransferNft, data, sig],
    });
    // 4(c) B submits A's valid op from B's wallet (sent on-chain, then the same op lands via A)
    await expectRevert("4c-notcosigner", "4", "(c) B, A'nın geçerli imzalı op'unu kendi cüzdanından gönderir", "NotCosigner", {
      from: addr("B"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, sig],
    });
    const rcC = await send("4c-notcosigner-onchain", "4", "execute (revert)", acc("B"), {
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, sig],
    }, { expectFail: true, gas: 1_500_000n });
    result("4c-notcosigner-onchain", "4", "(c) zincirde gönderildi", "status=reverted", `status=${rcC.status}`, rcC.status === "reverted", ["4c-notcosigner-onchain"]);
    // 4(k) cross-account: B's wallet sends A's signature for B's own account id
    await expectRevert("4k-crossacct", "4", "(ek) A'nın imzası B'nin hesap id'si ile (B cüzdanından)", "BadSignature", {
      from: addr("B"),
      address: VAULT,
      fn: "execute",
      args: [A_("B").id, OpType.List, data, sig],
    });

    const r = await exec(a, OpType.List, data, "list-X", "3", "execute List");
    const ev = decodeLogs(r.r).find((e) => e.eventName === "Listed")!;
    st.vals["listX.id"] = (ev.args.listingId as bigint).toString();
    save();
    const lid = ev.args.listingId as bigint;
    const valid = await rv<boolean>("isListingValid", [lid]);
    result("3-list", "3", `A token #${X}'i 0.001 ETH'ye listeler (listing ${lid})`, "isListingValid=true", `isListingValid=${valid}`, valid, ["list-X"]);
  });

  await step("3-buy", async () => {
    const X = BigInt(st.vals["X"] as string);
    const lid = BigInt(st.vals["listX.id"] as string);
    const a = A_("A");
    const e = A_("E");
    const aBefore = await memo("3.aBefore", async () => (await getAccount(a.id)).balance);
    const tBefore = await memo("3.tBefore", async () => (await getAccount(1n)).balance);
    const eBefore = await memo("3.eBefore", async () => (await getAccount(e.id)).balance);
    await expectRevert("4h-wrongvalue-low", "4", "(h) Eksik msg.value ile satın alma (0.0009)", "WrongPrice", {
      from: addr("E"),
      address: VAULT,
      fn: "buy",
      args: [lid, e.id],
      value: parseEther("0.0009"),
    });
    await expectRevert("4h-wrongvalue-high", "4", "(h) Fazla msg.value ile satın alma (0.0011)", "WrongPrice", {
      from: addr("E"),
      address: VAULT,
      fn: "buy",
      args: [lid, e.id],
      value: parseEther("0.0011"),
    });
    const rcH = await send("4h-wrongvalue-onchain", "4", "buy (revert)", e.w, {
      address: VAULT,
      fn: "buy",
      args: [lid, e.id],
      value: parseEther("0.0009"),
    }, { expectFail: true, gas: 400_000n });
    result("4h-wrongvalue-onchain", "4", "(h) yanlış msg.value zincirde gönderildi", "status=reverted", `status=${rcH.status}`, rcH.status === "reverted", ["4h-wrongvalue-onchain"]);
    await send("buy-X", "3", "buy", e.w, { address: VAULT, fn: "buy", args: [lid, e.id], value: LIST_PRICE });
    const fee = (LIST_PRICE * 100n) / 10_000n;
    const roy = (LIST_PRICE * 500n) / 10_000n;
    const aAfter = (await getAccount(a.id)).balance;
    const tAfter = (await getAccount(1n)).balance;
    const eAfter = (await getAccount(e.id)).balance;
    result("3-seller", "3", "A'nın vault bakiyesi", `+${LIST_PRICE - fee - roy} wei (fiyat - %1 - %5)`, `+${aAfter - big(aBefore)} wei`, aAfter - big(aBefore) === LIST_PRICE - fee - roy, ["buy-X"]);
    result("3-treasury", "3", "Hazine fee + royalty alır", `+${fee + roy} wei (${fee} + ${roy})`, `+${tAfter - big(tBefore)} wei`, tAfter - big(tBefore) === fee + roy, ["buy-X"]);
    result("3-buyer-bal", "3", "E'nin vault bakiyesi değişmez (cüzdandan ödedi)", "+0", `+${eAfter - big(eBefore)}`, eAfter === big(eBefore));
    const own = await rv<bigint>("ownerAccount", [GENESIS, X]);
    const eh = (await holdings(e.id)).map(String);
    const ah = (await holdings(a.id)).map(String);
    result("3-move", "3", `NFT #${X} E'nin hesabına geçer`, `ownerAccount=${e.id}, E holdings içerir, A içermez`, `ownerAccount=${own}, E=[${eh}], A=[${ah}]`, own === e.id && eh.includes(X.toString()) && !ah.includes(X.toString()));
    const valid = await rv<boolean>("isListingValid", [lid]);
    result("3-closed", "3", "Satılan listing kapanır", "isListingValid=false", `isListingValid=${valid}`, !valid);
    await checkAccounting("buy");
  });
}

async function s4Attacks() {
  await step("4-replay", async () => {
    const a = A_("A");
    const sig = st.vals["listX.sig"] as Hex;
    const data = st.vals["listX.data"] as Hex;
    await expectRevert("4a-replay", "4", "(a) A'nın kullanılmış list imzasının aynen tekrarı", "BadLeaf", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, sig],
    });
    const rc = await send("4a-replay-onchain", "4", "execute (revert)", a.w, {
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, sig],
    }, { expectFail: true, gas: 1_500_000n });
    result("4a-replay-onchain", "4", "(a) tekrar zincirde gönderildi", "status=reverted", `status=${rc.status}`, rc.status === "reverted", ["4a-replay-onchain"]);
    // (d) lower leaf than nextLeaf: an old (already public) leaf-1 signature carried onto a withdraw.
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    await expectRevert("4d-lowleaf", "4", "(d) nextLeaf'ten düşük leaf ile yeni op (eski leaf imzası, withdraw)", "BadLeaf", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.WithdrawEth, enc.withdraw(addr("A"), 1n), sig],
    });
    // leaf 0 (the PoP leaf) is also below nextLeaf
    const pop0 = popSig(mainKey("A"), addr("A"));
    await expectRevert("4d-leaf0", "4", "(d) leaf 0 (PoP imzası) ile op", "BadLeaf", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.UnvaultNft, enc.nft(GENESIS, BigInt(tokens.A![1]!), addr("A")), pop0],
    });
  });

  await step("4-digest", async () => {
    const a = A_("A");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const Y = BigInt(tokens.A![1]!);
    const data = enc.list(GENESIS, Y, LIST_PRICE);
    const s1 = burnSign(a, OpType.List, data, "epoch+1", { epoch: 1n });
    await expectRevert("4e-epoch", "4", `(e) keyEpoch+1 ile imza (leaf ${s1.leaf})`, "BadSignature", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, s1.sig],
    });
    const s2 = burnSign(a, OpType.List, data, "chain31337", { chainId: 31337n });
    await expectRevert("4e-chain", "4", `(e) chainId 31337 için imza (leaf ${s2.leaf})`, "BadSignature", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, s2.sig],
    });
    const s3 = burnSign(a, OpType.List, data, "othervault", { vault: FACTORY });
    await expectRevert("4e-vault", "4", `(e) farklı vault adresi için imza (leaf ${s3.leaf})`, "BadSignature", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, data, s3.sig],
    });
    // withdraw more than balance with a genuine signature
    const bal = (await getAccount(a.id)).balance;
    const wd = enc.withdraw(addr("A"), bal + 1n);
    const s4 = burnSign(a, OpType.WithdrawEth, wd, "overdraw");
    await expectRevert("4m-overdraw", "4", `(ek) Bakiyeden fazla withdraw (geçerli imza, leaf ${s4.leaf})`, "InsufficientBalance", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.WithdrawEth, wd, s4.sig],
    });
  });

  await step("4-foreign", async () => {
    const b = A_("B");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const Y = BigInt(tokens.A![1]!);
    const d1 = enc.list(GENESIS, Y, LIST_PRICE);
    const s1 = burnSign(b, OpType.List, d1, "list-A-token");
    await expectRevert("4f-list", "4", `(f) B, A'nın token #${Y}'sini kendi hesabından listeler`, "NotHolder", {
      from: addr("B"),
      address: VAULT,
      fn: "execute",
      args: [b.id, OpType.List, d1, s1.sig],
    });
    const d2 = enc.transfer(GENESIS, Y, b.id);
    const s2 = burnSign(b, OpType.TransferNft, d2, "transfer-A-token");
    await expectRevert("4f-transfer", "4", `(f) B, A'nın token #${Y}'sini kendi hesabından transfer eder`, "NotHolder", {
      from: addr("B"),
      address: VAULT,
      fn: "execute",
      args: [b.id, OpType.TransferNft, d2, s2.sig],
    });
    const d3 = enc.nft(GENESIS, Y, addr("B"));
    const s3 = burnSign(b, OpType.UnvaultNft, d3, "unvault-A-token");
    await expectRevert("4f-unvault", "4", `(f) B, A'nın token #${Y}'sini kendi cüzdanına unvault eder`, "NotHolder", {
      from: addr("B"),
      address: VAULT,
      fn: "execute",
      args: [b.id, OpType.UnvaultNft, d3, s3.sig],
    });
  });

  await step("4-stale", async () => {
    const a = A_("A");
    const b = A_("B");
    const e = A_("E");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const Y = BigInt(tokens.A![1]!);
    st.vals["Y"] = Y.toString();
    const r = await exec(a, OpType.List, enc.list(GENESIS, Y, LIST_PRICE), "list-Y", "4", "execute List");
    const lid = decodeLogs(r.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    st.vals["listY.id"] = lid.toString();
    save();
    await exec(a, OpType.TransferNft, enc.transfer(GENESIS, Y, b.id), "transfer-Y-to-B", "4", "execute TransferNft");
    await topup("E", parseEther("0.0035"));
    const valid = await rv<boolean>("isListingValid", [lid]);
    const own = await rv<bigint>("ownerAccount", [GENESIS, Y]);
    await expectRevert("4g-stale", "4", `(g) A listeler (#${lid}), token B'ye transfer edilir, E eski listing'i almaya çalışır`, "ListingInactive", {
      from: addr("E"),
      address: VAULT,
      fn: "buy",
      args: [lid, e.id],
      value: LIST_PRICE,
    });
    const rc = await send("4g-stale-onchain", "4", "buy (revert)", e.w, {
      address: VAULT,
      fn: "buy",
      args: [lid, e.id],
      value: LIST_PRICE,
    }, { expectFail: true, gas: 400_000n });
    result("4g-stale-state", "4", "(g) transfer sonrası durum", `isListingValid=false, ownerAccount=${b.id}, tx reverted`, `isListingValid=${valid}, ownerAccount=${own}, tx ${rc.status}`, !valid && own === b.id && rc.status === "reverted", ["list-Y", "transfer-Y-to-B", "4g-stale-onchain"]);
  });

  await step("4-admin", async () => {
    const fAbi = factoryAbi as unknown as Abi;
    await expectRevert("4i-recordmint", "4", "(i) Fabrikaya ait olmayan çağıran recordMint", "NotCollection", {
      from: addr("A"),
      address: VAULT,
      fn: "recordMint",
      args: [1n, 1n, A_("A").id],
    });
    await expectRevert("4i-deposit", "4", "(i) Fabrikaya ait olmayan koleksiyonla depositNFT", "NotCollection", {
      from: addr("A"),
      address: VAULT,
      fn: "depositNFT",
      args: [FACTORY, 1n, A_("A").id],
    });
    const rcI = await send("4i-recordmint-onchain", "4", "recordMint (revert)", acc("A"), {
      address: VAULT,
      fn: "recordMint",
      args: [1n, 1n, A_("A").id],
    }, { expectFail: true, gas: 200_000n });
    result("4i-recordmint-onchain", "4", "(i) recordMint zincirde gönderildi", "status=reverted", `status=${rcI.status}`, rcI.status === "reverted", ["4i-recordmint-onchain"]);
    await expectRevert("4j-allow", "4", "(j) Admin olmayan setCreatorAllowed", "NotAdmin", {
      from: addr("A"),
      address: FACTORY,
      fn: "setCreatorAllowed",
      args: [addr("A"), true],
      abi: fAbi,
    });
    await expectRevert("4j-open", "4", "(j) Admin olmayan openLaunches", "NotAdmin", {
      from: addr("A"),
      address: FACTORY,
      fn: "openLaunches",
      args: [],
      abi: fAbi,
    });
    await expectRevert("4j-transfer", "4", "(ek) Admin olmayan transferAdmin", "NotAdmin", {
      from: addr("A"),
      address: FACTORY,
      fn: "transferAdmin",
      args: [addr("A")],
      abi: fAbi,
    });
    await expectRevert("4j-accept", "4", "(ek) Bekleyen admin yokken acceptAdmin", "NotAdmin", {
      from: addr("A"),
      address: FACTORY,
      fn: "acceptAdmin",
      args: [],
      abi: fAbi,
    });
    const cfg = {
      name: "Rogue",
      symbol: "RG",
      description: "x",
      baseURI: "ipfs://x/",
      maxSupply: 10n,
      price: 1n,
      maxPerWallet: 1n,
      startTime: 0n,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: A_("A").id,
    };
    await expectRevert("4j-create", "4", "(j) Allowlist dışı cüzdan createCollection", "LaunchesClosed", {
      from: addr("A"),
      address: FACTORY,
      fn: "createCollection",
      args: [cfg],
      abi: fAbi,
    });
    const rcJ = await send("4j-allow-onchain", "4", "setCreatorAllowed (revert)", acc("A"), {
      address: FACTORY,
      fn: "setCreatorAllowed",
      args: [addr("A"), true],
      abi: fAbi,
    }, { expectFail: true, gas: 100_000n });
    const allowed = await rv<boolean>("allowedCreator", [addr("A")], FACTORY, fAbi);
    const open = await rv<boolean>("launchesOpen", [], FACTORY, fAbi);
    const admin = await rv<Address>("admin", [], FACTORY, fAbi);
    result("4j-onchain", "4", "(j) setCreatorAllowed zincirde gönderildi; durum değişmedi", `reverted, allowedCreator(A)=false, launchesOpen=false, admin=deployer`, `${rcJ.status}, allowed=${allowed}, open=${open}, admin=${admin === deployer.address}`, rcJ.status === "reverted" && !allowed && !open && admin === deployer.address, ["4j-allow-onchain"]);
  });
}

async function s5CancelEdit() {
  await step("5-cancel-edit", async () => {
    const a = A_("A");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const Z = BigInt(tokens.A![2]!);
    st.vals["Z"] = Z.toString();
    const r1 = await exec(a, OpType.List, enc.list(GENESIS, Z, parseEther("0.002")), "list-Z", "5", "execute List");
    const l1 = decodeLogs(r1.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    await expectRevert("5-already", "5", "Zaten listeli token'ı tekrar listeleme", "AlreadyListed", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.List, enc.list(GENESIS, Z, parseEther("0.003")), burnSign(a, OpType.List, enc.list(GENESIS, Z, parseEther("0.003")), "relist-while-active").sig],
    });
    await exec(a, OpType.Cancel, enc.uint(l1), "cancel-Z", "5", "execute Cancel");
    const v1 = await rv<boolean>("isListingValid", [l1]);
    const L1 = await rv<{ active: boolean }>("getListing", [l1]);
    result("5-cancel", "5", `A listing #${l1}'i iptal eder`, "active=false, isListingValid=false", `active=${L1.active}, isListingValid=${v1}`, !L1.active && !v1, ["list-Z", "cancel-Z"]);
    await expectRevert("5-buy-cancelled", "5", "İptal edilmiş listing'i satın alma", "ListingInactive", {
      from: addr("E"),
      address: VAULT,
      fn: "buy",
      args: [l1, A_("E").id],
      value: parseEther("0.002"),
    });
    await expectRevert("5-cancel-twice", "5", "İptal edilmiş listing'i tekrar iptal (geçerli imza)", "ListingInactive", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [a.id, OpType.Cancel, enc.uint(l1), burnSign(a, OpType.Cancel, enc.uint(l1), "cancel-twice").sig],
    });
    // edit = cancel + relist at a new price
    const r2 = await exec(a, OpType.List, enc.list(GENESIS, Z, parseEther("0.0015")), "relist-Z", "5", "execute List");
    const l2 = decodeLogs(r2.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    await exec(a, OpType.Cancel, enc.uint(l2), "edit-cancel-Z", "5", "execute Cancel");
    const r3 = await exec(a, OpType.List, enc.list(GENESIS, Z, parseEther("0.0012")), "edit-relist-Z", "5", "execute List");
    const l3 = decodeLogs(r3.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    const L3 = await rv<{ price: bigint; active: boolean }>("getListing", [l3]);
    const act = await rv<bigint>("activeListing", [GENESIS, Z]);
    const v2 = await rv<boolean>("isListingValid", [l2]);
    const v3 = await rv<boolean>("isListingValid", [l3]);
    result("5-edit", "5", `Fiyat düzenleme: #${l2} (0.0015) iptal, #${l3} (0.0012) yeni`, `eski geçersiz, yeni geçerli, price=0.0012, activeListing=${l3}`, `eski valid=${v2}, yeni valid=${v3}, price=${L3.price}, activeListing=${act}`, !v2 && v3 && L3.price === parseEther("0.0012") && act === l3, ["relist-Z", "edit-cancel-Z", "edit-relist-Z"]);
    st.vals["listZ.id"] = l3.toString();
    save();
  });
}

async function s6TransferUnvault() {
  await step("6-transfer", async () => {
    const b = A_("B");
    const c = A_("C");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const T = BigInt(tokens.B![0]!);
    st.vals["T6"] = T.toString();
    await exec(b, OpType.TransferNft, enc.transfer(GENESIS, T, c.id), "transfer-B-to-C", "6", "execute TransferNft");
    const own = await rv<bigint>("ownerAccount", [GENESIS, T]);
    const ch = (await holdings(c.id)).map(String);
    const bh = (await holdings(b.id)).map(String);
    result("6-transfer", "6", `B token #${T}'yi C hesabına transfer eder`, `ownerAccount=${c.id}`, `ownerAccount=${own}, C=[${ch}], B=[${bh}]`, own === c.id && ch.includes(T.toString()) && !bh.includes(T.toString()), ["transfer-B-to-C"]);
  });
  await step("6-unvault", async () => {
    const c = A_("C");
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const U = BigInt(tokens.C![0]!);
    st.vals["U6"] = U.toString();
    const before = await memo("6.cHoldBefore", async () => (await holdings(c.id)).map(String).sort());
    await exec(c, OpType.UnvaultNft, enc.nft(GENESIS, U, addr("C")), "unvault-C", "6", "execute UnvaultNft");
    const o = await ownerOf(U);
    const left = await rv<boolean>("everLeft", [U], GENESIS, collectionAbi as unknown as Abi);
    const own = await rv<bigint>("ownerAccount", [GENESIS, U]);
    result("6-unvault", "6", `C token #${U}'yi cüzdanına çıkarır`, "ownerOf=C cüzdanı, everLeft=true, ownerAccount=0", `ownerOf=${o === addr("C") ? "C" : o}, everLeft=${left}, ownerAccount=${own}`, o === addr("C") && left && own === 0n, ["unvault-C"]);
    await expectRevert("6-deposit-thief", "6", "(ek) B, C'nin cüzdanındaki token'ı depositNFT ile çekmeye çalışır (vault onaysız)", "ERC721InsufficientApproval", {
      from: addr("B"),
      address: VAULT,
      fn: "depositNFT",
      args: [GENESIS, U, A_("B").id],
    });
    await send("approve-C", "6", "ERC721 approve", acc("C"), {
      address: GENESIS,
      fn: "approve",
      args: [VAULT, U],
      abi: collectionAbi as unknown as Abi,
    });
    // Even with the vault approved, a third party cannot pull C's token into its own account.
    await expectRevert("6-deposit-thief-approved", "6", "(ek) Vault onaylıyken B, C'nin token'ını kendi hesabına depositNFT", "ERC721IncorrectOwner", {
      from: addr("B"),
      address: VAULT,
      fn: "depositNFT",
      args: [GENESIS, U, A_("B").id],
    });
    await send("deposit-C", "6", "depositNFT", acc("C"), { address: VAULT, fn: "depositNFT", args: [GENESIS, U, c.id] });
    const o2 = await ownerOf(U);
    const own2 = await rv<bigint>("ownerAccount", [GENESIS, U]);
    const after = (await holdings(c.id)).map(String).sort();
    result("6-deposit", "6", `C token #${U}'yi depositNFT ile geri koyar`, `ownerOf=vault, ownerAccount=${c.id}, holdings=[${before}]`, `ownerOf=${o2.toLowerCase() === VAULT ? "vault" : o2}, ownerAccount=${own2}, holdings=[${after}]`, o2.toLowerCase() === VAULT && own2 === c.id && JSON.stringify(after) === JSON.stringify(before), ["approve-C", "deposit-C"]);
  });
}

async function s7Withdraw() {
  await step("7-withdraw", async () => {
    const a = A_("A");
    const balBefore = await memo("7.aVault", async () => (await getAccount(a.id)).balance);
    const amount = big(balBefore) / 2n;
    st.vals["7.amount"] = amount.toString();
    const wBefore = await memo("7.aWallet", () => ethBal(addr("A")));
    const tbBefore = await memo("7.total", () => rv<bigint>("totalBalances"));
    const r = await exec(a, OpType.WithdrawEth, enc.withdraw(addr("A"), amount), "withdraw-A", "7", "execute WithdrawEth");
    const fee = r.r.gasUsed * r.r.effectiveGasPrice;
    const wAfter = await ethBal(addr("A"));
    const balAfter = (await getAccount(a.id)).balance;
    const tbAfter = await rv<bigint>("totalBalances");
    const ok = balAfter === big(balBefore) - amount && wAfter === big(wBefore) + amount - fee && tbAfter === big(tbBefore) - amount;
    result("7-withdraw", "7", `A vault bakiyesinden ${amount} wei çeker`, `vault -${amount}, cüzdan +${amount} - gas(${fee}), totalBalances -${amount}`, `vault ${balAfter - big(balBefore)}, cüzdan ${wAfter - big(wBefore)}, totalBalances ${tbAfter - big(tbBefore)}`, ok, ["withdraw-A"]);
    await checkAccounting("withdraw");
  });
}

async function s8Rotate() {
  await step("8-rotate", async () => {
    const d = A_("D");
    const s = acctState("D");
    const newKey = mainKey("D", 1n);
    const data = enc.rotate(pubOf(newKey), popSig(newKey, addr("D")));
    const rotLabel = "rotate-D";
    const tokens0 = st.vals["tokens"] as Record<string, string[]>;
    const T0 = BigInt(tokens0.D![0]!);
    // v2 change: a listing made before the rotation must die with it
    const pre = await exec(d, OpType.List, enc.list(GENESIS, T0, parseEther("0.002")), "list-D-prerotate", "13", "execute List");
    const preId = decodeLogs(pre.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    st.vals["13.preRotateListing"] = preId.toString();
    const genBefore = await memo("13.genBeforeRotate", async () => (await getAccount(d.id)).listingGen);
    await exec(d, OpType.RotateKey, data, rotLabel, "8", "execute RotateKey");
    if (!st.vals["rotated:D"]) {
      st.vals["oldLeafAfterRotate:D"] = s.leaf;
      st.vals["opsBeforeRotate:D"] = s.ops;
      s.epoch = 1;
      s.leaf = 1;
      s.ops = 0;
      st.vals["rotated:D"] = true;
      save();
    }
    const acc_ = await getAccount(d.id);
    result("8-rotate", "8", "D yeni anahtara döner (epoch 1, PoP)", `keyEpoch=1, nextLeaf=1, main.I=${keyId(newKey)}`, `keyEpoch=${acc_.keyEpoch}, nextLeaf=${acc_.nextLeaf}, main.I=${acc_.main.I}`, acc_.keyEpoch === 1 && acc_.nextLeaf === 1 && acc_.main.I.toLowerCase() === keyId(newKey).toLowerCase(), [rotLabel]);
    {
      const validPre = await rv<boolean>("isListingValid", [preId]);
      const genAfter = (await getAccount(d.id)).listingGen;
      result("13-rotate-invalid", "13", `D token #${T0}'yi listeler (#${preId}), sonra RotateKey`, `isListingValid=false, listingGen ${genBefore} -> ${Number(genBefore) + 1}`, `isListingValid=${validPre}, listingGen ${genBefore} -> ${genAfter}`, !validPre && genAfter === Number(genBefore) + 1, ["list-D-prerotate", rotLabel]);
      await topup("E", parseEther("0.0028"));
      await expectRevert("13-rotate-buy", "13", `E rotasyon öncesi listing'i (#${preId}) satın almaya çalışır`, "ListingInactive", {
        from: addr("E"),
        address: VAULT,
        fn: "buy",
        args: [preId, A_("E").id],
        value: parseEther("0.002"),
      });
      const rcB = await send("13-rotate-buy-onchain", "13", "buy (revert)", acc("E"), {
        address: VAULT,
        fn: "buy",
        args: [preId, A_("E").id],
        value: parseEther("0.002"),
      }, { expectFail: true, gas: 400_000n });
      result("13-rotate-buy-onchain", "13", "Ölü listing'i satın alma zincirde gönderildi", "status=reverted, ETH iade", `status=${rcB.status}`, rcB.status === "reverted", ["13-rotate-buy-onchain"]);
    }
    const tokens = st.vals["tokens"] as Record<string, string[]>;
    const T = BigInt(tokens.D![0]!);
    const ldata = enc.list(GENESIS, T, parseEther("0.003"));
    const oldKey = mainKey("D", 0n);
    // old key signs the digest for the current epoch
    const lk = "burn:D:oldkey-epoch1";
    const leafOld = (st.vals[lk] as number) ?? 950;
    st.vals[lk] = leafOld;
    const sOld = signOp(oldKey, d.id, 1n, leafOld, OpType.List, ldata);
    await expectRevert("8-old-new-epoch", "8", "Eski anahtarla (yeni epoch digest'i) op", "BadSignature", {
      from: addr("D"),
      address: VAULT,
      fn: "execute",
      args: [d.id, OpType.List, ldata, sOld],
    });
    const lk2 = "burn:D:oldkey-epoch0";
    const leafOld2 = (st.vals[lk2] as number) ?? 951;
    st.vals[lk2] = leafOld2;
    const sOld2 = signOp(oldKey, d.id, 0n, leafOld2, OpType.List, ldata);
    await expectRevert("8-old-old-epoch", "8", "Eski anahtarla (eski epoch digest'i) op", "BadSignature", {
      from: addr("D"),
      address: VAULT,
      fn: "execute",
      args: [d.id, OpType.List, ldata, sOld2],
    });
    await exec(A_("D"), OpType.List, ldata, "list-D-newkey", "8", "execute List");
    const lid = await rv<bigint>("activeListing", [GENESIS, T]);
    const v = await rv<boolean>("isListingValid", [lid]);
    result("8-newkey", "8", `Yeni anahtarla op (token #${T} listelenir)`, "başarılı, listing geçerli", `listing #${lid} valid=${v}`, v, ["list-D-newkey"]);
    result("13-rotate-relist", "13", `Rotasyondan sonra aynı token (#${T}) yeni anahtarla tekrar listelenir`, "yeni listing geçerli, eski geçersiz", `yeni #${lid} valid=${v}, eski #${preId} valid=${await rv<boolean>("isListingValid", [preId])}`, v && lid !== preId, ["list-D-newkey"]);
  });
}

async function s9Cosigner() {
  await step("9-cosigner", async () => {
    const e = A_("E");
    const X0 = BigInt(st.vals["X"] as string);
    const pre = await exec(e, OpType.List, enc.list(GENESIS, X0, parseEther("0.002")), "list-E-precosigner", "13", "execute List");
    const preId = decodeLogs(pre.r).find((x) => x.eventName === "Listed")!.args.listingId as bigint;
    const validBefore = await rv<boolean>("isListingValid", [preId]);
    const genBefore = await memo("13.genBeforeCosigner", async () => (await getAccount(e.id)).listingGen);
    await exec(e, OpType.SetCosigner, enc.address(addr("F")), "setcosigner-E", "9", "execute SetCosigner");
    {
      const validAfter = await rv<boolean>("isListingValid", [preId]);
      const genAfter = (await getAccount(e.id)).listingGen;
      result("13-cosigner-invalid", "13", `E token #${X0}'i listeler (#${preId}), sonra SetCosigner`, `önce geçerli, sonra isListingValid=false, listingGen ${genBefore} -> ${Number(genBefore) + 1}`, `önce ${validBefore}, sonra ${validAfter}, listingGen ${genBefore} -> ${genAfter}`, validBefore && !validAfter && genAfter === Number(genBefore) + 1, ["list-E-precosigner", "setcosigner-E"]);
      await topup("C", parseEther("0.0024"));
      await expectRevert("13-cosigner-buy", "13", `C, cosigner değişiminden önceki listing'i (#${preId}) satın almaya çalışır`, "ListingInactive", {
        from: addr("C"),
        address: VAULT,
        fn: "buy",
        args: [preId, A_("C").id],
        value: parseEther("0.002"),
      });
    }
    const cos = await rv<Address>("cosignerOf", [e.id]);
    const ofF = await rv<bigint[]>("accountsOf", [addr("F")]);
    result("9-set", "9", "E cosigner'ını F cüzdanına taşır", `cosignerOf(E)=F, accountsOf(F) içerir ${e.id}`, `cosigner=${cos === addr("F") ? "F" : cos}, accountsOf(F)=[${ofF}]`, cos === addr("F") && ofF.includes(e.id), ["setcosigner-E"]);
    const X = BigInt(st.vals["X"] as string);
    const data = enc.list(GENESIS, X, parseEther("0.0025"));
    const { sig } = signNext(e, OpType.List, data, "list-E-via-F");
    await expectRevert("9-old-wallet", "9", "E'nin eski cüzdanı E imzalı op'u gönderir", "NotCosigner", {
      from: addr("E"),
      address: VAULT,
      fn: "execute",
      args: [e.id, OpType.List, data, sig],
    });
    const rc = await send("9-old-wallet-onchain", "9", "execute (revert)", acc("E"), {
      address: VAULT,
      fn: "execute",
      args: [e.id, OpType.List, data, sig],
    }, { expectFail: true, gas: 1_500_000n });
    result("9-old-wallet-onchain", "9", "Eski cüzdan: zincirde gönderildi", "status=reverted", `status=${rc.status}`, rc.status === "reverted", ["9-old-wallet-onchain"]);
    await exec(e, OpType.List, data, "list-E-via-F", "9", "execute List (F cüzdanından)", acc("F"));
    const lid = await rv<bigint>("activeListing", [GENESIS, X]);
    const v = await rv<boolean>("isListingValid", [lid]);
    result("9-new-wallet", "9", `F cüzdanı + E anahtarı E hesabı için op (token #${X} listelenir)`, "başarılı", `listing #${lid} valid=${v}`, v, ["list-E-via-F"]);
  });
}

async function s10Recovery() {
  await step("10-recovery", async () => {
    const f = A_("F");
    const s = acctState("F");
    const delay = await rv<bigint>("RECOVERY_DELAY");
    const startRec = async (tag: string, masterKey: string, scenarioLabel: string) => {
      const nm = tree(W.F!.extra![masterKey]!, KeyPurpose.Main, 0n);
      const newPub = pubOf(nm);
      const newPop = popSig(nm, addr("F"));
      const lk = `recleaf:${tag}`;
      let leaf = st.vals[lk] as number | undefined;
      if (leaf === undefined) {
        leaf = s.recLeaf;
        st.vals[lk] = leaf;
        save();
      }
      const data = encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [addr("F"), newPub]);
      const recSig = signOp(recKey("F"), f.id, BigInt(s.epoch), leaf, OpType.StartRecovery, data);
      // anyone may submit startRecovery; send from the deployer to show no cosigner is needed
      const rc = await send(scenarioLabel, "10", "startRecovery", deployer, {
        address: VAULT,
        fn: "startRecovery",
        args: [f.id, addr("F"), newPub, newPop, recSig],
      });
      if (!st.vals[`counted:${scenarioLabel}`]) {
        s.recLeaf = leaf + 1;
        s.recOps += 1;
        st.vals[`counted:${scenarioLabel}`] = true;
        save();
      }
      return { rc, nm, recSig, data, newPub, newPop };
    };
    const r1 = await startRec("r1", "recNewMain1", "startrecovery-F-1");
    const p1 = await rv<{ newCosigner: Address; readyAt: bigint; newMain: { I: Hex } }>("getRecovery", [f.id]);
    const blk = await pub.getBlock({ blockNumber: r1.rc.blockNumber });
    result("10-start", "10", "F kurtarma anahtarıyla recovery başlatır (deployer gönderir)", `readyAt = blok zamanı + ${delay}s, newMain=${keyId(r1.nm)}`, `readyAt=${p1.readyAt} (blok ${blk.timestamp}, fark ${p1.readyAt - blk.timestamp}s), newMain=${p1.newMain.I}`, p1.readyAt === blk.timestamp + delay && p1.newMain.I.toLowerCase() === keyId(r1.nm).toLowerCase(), ["startrecovery-F-1"]);
    await expectRevert("10-replay-rec", "10", "Kullanılmış recovery imzasının tekrarı", "BadLeaf", {
      from: addr("B"),
      address: VAULT,
      fn: "startRecovery",
      args: [f.id, addr("F"), r1.newPub, r1.newPop, r1.recSig],
    });
    await expectRevert("10-early-finalize", "10", "Gecikme dolmadan finalizeRecovery", "RecoveryNotReady", {
      from: addr("B"),
      address: VAULT,
      fn: "finalizeRecovery",
      args: [f.id],
    });
    await exec(f, OpType.CancelRecovery, "0x", "cancelrecovery-F-1", "10", "execute CancelRecovery");
    const p2 = await rv<{ readyAt: bigint; newCosigner: Address }>("getRecovery", [f.id]);
    result("10-cancel", "10", "F ana anahtarı recovery'yi iptal eder", "readyAt=0, newCosigner=0x0", `readyAt=${p2.readyAt}, newCosigner=${p2.newCosigner}`, p2.readyAt === 0n && /^0x0+$/.test(p2.newCosigner), ["cancelrecovery-F-1"]);
    await expectRevert("10-norecovery", "10", "Bekleyen recovery yokken finalizeRecovery", "NoRecovery", {
      from: addr("B"),
      address: VAULT,
      fn: "finalizeRecovery",
      args: [f.id],
    });
    // the cancelled request's new key stays burned
    await expectRevert("10-reuse-newkey", "10", "İptal edilen recovery'nin yeni anahtarıyla tekrar başlatma (yeni recovery leaf)", "KeyAlreadyUsed", {
      from: addr("B"),
      address: VAULT,
      fn: "startRecovery",
      args: [f.id, addr("F"), r1.newPub, r1.newPop, signOp(recKey("F"), f.id, BigInt(s.epoch), 960, OpType.StartRecovery, r1.data)],
    });
    // start again and leave it to show the timer, then cancel it so the account is clean
    const r2 = await startRec("r2", "recNewMain2", "startrecovery-F-2");
    const p3 = await rv<{ readyAt: bigint }>("getRecovery", [f.id]);
    const blk2 = await pub.getBlock({ blockNumber: r2.rc.blockNumber });
    const fin = await expectRevert("10-early-finalize-2", "10", "İkinci recovery: gecikme dolmadan finalizeRecovery", "RecoveryNotReady", {
      from: addr("C"),
      address: VAULT,
      fn: "finalizeRecovery",
      args: [f.id],
    });
    result("10-timer", "10", "İkinci recovery: zamanlayıcı", `readyAt = ${blk2.timestamp} + ${delay}`, `readyAt=${p3.readyAt}, finalize -> ${fin}`, p3.readyAt === blk2.timestamp + delay, ["startrecovery-F-2"]);
    await exec(f, OpType.CancelRecovery, "0x", "cancelrecovery-F-2", "10", "execute CancelRecovery");
    const p4 = await rv<{ readyAt: bigint }>("getRecovery", [f.id]);
    const acc_ = await getAccount(f.id);
    result("10-final", "10", "Son durum: bekleyen recovery yok, hesap değişmedi", `readyAt=0, cosigner=F, epoch=0, recoveryNextLeaf=3`, `readyAt=${p4.readyAt}, cosigner=${acc_.cosigner === addr("F") ? "F" : acc_.cosigner}, epoch=${acc_.keyEpoch}, recoveryNextLeaf=${acc_.recoveryNextLeaf}`, p4.readyAt === 0n && acc_.cosigner === addr("F") && acc_.keyEpoch === 0 && acc_.recoveryNextLeaf === 3, ["cancelrecovery-F-2"]);
  });
}

async function s11Treasury() {
  await step("11-treasury", async () => {
    const t = T_();
    const s = acctState("T");
    s.id = "1";
    const onchain = await getAccount(1n);
    if (st.vals["T.init"] === undefined) {
      // The treasury key is shared with the v1 vault: skip every leaf it ever signed there.
      const used = Object.keys(st.sigs[keyId(treasuryKey())] ?? {}).map(Number);
      const start = Math.max(onchain.nextLeaf, used.length ? Math.max(...used) + 1 : 0);
      st.vals["T.init"] = start;
      st.vals["T.onchainInit"] = onchain.nextLeaf;
      s.leaf = start;
      save();
    }
    if (pubOf(treasuryKey()).toLowerCase() !== treasuryJson.TREASURY_MAIN_PUB.toLowerCase()) throw new Error("treasury key mismatch");
    const balBefore = await memo("11.bal", async () => onchain.balance);
    const amount = parseEther("0.001");
    const dBefore = await memo("11.dep", () => ethBal(deployer.address));
    const r = await exec(t, OpType.WithdrawEth, enc.withdraw(deployer.address, amount), "withdraw-treasury", "11", "execute WithdrawEth (hazine)");
    const fee = r.r.gasUsed * r.r.effectiveGasPrice;
    const balAfter = (await getAccount(1n)).balance;
    const dAfter = await ethBal(deployer.address);
    result("11-treasury", "11", `Hazine (hesap 1) ${amount} wei'yi deployer'a çeker (hazine ana anahtarı + deployer cosigner)`, `hazine -${amount}, deployer +${amount} - gas(${fee})`, `hazine ${balAfter - big(balBefore)}, deployer ${dAfter - big(dBefore)}`, balAfter === big(balBefore) - amount && dAfter === big(dBefore) + amount - fee, ["withdraw-treasury"]);
    // A's wallet tries the treasury op with the treasury's own (now spent) signature
    await expectRevert("11-notcosigner", "11", "Hazine imzasını başka cüzdan gönderir", "NotCosigner", {
      from: addr("A"),
      address: VAULT,
      fn: "execute",
      args: [1n, OpType.WithdrawEth, enc.withdraw(addr("A"), amount), r.sig],
    });
    await checkAccounting("treasury");
  });
}

async function s12Leaves() {
  await step("12-leaves", async () => {
    for (const n of [...NAMES, "T"] as const) {
      const s = acctState(n);
      const id = BigInt(s.id!);
      const a = await getAccount(id);
      const base = n === "T" ? Number(st.vals["T.init"]) : 1;
      const expected = base + s.ops;
      const recExp = 1 + s.recOps;
      const extra = n === "D" ? ` (rotasyon öncesi ${st.vals["opsBeforeRotate:D"]} op, epoch 0 nextLeaf ${st.vals["oldLeafAfterRotate:D"]}; rotasyon nextLeaf'i 1'e sıfırlar)` : "";
      result(`12-${n}`, "12", `${n === "T" ? "Hazine" : n} (hesap ${id}) leaf sayımı${extra}`, `nextLeaf=${expected} (${base} + ${s.ops} başarılı op), recoveryNextLeaf=${n === "T" ? a.recoveryNextLeaf : recExp}`, `nextLeaf=${a.nextLeaf}, recoveryNextLeaf=${a.recoveryNextLeaf}, epoch=${a.keyEpoch}`, a.nextLeaf === expected && (n === "T" || a.recoveryNextLeaf === recExp));
    }
  });
}

// ------------------------------------------------------------------ report

const EXPLORER = "https://explorer.testnet.chain.robinhood.com";
const SCENARIOS: [string, string, string][] = [
  ["0-fonlama", "0. Fonlama", "Deployer'dan test cüzdanlarına ETH gönderimi."],
  ["1", "1. Hesap açma", "A–F cüzdanları rastgele 32 baytlık master'lardan türetilen LMS anahtarlarıyla, leaf 0 proof-of-possession imzalarıyla PQ hesap açar. Kayıtlı anahtarın tekrar kullanımı ve başka cosigner'a bağlı PoP reddedilmeli."],
  ["2", "2. Mint ve limitler", "Genesis mint'i (0.0014 ETH), cüzdan başı 3 limiti, yanlış ödeme, vault holdings/ownerOf, hazine geliri ve on-chain tokenURI."],
  ["3", "3. Listeleme ve satın alma", "A token X'i 0.001 ETH'ye listeler, E satın alır. Satıcı payı, hazine (pazar ücreti + royalty) ve NFT hareketi wei düzeyinde kontrol edilir."],
  ["4", "4. Saldırılar", "Her biri başarısız olmalı. Önce eth_call (simulateContract) ile custom error doğrulanır; bir kısmı zincire de gönderilip revert ettiği gösterilir."],
  ["5", "5. İptal ve fiyat düzenleme", "Listing iptali ve iptal + yeniden listeleme ile fiyat düzenleme."],
  ["6", "6. Transfer, unvault, yeniden yatırma", "B → C hesap içi transfer; C token'ı cüzdanına çıkarır (everLeft), approve + depositNFT ile geri koyar."],
  ["7", "7. ETH çekme", "A vault bakiyesinin yarısını cüzdanına çeker; tutarlar gas dahil birebir kontrol edilir."],
  ["8", "8. Anahtar rotasyonu", "D yeni anahtara (epoch 1, PoP) geçer; eski anahtar reddedilir, yeni anahtar çalışır."],
  ["9", "9. Cosigner değişimi", "E cosigner'ını F'nin cüzdanına taşır; eski cüzdan reddedilir, F cüzdanı + E anahtarı çalışır."],
  ["10", "10. Kurtarma (recovery)", "F kurtarma anahtarıyla recovery başlatır, ana anahtarla iptal eder; zamanlayıcı ve iptal durumları kontrol edilir."],
  ["11", "11. Hazine", "Hazine (hesap 1) ana LMS anahtarı + deployer cosigner ile gelirin bir kısmını deployer'a çeker."],
  ["12", "12. Leaf muhasebesi", "Her hesap için nextLeaf'in başarılı her imzalı op'ta tam bir kez ilerlediği kontrol edilir."],
  ["13", "13. v2 değişikliği: anahtar/cosigner değişimi açık listing'leri öldürür", "Listeleme sonrası RotateKey: eski listing geçersiz olmalı, satın alma ListingInactive ile reddedilmeli, aynı token yeni anahtarla tekrar listelenebilmeli. Listeleme sonrası SetCosigner: listing geçersiz olmalı."],
  ["muhasebe", "Muhasebe değişmezi", "Her ana adımdan sonra: hesap bakiyeleri toplamı == totalBalances == vault'un ETH bakiyesi."],
  ["temizlik", "Temizlik", "Test cüzdanlarındaki artan ETH deployer'a geri gönderildi."],
];

function txLink(label: string) {
  const t = st.txs[label];
  return t ? `[${label}](${EXPLORER}/tx/${t.hash})` : label;
}
const eth = (wei: bigint) => {
  const s = wei.toString().padStart(19, "0");
  return `${s.slice(0, -18)}.${s.slice(-18).replace(/0+$/, "") || "0"}`;
};
const esc = (s: string) => s.replace(/\|/g, "\\|");

function report(extra: string) {
  const lines: string[] = [];
  const res = Object.values(st.results);
  lines.push("# Qwaddle — Robinhood Chain Testnet Uçtan Uca Test Raporu", "");
  lines.push(`Tarih: ${new Date().toISOString().slice(0, 10)} · Ağ: Robinhood Chain testnet (chain id 46630) · Explorer: ${EXPLORER}`, "");
  lines.push("| Sözleşme | Adres |", "|---|---|");
  lines.push(`| QwaddleVault | [${VAULT}](${EXPLORER}/address/${VAULT}) |`);
  lines.push(`| QwaddleFactory | [${FACTORY}](${EXPLORER}/address/${FACTORY}) |`);
  lines.push(`| Qwaddle Genesis | [${GENESIS}](${EXPLORER}/address/${GENESIS}) |`, "");
  const accts = [...NAMES, "T"].map((n) => {
    const s = st.acct[n];
    const w = n === "T" ? deployer.address : W[n as Name]!.address;
    return `| ${n === "T" ? "Hazine" : n} | ${s?.id ?? "-"} | [${w}](${EXPLORER}/address/${w}) |`;
  });
  lines.push("Test hesapları (her biri ayrı cüzdan ve ayrı rastgele LMS master'ları):", "", "| Hesap | Vault hesap id | Cosigner cüzdanı |", "|---|---|---|", ...accts, "");
  lines.push(`**Özet:** ${res.filter((r) => r.pass).length}/${res.length} kontrol geçti.`, "");
  lines.push(extra, "");
  for (const [key, title, desc] of SCENARIOS) {
    const rs = res.filter((r) => r.scenario === key);
    const txs = Object.values(st.txs).filter((t) => t.scenario === key);
    if (!rs.length && !txs.length) continue;
    const pass = rs.every((r) => r.pass);
    lines.push(`## ${title} — ${rs.length ? (pass ? "GEÇTİ" : "KALDI") : "—"}`, "", desc, "");
    if (rs.length) {
      lines.push("| Test | Beklenen | Gerçekleşen | Sonuç | Tx |", "|---|---|---|---|---|");
      for (const r of rs) {
        lines.push(`| ${esc(r.test)} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.pass ? "GEÇTİ" : "KALDI"} | ${r.txs.map(txLink).join("<br>") || "eth_call"} |`);
      }
      lines.push("");
    }
    if (txs.length) {
      lines.push("İşlemler:", "");
      for (const t of txs) {
        lines.push(`- ${t.kind} \`${t.label}\` — ${t.status === "success" ? "başarılı" : t.status === "reverted" ? "revert (beklenen)" : t.status} — gas ${t.gasUsed} — [${t.hash}](${EXPLORER}/tx/${t.hash})`);
      }
      lines.push("");
    }
  }
  // gas table
  const byKind = new Map<string, TxRec[]>();
  for (const t of Object.values(st.txs)) {
    if (!t.gasUsed) continue;
    const k = `${t.kind}${t.status === "reverted" ? "" : ""}`;
    byKind.set(k, [...(byKind.get(k) ?? []), t]);
  }
  lines.push("## Gas ve maliyet", "");
  lines.push("Gas fiyatı testte sabit 0.01 gwei idi. Arbitrum Nitro makbuzlarındaki `gasUsedForL1` alanı tüm işlemlerde 0 geldi (bu testnet L1 veri ücreti yansıtmıyor); bu yüzden L1 ücreti 0 olarak raporlanmıştır. Mainnet'te calldata'sı büyük olan işlemler (LMS imzası 2508 bayt, hesap açma ~5 KB) için L1 bileşeni baskın olacaktır.", "");
  lines.push("| İşlem tipi | Adet | Gas (min–maks) | Ortalama gas | gasUsedForL1 | Ortalama ücret (ETH) |", "|---|---|---|---|---|---|");
  for (const [k, ts] of [...byKind.entries()].sort()) {
    const g = ts.map((t) => BigInt(t.gasUsed!));
    const min = g.reduce((a, b) => (a < b ? a : b));
    const max = g.reduce((a, b) => (a > b ? a : b));
    const avg = g.reduce((a, b) => a + b, 0n) / BigInt(g.length);
    const l1 = ts.map((t) => BigInt(t.gasUsedForL1 ?? "0")).reduce((a, b) => a + b, 0n);
    const fee = ts.map((t) => BigInt(t.feeWei!)).reduce((a, b) => a + b, 0n) / BigInt(ts.length);
    lines.push(`| ${k} | ${ts.length} | ${min}–${max} | ${avg} | ${l1} | ${eth(fee)} |`);
  }
  lines.push("");
  const total = Object.values(st.txs).reduce((a, t) => a + BigInt(t.feeWei ?? "0"), 0n);
  lines.push(`Testteki tüm işlemlerin toplam gas ücreti: ${eth(total)} ETH (${Object.keys(st.txs).length} işlem).`, "");
  return lines.join("\n");
}

async function sweep() {
  for (const n of NAMES) {
    const a = acc(n);
    const bal = await ethBal(a.address);
    const gasPrice = await pub.getGasPrice();
    const est = await pub.estimateGas({ account: a, to: deployer.address, value: 1n });
    const reserve = est * gasPrice * 3n + parseEther("0.00001");
    if (bal <= reserve) {
      console.log(`${n}: ${bal} too small to sweep`);
      continue;
    }
    const value = bal - reserve;
    const label = `sweep-${n}-${Date.now()}`;
    await sendEth(label, "temizlik", a, deployer.address, value);
    console.log(`${n}: swept ${value}`);
  }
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
  const deployerBal = await ethBal(deployer.address);
  console.log(`deployer balance ${deployerBal}`);
  const only = process.argv[3]?.split(",") as Name[] | undefined;
  if (mode === "mint") return s2Mint();
  await fund(only ?? NAMES);
  if (mode === "fund") return;
  if (mode === "open") return s1Open(only ?? NAMES);
  if (mode === "mint") return s2Mint();
  await s1Open();
  await s2Mint();
  await s2Retry();
  await s3ListBuy();
  await s4Attacks();
  await s5CancelEdit();
  await s6TransferUnvault();
  await s7Withdraw();
  await s8Rotate();
  await s9Cosigner();
  await s10Recovery();
  await s11Treasury();
  await s12Leaves();
  const res = Object.values(st.results);
  console.log(`\n${res.filter((r) => r.pass).length}/${res.length} checks passed`);
  for (const r of res.filter((x) => !x.pass)) console.log(`FAIL ${r.id}: ${r.actual}`);
}

main().catch((e) => {
  save();
  console.error(e instanceof BaseError ? e.shortMessage + "\n" + e.message.slice(0, 2000) : e);
  process.exit(1);
});
