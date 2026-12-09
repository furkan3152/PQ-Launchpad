/**
 * Organic-looking test activity on the Robinhood Chain TESTNET (46630) only: 18 fresh wallets
 * open PQ vault accounts, mint Genesis and the partner drops, list, buy, cancel and relist,
 * spread over about three hours with random gaps, so the site shows real usage and the user
 * flows get exercised the way real users would.
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/testnet-activity.ts addresses  make the wallets (if
 *                                                                        missing), print addresses
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/testnet-activity.ts probe      print progress, send nothing
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/testnet-activity.ts            run (or resume)
 *
 * These wallets must never show on the Pebbles leaderboard: they are inserted into the
 * pebbles_bans table right after `addresses` (checked with SELECT), and their lowercase
 * addresses are then written to ACTIVITY_DIR/bans-verified.json. The run refuses to start
 * unless every wallet is in that file. The public wallet endpoint only reports banned=true
 * once a wallet has ledger rows, so it is checked after a wallet's first actions instead:
 * if it ever reports a test wallet with Pebbles and banned=false, the run stops at once.
 *
 * Keys and state live only in ACTIVITY_DIR (mode 700, files 600). Secrets are never printed.
 * Every step is idempotent: a sent transaction is recorded before its receipt is awaited, and
 * a rerun picks up where the last run stopped (LMS leaves are never signed twice).
 *
 * Env: RPC_URL (default: Alchemy testnet endpoint; the proxy adds the key), ACTIVITY_DIR
 * (default /root/.qwaddle-testnet/activity), PEBBLES_API (default https://rpc.qwaddle.app),
 * GAP_MIN_S / GAP_MAX_S (default 30 / 480).
 */
import { randomBytes, randomInt } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  defineChain,
  encodeAbiParameters,
  formatEther,
  getAddress,
  http,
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
import { KeyPurpose, OpType, buildTree, opDigest, openPopDigest, type LmsPrivateKey } from "@qwaddle/pq-signer";
import { collectionAbi, vaultAbi } from "../../app/src/abi.generated.js";

// ------------------------------------------------------------------ config

const CHAIN_ID = 46630n;
const RPC = process.env.RPC_URL ?? "https://robinhood-testnet.g.alchemy.com/v2/";
const API = (process.env.PEBBLES_API ?? "https://rpc.qwaddle.app").replace(/\/$/, "");
const SEASON = "testnet1";
const KEYS_DIR = "/root/.qwaddle-testnet";
const DIR = process.env.ACTIVITY_DIR ?? `${KEYS_DIR}/activity`;
const STATE_FILE = join(DIR, "state.json");
const WALLETS_FILE = join(DIR, "wallets.json");
const BANS_FILE = join(DIR, "bans-verified.json");
const here = dirname(fileURLToPath(import.meta.url));

const N_WALLETS = 18;
const N_GENESIS = 14;
const N_PARTNER = 12;
const N_LIST = 8;
const N_BUY = 6;
const N_RELIST = 2;
const FUND_MIN = parseEther("0.0022");
const FUND_MAX = parseEther("0.0032");
const DEPLOYER_KEEP = parseEther("0.004");
const DEPLOYER_READY = parseEther("0.05");
const READY_POLL_MS = 30_000;
const READY_MAX_MS = 30 * 60_000;
const GAP_MIN_S = Number(process.env.GAP_MIN_S ?? 30);
const GAP_MAX_S = Number(process.env.GAP_MAX_S ?? 480);
const GENESIS_LIST = [parseEther("0.0018"), parseEther("0.004")] as const;
const PARTNER_LIST = [parseEther("0.0005"), parseEther("0.0015")] as const;

const DEPLOYMENT = JSON.parse(readFileSync(join(here, "..", "..", "app", "public", "deployments", "46630.json"), "utf8")) as {
  chainId: number;
  vault: Address;
  genesis: Address;
};
const VAULT = getAddress(DEPLOYMENT.vault);
const GENESIS = getAddress(DEPLOYMENT.genesis);
const CRABS = getAddress("0x3AA700c6196235880Cb1C24D6113dE7D52618f5a");
const SEALS = getAddress("0x35d1DE748802f5a45b77Df35390b8DB8D755f73d");
// Pinned: this script must only ever run against the v6 testnet deployment.
if (DEPLOYMENT.chainId !== 46630 || VAULT !== getAddress("0xe5b97f1965675396013f85b3981834671ea613e0") || GENESIS !== getAddress("0x2A72481Eb6ede67186C68eceeB96685352bF30AC")) {
  throw new Error("app/public/deployments/46630.json is not the v6 testnet deployment this script was written for");
}
const COLL_NAME: Record<string, string> = { [GENESIS]: "Genesis", [CRABS]: "Crabs", [SEALS]: "Seals" };

const chain = defineChain({
  id: Number(CHAIN_ID),
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const transport = http(RPC, { retryCount: 6, retryDelay: 1500, timeout: 60_000 });
const pub = createPublicClient({ chain, transport }) as PublicClient;
const VABI = vaultAbi as unknown as Abi;
const CABI = collectionAbi as unknown as Abi;
const ALL_ABI = [...VABI, ...CABI] as Abi;

// ------------------------------------------------------------------ state and wallets

type WalletSecret = { privateKey: Hex; mainMaster: Hex; recMaster: Hex };
type Role = {
  fund: string; // wei
  genesisQty: number;
  crabsQty: number;
  sealsQty: number;
  lists: boolean;
  buys: boolean;
  relists: boolean;
};
type Task = {
  id: string;
  w: number;
  kind: "onboard" | "mint" | "list" | "buy" | "cancel" | "relist";
  coll?: Address;
  qty?: number;
  deps: string[];
  status: "pending" | "done" | "skipped";
  tries: number;
  note?: string;
};
type Prepared = { leaf: number; deadline: string; epoch: number; sig: Hex; data: Hex; op: number };
type Held = { coll: Address; id: string };
type State = {
  txs: Record<string, Hex>;
  sigs: Record<string, Record<string, Hex>>;
  prep: Record<string, Prepared>;
  roles?: Role[];
  tasks?: Task[];
  accounts: Record<string, string>;
  held: Record<string, Held[]>;
  listings: Record<string, { listingId: string; coll: Address; id: string; price: string }>;
  log: { at: string; w: number; what: string; tx?: Hex }[];
  bugs: string[];
};

mkdirSync(DIR, { recursive: true, mode: 0o700 });
chmodSync(DIR, 0o700);
const readJson = <T>(f: string, d: T): T => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : d);
function writeSecretJson(f: string, v: unknown) {
  const tmp = `${f}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, f);
}
const st: State = { txs: {}, sigs: {}, prep: {}, accounts: {}, held: {}, listings: {}, log: [], bugs: [], ...readJson<Partial<State>>(STATE_FILE, {}) };
const save = () => writeSecretJson(STATE_FILE, st);

let SECRETS = readJson<WalletSecret[] | null>(WALLETS_FILE, null);
if (!SECRETS) {
  const fresh = () => toHex(randomBytes(32));
  SECRETS = Array.from({ length: N_WALLETS }, () => ({ privateKey: fresh(), mainMaster: fresh(), recMaster: fresh() }));
  writeSecretJson(WALLETS_FILE, SECRETS);
} else chmodSync(WALLETS_FILE, 0o600);
if (SECRETS.length !== N_WALLETS) throw new Error("wallets.json has the wrong wallet count");
const deployer = privateKeyToAccount((JSON.parse(readFileSync(`${KEYS_DIR}/deployer.json`, "utf8")) as { privateKey: Hex }).privateKey);
const accts = SECRETS.map((s) => privateKeyToAccount(s.privateKey));
if (accts.some((a) => a.address === deployer.address)) throw new Error("a test wallet equals the deployer");
const unhex = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
const keyCache = new Map<string, LmsPrivateKey>();
function mainKey(w: number, epoch: bigint): LmsPrivateKey {
  const k = `m${w}:${epoch}`;
  if (!keyCache.has(k)) keyCache.set(k, buildTree(unhex(SECRETS![w]!.mainMaster), KeyPurpose.Main, CHAIN_ID, VAULT, epoch));
  return keyCache.get(k)!;
}
function recKey(w: number): LmsPrivateKey {
  const k = `r${w}`;
  if (!keyCache.has(k)) keyCache.set(k, buildTree(unhex(SECRETS![w]!.recMaster), KeyPurpose.Recovery, CHAIN_ID, VAULT, 0n));
  return keyCache.get(k)!;
}
const tag = (w: number) => `W${String(w + 1).padStart(2, "0")}`;

/** Signs `digest` with `leaf`, refusing to ever sign two different digests with one leaf. */
function lmsSign(k: LmsPrivateKey, leaf: number, digest: Uint8Array): Hex {
  const id = toHex(k.I);
  const d = toHex(digest);
  st.sigs[id] ??= {};
  const prev = st.sigs[id]![String(leaf)];
  if (prev && prev !== d) throw new Error(`LEAF REUSE BLOCKED key ${id} leaf ${leaf}`);
  st.sigs[id]![String(leaf)] = d;
  save();
  return toHex(k.sign(leaf, digest));
}
function nextLeafFor(k: LmsPrivateKey, onchainNext: number): number {
  const used = Object.keys(st.sigs[toHex(k.I)] ?? {}).map(Number);
  return Math.max(onchainNext, used.length ? Math.max(...used) + 1 : 0);
}

// ------------------------------------------------------------------ chain helpers

const rv = <T>(fn: string, args: unknown[] = []) => pub.readContract({ address: VAULT, abi: VABI, functionName: fn, args } as never) as Promise<T>;
const rc = <T>(coll: Address, fn: string, args: unknown[] = []) => pub.readContract({ address: coll, abi: CABI, functionName: fn, args } as never) as Promise<T>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const latestTs = async () => (await pub.getBlock({ blockTag: "latest" })).timestamp;
const ts = () => new Date().toISOString().slice(11, 19);
const say = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);
const randBig = (lo: bigint, hi: bigint, step = parseEther("0.0001")) => lo + BigInt(randomInt(0, Number((hi - lo) / step) + 1)) * step;

function errName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.shortMessage;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
function opErr(reason: Hex): string {
  if (reason === "0x") return "(empty)";
  try {
    return decodeErrorResult({ abi: ALL_ABI, data: reason }).errorName;
  } catch {
    return reason;
  }
}
function note(w: number, what: string, tx?: Hex) {
  st.log.push({ at: new Date().toISOString(), w: w + 1, what, tx });
  save();
  say(`${tag(w)} ${what}${tx ? ` tx ${tx}` : ""}`);
}
function bug(msg: string) {
  if (!st.bugs.includes(msg)) st.bugs.push(msg);
  save();
  say(`BUG? ${msg}`);
}

async function waitTx(label: string, hash: Hex): Promise<TransactionReceipt> {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 300_000, pollingInterval: 1500 });
  if (r.status !== "success") throw new Error(`${label}: transaction ${hash} reverted`);
  return r;
}
const nextNonce = new Map<Address, number>();
type Call = { to: Address; fn?: string; args?: unknown[]; value?: bigint };
async function estimateCost(from: Address, call: Call): Promise<{ gas: bigint; cost: bigint }> {
  const gasPrice = await pub.getGasPrice();
  const est = call.fn
    ? await pub.estimateContractGas({ account: from, address: call.to, abi: ALL_ABI, functionName: call.fn, args: call.args ?? [], value: call.value } as never)
    : 21_000n;
  const gas = call.fn ? (est * 13n) / 10n + 150_000n : 21_000n;
  return { gas, cost: gas * ((gasPrice * 3n) / 2n) + (call.value ?? 0n) };
}
/** Sends once per label; a rerun waits for the recorded hash instead of sending again. */
async function send(label: string, from: PrivateKeyAccount, call: Call): Promise<TransactionReceipt> {
  if (st.txs[label]) return waitTx(label, st.txs[label]!);
  const wallet = createWalletClient({ account: from, chain, transport });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const pending = await pub.getTransactionCount({ address: from.address, blockTag: "pending" });
      const nonce = Math.max(pending, nextNonce.get(from.address) ?? 0);
      let hash: Hex;
      if (call.fn) {
        const { request } = await pub.simulateContract({
          account: from, address: call.to, abi: ALL_ABI, functionName: call.fn, args: call.args ?? [], value: call.value, nonce,
        } as never);
        const { gas } = await estimateCost(from.address, call);
        hash = await wallet.writeContract({ ...(request as object), gas } as never);
      } else {
        hash = await wallet.sendTransaction({ to: call.to, value: call.value ?? 0n, nonce } as never);
      }
      nextNonce.set(from.address, nonce + 1);
      st.txs[label] = hash;
      save();
      return waitTx(label, hash);
    } catch (e) {
      lastErr = e;
      if (st.txs[label]) throw e;
      const n = errName(e);
      // A contract revert will not fix itself by retrying.
      if (e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError)) break;
      say(`${label}: attempt ${attempt + 1} failed (${n}), retrying`);
      await sleep(4000 * (attempt + 1));
    }
  }
  throw new Error(`${label}: ${errName(lastErr)}`);
}
const logs = (r: TransactionReceipt, eventName: string) =>
  parseEventLogs({ abi: ALL_ABI, logs: r.logs, eventName } as never) as unknown as { args: Record<string, unknown>; address: Address }[];

type AccountView = { cosigner: Address; nextLeaf: number; keyEpoch: number; balance: bigint; main: { I: Hex } };
const acctId = (w: number) => BigInt(st.accounts[String(w)]!);
const balanceOf = (w: number) => pub.getBalance({ address: accts[w]!.address });

/** Signs (op, data) for wallet `w` with a fresh leaf and a 30 minute deadline. Stable on resume. */
async function prepare(label: string, w: number, op: OpType, data: Hex): Promise<Prepared> {
  const prev = st.prep[label];
  if (prev && (st.txs[label] || BigInt(prev.deadline) > (await latestTs()) + 180n)) return prev;
  const a = await rv<AccountView>("getAccount", [acctId(w)]);
  const k = mainKey(w, BigInt(a.keyEpoch));
  if (toHex(k.I).toLowerCase() !== a.main.I.toLowerCase()) throw new Error(`${tag(w)}: local main key does not match the chain`);
  const leaf = nextLeafFor(k, Number(a.nextLeaf));
  const deadline = (await latestTs()) + 1800n;
  const digest = opDigest({ chainId: CHAIN_ID, vault: VAULT, accountId: acctId(w), keyEpoch: BigInt(a.keyEpoch), leaf, opType: op, deadline, opData: unhex(data) });
  const p: Prepared = { leaf, deadline: deadline.toString(), epoch: Number(a.keyEpoch), sig: lmsSign(k, leaf, digest), data, op };
  st.prep[label] = p;
  save();
  return p;
}
/** execute() from the wallet's cosigner. Returns the receipt; throws on OpFailed. */
async function exec(label: string, w: number, op: OpType, data: Hex): Promise<TransactionReceipt> {
  const p = await prepare(label, w, op, data);
  const args = [acctId(w), p.op, p.data, BigInt(p.deadline), p.sig];
  if (!st.txs[label]) {
    // Simulate first: an op body that would revert still burns the leaf on chain.
    const sim = await pub.simulateContract({ account: accts[w]!, address: VAULT, abi: VABI, functionName: "execute", args } as never);
    if ((sim as { result: unknown }).result === false) throw new Error(`${label}: op would fail (simulated execute returned false)`);
    await gasGuard(w, { to: VAULT, fn: "execute", args });
  }
  const r = await send(label, accts[w]!, { to: VAULT, fn: "execute", args });
  const failed = logs(r, "OpFailed");
  if (failed.length) throw new Error(`${label}: OpFailed ${opErr(failed[0]!.args.reason as Hex)}`);
  const used = logs(r, "LeafUsed");
  if (used.length !== 1 || Number(used[0]!.args.leaf) !== p.leaf) bug(`${label}: LeafUsed event missing or wrong leaf (expected ${p.leaf})`);
  return r;
}

class Skip extends Error {}
async function gasGuard(w: number, call: Call) {
  const [bal, { cost }] = await Promise.all([balanceOf(w), estimateCost(accts[w]!.address, call)]);
  if (bal < cost) throw new Skip(`balance ${formatEther(bal)} < needed ${formatEther(cost)}`);
}

// ------------------------------------------------------------------ Pebbles ban check

class Fatal extends Error {}
/** Stops the run if the public API shows a test wallet with Pebbles that is not banned. */
async function assertNotRanked(w: number) {
  try {
    const res = await fetch(`${API}/pebbles/wallet/${accts[w]!.address.toLowerCase()}?chain=46630&season=${SEASON}`, { headers: { accept: "application/json" } });
    if (!res.ok) return;
    const b = (await res.json()) as { banned?: boolean; pebbles?: number; rank?: number | null };
    if ((b.pebbles ?? 0) > 0 && (b.banned !== true || b.rank != null)) throw new Fatal(`${tag(w)} has ${b.pebbles} Pebbles on the public API but banned=${b.banned} rank=${b.rank}`);
  } catch (e) {
    if (e instanceof Fatal) throw e;
  }
}

// ------------------------------------------------------------------ plan

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

async function makePlan() {
  if (st.roles && st.tasks) return;
  // Wait for the bridge deposit to land before planning the budget.
  const t0 = Date.now();
  let bal = await pub.getBalance({ address: deployer.address });
  while (bal < DEPLOYER_READY) {
    if (Date.now() - t0 > READY_MAX_MS) throw new Error(`deployer balance ${formatEther(bal)} still below ${formatEther(DEPLOYER_READY)} after 30 min`);
    say(`deployer ${deployer.address} has ${formatEther(bal)} ETH, waiting for >= ${formatEther(DEPLOYER_READY)}`);
    await sleep(READY_POLL_MS);
    bal = await pub.getBalance({ address: deployer.address });
  }
  say(`deployer balance ${formatEther(bal)} ETH, planning`);
  const budget = bal - DEPLOYER_KEEP - parseEther("0.0003"); // deployer's own gas for 18 transfers
  let funds = Array.from({ length: N_WALLETS }, () => randBig(FUND_MIN, FUND_MAX));
  const sum = funds.reduce((a, b) => a + b, 0n);
  if (sum > budget) {
    funds = funds.map((f) => ((f * budget) / sum / 10n ** 12n) * 10n ** 12n);
    say(`funding scaled down by ${Number((budget * 1000n) / sum) / 10}% to fit the deployer budget`);
  }
  const idx = shuffle([...Array(N_WALLETS).keys()]);
  const genesisSet = new Set(idx.slice(0, N_GENESIS));
  const partnerSet = new Set(shuffle([...Array(N_WALLETS).keys()]).slice(0, N_PARTNER));
  // Buyers: prefer wallets that mint little Genesis, so they can afford a listing.
  const nonGenesis = idx.slice(N_GENESIS);
  const buyers = new Set([...nonGenesis, ...shuffle(idx.slice(0, N_GENESIS))].slice(0, N_BUY));
  const listerPool = shuffle([...Array(N_WALLETS).keys()].filter((w) => genesisSet.has(w) || partnerSet.has(w)));
  // Sellers that are not buyers first, so a buy has someone else's listing to pick.
  listerPool.sort((a, b) => Number(buyers.has(a)) - Number(buyers.has(b)));
  const listers = new Set(listerPool.slice(0, N_LIST));
  const relisters = new Set(shuffle([...listers]).slice(0, N_RELIST));
  const roles: Role[] = [];
  for (let w = 0; w < N_WALLETS; w++) {
    const fund = funds[w]!;
    let genesisQty = 0;
    if (genesisSet.has(w)) {
      // 1-3, but keep ~0.0006 for gas and, for buyers, room to buy a cheap listing.
      const keep = parseEther(buyers.has(w) ? "0.0012" : "0.0006");
      const afford = Number((fund - keep) / parseEther("0.0014"));
      genesisQty = Math.max(1, Math.min(randomInt(1, 4), afford));
    }
    let crabsQty = 0;
    let sealsQty = 0;
    if (partnerSet.has(w)) {
      const pick = randomInt(0, 3); // 0 crabs, 1 seals, 2 both
      if (pick !== 1) crabsQty = randomInt(1, 4);
      if (pick !== 0) sealsQty = randomInt(1, 4);
    }
    roles.push({ fund: fund.toString(), genesisQty, crabsQty, sealsQty, lists: listers.has(w), buys: buyers.has(w), relists: relisters.has(w) });
  }
  const tasks: Task[] = [];
  const add = (t: Omit<Task, "status" | "tries">) => tasks.push({ ...t, status: "pending", tries: 0 });
  for (let w = 0; w < N_WALLETS; w++) {
    const r = roles[w]!;
    add({ id: `onboard-${w}`, w, kind: "onboard", deps: [] });
    const mints: string[] = [];
    if (r.genesisQty) add({ id: `mint-g-${w}`, w, kind: "mint", coll: GENESIS, qty: r.genesisQty, deps: [`onboard-${w}`] }), mints.push(`mint-g-${w}`);
    if (r.crabsQty) add({ id: `mint-c-${w}`, w, kind: "mint", coll: CRABS, qty: r.crabsQty, deps: [`onboard-${w}`] }), mints.push(`mint-c-${w}`);
    if (r.sealsQty) add({ id: `mint-s-${w}`, w, kind: "mint", coll: SEALS, qty: r.sealsQty, deps: [`onboard-${w}`] }), mints.push(`mint-s-${w}`);
    if (r.lists) add({ id: `list-${w}`, w, kind: "list", deps: mints.length ? [mints[randomInt(0, mints.length)]!] : [`onboard-${w}`] });
    if (r.relists) {
      add({ id: `cancel-${w}`, w, kind: "cancel", deps: [`list-${w}`] });
      add({ id: `relist-${w}`, w, kind: "relist", deps: [`cancel-${w}`] });
    }
    if (r.buys) add({ id: `buy-${w}`, w, kind: "buy", deps: [`onboard-${w}`] });
  }
  st.roles = roles;
  st.tasks = tasks;
  save();
  say(`plan: ${tasks.length} actions; genesis ${N_GENESIS}, partner ${N_PARTNER}, listers ${N_LIST}, buyers ${N_BUY}, relisters ${N_RELIST}`);
}

// ------------------------------------------------------------------ actions

async function onboard(w: number) {
  const r = st.roles![w]!;
  const a = accts[w]!;
  if (!st.accounts[String(w)]) {
    const bal = await balanceOf(w);
    const want = BigInt(r.fund);
    if (!st.txs[`fund-${w}`] && bal < want) {
      const dbal = await pub.getBalance({ address: deployer.address });
      if (dbal - (want - bal) < DEPLOYER_KEEP) throw new Skip(`deployer would drop below ${formatEther(DEPLOYER_KEEP)}`);
    }
    if (st.txs[`fund-${w}`] || bal < want) {
      const rec = await send(`fund-${w}`, deployer, { to: a.address, value: want - bal });
      note(w, `funded ${formatEther(want - bal)} ETH`, rec.transactionHash);
      await sleep(randomInt(20, 90) * 1000); // a user takes a moment before opening the vault
    }
    const main = mainKey(w, 0n);
    const rec = recKey(w);
    if (!st.txs[`open-${w}`] && (await rv<boolean>("isKeyUsed", [toHex(main.publicKey())]))) throw new Error(`${tag(w)}: main key already registered but no account in state`);
    const d = openPopDigest({ chainId: CHAIN_ID, vault: VAULT, mainPub: main.publicKey(), recoveryPub: rec.publicKey(), cosigner: a.address });
    const args = [toHex(main.publicKey()), toHex(rec.publicKey()), lmsSign(main, 0, d), lmsSign(rec, 0, d)];
    if (!st.txs[`open-${w}`]) await gasGuard(w, { to: VAULT, fn: "openAccount", args });
    const rr = await send(`open-${w}`, a, { to: VAULT, fn: "openAccount", args });
    const id = logs(rr, "AccountOpened")[0]!.args.accountId as bigint;
    st.accounts[String(w)] = id.toString();
    st.held[String(w)] ??= [];
    save();
    const acc = await rv<AccountView>("getAccount", [id]);
    if (getAddress(acc.cosigner) !== a.address) bug(`${tag(w)}: account ${id} cosigner does not match the opener`);
    note(w, `opened PQ account #${id} (gas ${rr.gasUsed})`, rr.transactionHash);
  }
}

async function settleReveal(coll: Address, w: number, label: string) {
  for (let i = 0; i < 8; i++) {
    const [done, count] = await Promise.all([rc<bigint>(coll, "revealedBatches"), rc<bigint>(coll, "commitCount")]);
    if (done >= count) return true;
    await sleep(3000);
    const n = Object.keys(st.txs).filter((l) => l.startsWith(`${label}-reveal-`)).length;
    try {
      await gasGuard(w, { to: coll, fn: "reveal", args: [count - done] });
      const r = await send(`${label}-reveal-${n}`, accts[w]!, { to: coll, fn: "reveal", args: [count - done] });
      note(w, `revealed ${COLL_NAME[coll]} batches`, r.transactionHash);
    } catch (e) {
      if (e instanceof Skip) return false;
      say(`${tag(w)} reveal ${COLL_NAME[coll]}: ${errName(e)}`);
    }
  }
  return false;
}

async function mint(t: Task) {
  const w = t.w;
  const coll = t.coll!;
  const a = accts[w]!;
  const label = `mint-${COLL_NAME[coll]}-${w}`;
  if (!st.txs[label]) {
    const [price, maxPer, minted] = await Promise.all([
      rc<bigint>(coll, "price"),
      rc<bigint>(coll, "maxPerWallet"),
      rc<bigint>(coll, "mintedBy", [a.address]),
    ]);
    let qty = Math.min(t.qty!, Number(maxPer - minted));
    if (qty <= 0) throw new Skip("wallet limit reached");
    // Fit to balance (keep gas for later steps).
    const bal = await balanceOf(w);
    const reserve = parseEther("0.0004");
    while (qty > 0 && price * BigInt(qty) + reserve > bal) qty--;
    if (qty === 0) throw new Skip(`balance ${formatEther(bal)} too low for one ${COLL_NAME[coll]}`);
    t.qty = qty;
    save();
    await gasGuard(w, { to: coll, fn: "mint", args: [BigInt(qty), acctId(w)], value: price * BigInt(qty) });
    st.prep[`${label}:value`] = { leaf: qty, deadline: price.toString(), epoch: 0, sig: "0x", data: "0x", op: 0 };
    save();
  }
  const pv = st.prep[`${label}:value`]!;
  const qty = pv.leaf;
  const price = BigInt(pv.deadline);
  const r = await send(label, a, { to: coll, fn: "mint", args: [BigInt(qty), acctId(w)], value: price * BigInt(qty) });
  const ev = logs(r, "NftMinted").find((l) => getAddress(l.address) === VAULT && getAddress(l.args.collection as Address) === coll);
  if (!ev) {
    bug(`${label}: NftMinted event missing from the vault`);
    return;
  }
  const first = ev.args.firstTokenId as bigint;
  const held = (st.held[String(w)] ??= []);
  for (let i = 0n; i < BigInt(qty); i++) if (!held.some((h) => h.coll === coll && h.id === (first + i).toString())) held.push({ coll, id: (first + i).toString() });
  save();
  note(w, `minted ${qty}x ${COLL_NAME[coll]} #${first}${qty > 1 ? `-#${first + BigInt(qty) - 1n}` : ""} for ${formatEther(price * BigInt(qty))} ETH`, r.transactionHash);
  await sleep(randomInt(4, 15) * 1000);
  await settleReveal(coll, w, label);
}

/** Held tokens of `w` that the chain confirms: owned by its account, revealed, not listed. */
async function listable(w: number): Promise<Held[]> {
  const out: Held[] = [];
  for (const h of st.held[String(w)] ?? []) {
    const [owner, listed, revealed] = await Promise.all([
      rv<bigint>("ownerAccount", [h.coll, BigInt(h.id)]),
      rv<bigint>("activeListing", [h.coll, BigInt(h.id)]),
      rc<boolean>(h.coll, "isRevealed", [BigInt(h.id)]),
    ]);
    if (owner === acctId(w) && listed === 0n && revealed) out.push(h);
    else if (owner === acctId(w) && listed === 0n && !revealed) await settleReveal(h.coll, w, `rev-${h.coll.slice(2, 8)}-${w}`);
  }
  return out;
}
const listPrice = (coll: Address) => (coll === GENESIS ? randBig(GENESIS_LIST[0], GENESIS_LIST[1]) : randBig(PARTNER_LIST[0], PARTNER_LIST[1]));

async function list(t: Task, relist = false) {
  const w = t.w;
  const label = relist ? `relist-${w}` : `list-${w}`;
  let target = st.listings[label];
  if (!target && st.prep[label]) {
    // Resume: the signed opData says which token and price.
    const p = st.prep[label]!;
    const [c, id, price] = decodeList(p.data);
    target = { listingId: "", coll: c, id: id.toString(), price: price.toString() };
  }
  if (!target) {
    let coll: Address;
    let id: string;
    if (relist) {
      const prev = st.listings[`list-${w}`]!;
      coll = prev.coll;
      id = prev.id;
    } else {
      const cands = await listable(w);
      if (!cands.length) throw new Skip("nothing listable (not revealed yet or none held)");
      const g = cands.filter((h) => h.coll === GENESIS);
      const pick = g.length && randomInt(0, 10) < 6 ? g[randomInt(0, g.length)]! : cands[randomInt(0, cands.length)]!;
      coll = pick.coll;
      id = pick.id;
    }
    let price = listPrice(coll);
    if (relist) {
      const old = BigInt(st.listings[`list-${w}`]!.price);
      while (price === old) price = listPrice(coll);
    }
    target = { listingId: "", coll, id, price: price.toString() };
  }
  const data = encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [target.coll, BigInt(target.id), BigInt(target.price)]);
  const r = await exec(label, w, OpType.List, data);
  const ev = logs(r, "Listed")[0];
  if (!ev) return bug(`${label}: execute List succeeded without a Listed event`);
  target.listingId = (ev.args.listingId as bigint).toString();
  st.listings[label] = target;
  save();
  const L = await rv<{ price: bigint; active: boolean; seller: bigint }>("getListing", [BigInt(target.listingId)]);
  if (L.price !== BigInt(target.price) || !L.active || L.seller !== acctId(w)) bug(`${label}: listing #${target.listingId} on chain does not match (price ${L.price}, active ${L.active}, seller ${L.seller})`);
  note(w, `${relist ? "relisted" : "listed"} ${COLL_NAME[target.coll]} #${target.id} at ${formatEther(BigInt(target.price))} ETH (listing #${target.listingId})`, r.transactionHash);
}
function decodeList(data: Hex): [Address, bigint, bigint] {
  const hex = data.slice(2);
  return [getAddress(`0x${hex.slice(24, 64)}`), BigInt(`0x${hex.slice(64, 128)}`), BigInt(`0x${hex.slice(128, 192)}`)];
}

async function cancel(t: Task) {
  const w = t.w;
  const L0 = st.listings[`list-${w}`];
  if (!L0) throw new Skip("no listing");
  const lid = BigInt(L0.listingId);
  if (!st.txs[`cancel-${w}`] && !(await rv<boolean>("isListingValid", [lid]))) throw new Skip(`listing #${lid} is no longer active (sold?)`);
  const r = await exec(`cancel-${w}`, w, OpType.Cancel, encodeAbiParameters([{ type: "uint256" }], [lid]));
  const L = await rv<{ active: boolean }>("getListing", [lid]);
  if (L.active || (await rv<boolean>("isListingValid", [lid]))) bug(`cancel-${w}: listing #${lid} still active after Cancel`);
  note(w, `cancelled listing #${lid}`, r.transactionHash);
}

async function buy(t: Task) {
  const w = t.w;
  const label = `buy-${w}`;
  let pick = st.listings[label];
  if (!pick) {
    const bal = await balanceOf(w);
    const gasRoom = parseEther("0.0003");
    const options: { listingId: string; coll: Address; id: string; price: string }[] = [];
    for (const [k, l] of Object.entries(st.listings)) {
      if (k.startsWith("buy-") || !l.listingId) continue;
      const seller = Number(k.split("-")[1]);
      if (seller === w) continue; // never buy your own listing
      if (BigInt(l.price) + gasRoom > bal) continue;
      if (Object.entries(st.listings).some(([kk, ll]) => kk.startsWith("buy-") && ll.listingId === l.listingId)) continue;
      if (!(await rv<boolean>("isListingValid", [BigInt(l.listingId)]))) continue;
      const L = await rv<{ seller: bigint }>("getListing", [BigInt(l.listingId)]);
      if (L.seller === acctId(w)) continue;
      options.push(l);
    }
    if (!options.length) throw new Skip(`no affordable listing from another wallet yet (balance ${formatEther(bal)})`);
    pick = options[randomInt(0, options.length)]!;
    st.listings[label] = { ...pick };
    save();
  }
  const lid = BigInt(pick.listingId);
  const call = { to: VAULT, fn: "buy", args: [lid, acctId(w)], value: BigInt(pick.price) };
  if (!st.txs[label]) {
    if (!(await rv<boolean>("isListingValid", [lid]))) {
      delete st.listings[label];
      save();
      throw new Skip(`listing #${lid} closed before the buy`);
    }
    await gasGuard(w, call);
  }
  const r = await send(label, accts[w]!, call);
  if (!logs(r, "Sold").length) bug(`${label}: buy succeeded without a Sold event`);
  const owner = await rv<bigint>("ownerAccount", [pick.coll, BigInt(pick.id)]);
  if (owner !== acctId(w)) bug(`${label}: ${COLL_NAME[pick.coll]} #${pick.id} owner is ${owner}, expected ${acctId(w)}`);
  const held = (st.held[String(w)] ??= []);
  if (!held.some((h) => h.coll === pick!.coll && h.id === pick!.id)) held.push({ coll: pick.coll, id: pick.id });
  save();
  note(w, `bought ${COLL_NAME[pick.coll]} #${pick.id} (listing #${lid}) for ${formatEther(BigInt(pick.price))} ETH`, r.transactionHash);
}

// ------------------------------------------------------------------ scheduler

/** Gap in seconds, skewed toward short pauses: 30 s .. 8 min, mean ~2.4 min. */
const gap = () => Math.round(GAP_MIN_S + (GAP_MAX_S - GAP_MIN_S) * Math.random() ** 3);

async function runTask(t: Task) {
  switch (t.kind) {
    case "onboard":
      return onboard(t.w);
    case "mint":
      return mint(t);
    case "list":
      return list(t);
    case "relist":
      return list(t, true);
    case "cancel":
      return cancel(t);
    case "buy":
      return buy(t);
  }
}

function ready(t: Task): boolean {
  if (t.status !== "pending") return false;
  for (const d of t.deps) {
    const dt = st.tasks!.find((x) => x.id === d);
    if (!dt) return false;
    // A skipped mint still lets the wallet list something else; a skipped onboard/list/cancel blocks.
    if (dt.status === "pending") return false;
    if (dt.status === "skipped" && dt.kind !== "mint") {
      t.status = "skipped";
      t.note = `dependency ${d} skipped`;
      save();
      return false;
    }
  }
  if (t.kind === "buy") return Object.keys(st.listings).some((k) => !k.startsWith("buy-") && Number(k.split("-")[1]) !== t.w);
  return true;
}

async function loop() {
  const MAX_TRIES = 6;
  for (;;) {
    const pending = st.tasks!.filter((t) => t.status === "pending");
    if (!pending.length) break;
    const r = st.tasks!.filter(ready);
    if (!r.length) {
      if (!st.tasks!.some((t) => t.status === "pending")) break;
      // Only blocked tasks left (e.g. buys waiting for listings that will never come).
      const blockedBuys = pending.every((t) => t.kind === "buy");
      const anyListPending = st.tasks!.some((t) => (t.kind === "list" || t.kind === "relist") && t.status === "pending");
      if (blockedBuys && !anyListPending) {
        for (const t of pending) (t.status = "skipped"), (t.note = "no listing available");
        save();
        break;
      }
      await sleep(30_000);
      continue;
    }
    // Onboarding comes first more often, so later actions have accounts to work with.
    const onboards = r.filter((t) => t.kind === "onboard");
    const t = onboards.length && Math.random() < 0.55 ? onboards[randomInt(0, onboards.length)]! : r[randomInt(0, r.length)]!;
    t.tries++;
    save();
    try {
      if (st.accounts[String(t.w)]) await assertNotRanked(t.w);
      await runTask(t);
      t.status = "done";
      t.note = undefined;
    } catch (e) {
      const msg = errName(e);
      t.note = msg;
      if (e instanceof Skip && (t.kind !== "buy" && t.kind !== "list") ) t.status = "skipped";
      else if (t.tries >= MAX_TRIES) t.status = "skipped";
      say(`${tag(t.w)} ${t.id} ${t.status === "skipped" ? "SKIPPED" : "deferred"}: ${msg}`);
      if (!(e instanceof Skip) && !/balance|LEAF REUSE/.test(msg)) bug(`${t.id}: ${msg}`);
      if (e instanceof Fatal || /LEAF REUSE|does not match the chain/.test(msg)) {
        save();
        throw e;
      }
    }
    save();
    const left = st.tasks!.filter((x) => x.status === "pending").length;
    if (!left) break;
    const g = gap();
    say(`next action in ${g}s (${left} pending)`);
    await sleep(g * 1000);
  }
}

function summary() {
  const tasks = st.tasks ?? [];
  const by = (s: Task["status"]) => tasks.filter((t) => t.status === s).length;
  return {
    deployer: deployer.address,
    wallets: accts.map((a, w) => ({ w: tag(w), address: a.address, account: st.accounts[String(w)] ?? null, held: (st.held[String(w)] ?? []).length, role: st.roles?.[w] })),
    tasks: { total: tasks.length, done: by("done"), skipped: by("skipped"), pending: by("pending") },
    skipped: tasks.filter((t) => t.status === "skipped").map((t) => `${t.id}: ${t.note}`),
    listings: st.listings,
    bugs: st.bugs,
  };
}

async function main() {
  const mode = process.argv[2];
  if (mode === "addresses") {
    for (const a of accts) console.log(a.address.toLowerCase());
    return;
  }
  const id = BigInt(await pub.getChainId());
  if (id !== CHAIN_ID) throw new Error(`RPC is on chain ${id}, not the testnet ${CHAIN_ID}`);
  if (mode === "probe") {
    console.log(JSON.stringify(summary(), (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    return;
  }
  // Hard gate: every wallet must be in pebbles_bans (verified by SELECT) before any is funded.
  const verified = new Set(readJson<string[]>(BANS_FILE, []).map((x) => x.toLowerCase()));
  const missing = accts.filter((a) => !verified.has(a.address.toLowerCase()));
  if (missing.length) throw new Error(`${missing.length} wallets are not in ${BANS_FILE}; insert them into pebbles_bans and verify first`);
  say(`all ${N_WALLETS} wallets are in the verified Pebbles ban list`);
  await makePlan();
  await loop();
  for (let w = 0; w < N_WALLETS; w++) if (st.accounts[String(w)]) await assertNotRanked(w);
  say("finished");
  console.log(JSON.stringify(summary(), null, 2));
}

main().catch((e) => {
  say(`FATAL ${errName(e)}`);
  process.exit(1);
});
void ts;
