/**
 * Launches the two partner collections of brand/partners/ (Frostbite Crabs, Aurora Seals) on
 * the Robinhood Chain TESTNET (46630) only, from two new independent creator wallets, each
 * with its own PQ vault account, so neither collection is official (only the factory admin
 * launching for the house account 1 makes one official).
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/launch-partners.ts          run (or resume)
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/launch-partners.ts probe    print state, send nothing
 *
 * Steps (each one skipped when state.json or the chain shows it done, so a rerun resumes):
 *   1. make wallets creator1, creator2 and minter (EOA key + LMS main/recovery masters), kept
 *      only in PARTNERS_DIR/wallets.json (mode 600). Secrets are never printed.
 *   2. the deployer funds each creator with FUND_CREATOR (0.004) and the minter with FUND_MINTER.
 *   3. each wallet opens its PQ account (openAccount with leaf-0 pops over openPopDigest, the
 *      same flow as scripts/testnet-e2e.ts and the app).
 *   4. the creator wallets hold no Genesis, so the factory admin (the deployer on the testnet)
 *      sets vault.setLaunchBurnCost(0), both creators call factory.createCollection, and the
 *      cost goes straight back to RESTORE_BURN_COST (10), also in a finally path and at the
 *      start of any rerun that finds it still lowered by this script. The trait upload and
 *      the seal need no launch credits, so they run after the cost is back.
 *   5. palette, categories and traits are uploaded and the collection is sealed (same
 *      resume-safe logic as setupGenesis in scripts/deploy.ts, without the house-only reserve).
 *   6. checks: sealed, mint open, isOfficial false, creator and collectionPayout = creator
 *      wallet, config as in brand/partners/config.json, launch cost back at 10.
 *   7. the minter mints 1 free token of each collection into its own PQ account and settles
 *      the commit-reveal batch with reveal().
 * Results go to PARTNERS_DIR/result.json. Only addresses and tx hashes are printed.
 *
 * Env: RPC_URL (default: the Alchemy testnet endpoint; the proxy adds the key), PARTNERS_DIR
 * (default /root/.qwaddle-testnet/partners), SKIP_MINT=1 to skip step 7.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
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
import { KeyPurpose, buildTree, openPopDigest, type LmsPrivateKey } from "@qwaddle/pq-signer";
import { collectionAbi, factoryAbi, vaultAbi } from "../../app/src/abi.generated.js";

// ------------------------------------------------------------------ config

const CHAIN_ID = 46630n;
const RPC = process.env.RPC_URL ?? "https://robinhood-testnet.g.alchemy.com/v2/";
const KEYS_DIR = "/root/.qwaddle-testnet";
const DIR = process.env.PARTNERS_DIR ?? `${KEYS_DIR}/partners`;
const STATE_FILE = join(DIR, "state.json");
const WALLETS_FILE = join(DIR, "wallets.json");
const RESULT_FILE = join(DIR, "result.json");
const here = dirname(fileURLToPath(import.meta.url));
const PARTNERS = join(here, "..", "..", "brand", "partners");

const DEPLOYMENT = JSON.parse(readFileSync(join(here, "..", "..", "app", "public", "deployments", "46630.json"), "utf8")) as {
  chainId: number;
  vault: Address;
  factory: Address;
};
const VAULT = getAddress(DEPLOYMENT.vault);
const FACTORY = getAddress(DEPLOYMENT.factory);
// Pinned: this script must only ever run against the v6 testnet deployment.
if (DEPLOYMENT.chainId !== 46630 || VAULT !== getAddress("0xe5b97f1965675396013f85b3981834671ea613e0") || FACTORY !== getAddress("0xa8355ccd4bef22884b4dd6d81d09ac2a173fa612")) {
  throw new Error("app/public/deployments/46630.json is not the v6 testnet deployment this script was written for");
}

const FUND_CREATOR = parseEther("0.004");
const FUND_MINTER = parseEther("0.0003");
const RESTORE_BURN_COST = 10n;
const TRAIT_BATCH = 6;
const HOUSE_ACCOUNT = 1n;

type PartnerKey = "frostbite-crabs" | "aurora-seals";
const COLLECTIONS: { key: PartnerKey; creator: "creator1" | "creator2" }[] = [
  { key: "frostbite-crabs", creator: "creator1" },
  { key: "aurora-seals", creator: "creator2" },
];
type WalletName = "creator1" | "creator2" | "minter";
const WALLET_NAMES: WalletName[] = ["creator1", "creator2", "minter"];

type PartnerConfig = {
  name: string;
  symbol: string;
  maxSupply: number;
  price: string;
  maxPerWallet: number;
  royaltyBps: number;
  mode: string;
  traits: string;
};
type Traits = {
  name: string;
  symbol: string;
  description: string;
  palette: string[];
  categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
};
const CONFIG = JSON.parse(readFileSync(join(PARTNERS, "config.json"), "utf8")) as Record<PartnerKey, PartnerConfig>;
const traitsOf = (k: PartnerKey) => JSON.parse(readFileSync(join(PARTNERS, CONFIG[k].traits), "utf8")) as Traits;
for (const { key } of COLLECTIONS) {
  const c = CONFIG[key];
  const t = traitsOf(key);
  if (c.mode !== "onchain") throw new Error(`${key}: only the on-chain trait mode is supported`);
  if (t.name !== c.name || t.symbol !== c.symbol) throw new Error(`${key}: config.json and ${c.traits} disagree on name/symbol`);
}

const chain = defineChain({
  id: Number(CHAIN_ID),
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const transport = http(RPC, { retryCount: 6, retryDelay: 1500, timeout: 60_000 });
const pub = createPublicClient({ chain, transport }) as PublicClient;
const VABI = vaultAbi as unknown as Abi;
const FABI = factoryAbi as unknown as Abi;
const CABI = collectionAbi as unknown as Abi;
const ALL_ABI = [...VABI, ...FABI, ...CABI] as Abi;

// ------------------------------------------------------------------ state and wallets

type State = {
  txs: Record<string, Hex>;
  accounts: Partial<Record<WalletName, string>>;
  collections: Partial<Record<PartnerKey, Address>>;
  /** LMS key id -> leaf -> digest signed with it (a leaf is never used for two digests). */
  sigs: Record<string, Record<string, Hex>>;
  /** Set before this script lowers the launch cost, cleared once it is restored. */
  burnLowered?: { restoreTo: string; at: string };
  burnRestoredTx?: Hex[];
  mints: Partial<Record<PartnerKey, { tokenId: string; revealed: boolean }>>;
};
type Wallets = Record<WalletName, { privateKey: Hex; mainMaster: Hex; recMaster: Hex }>;

mkdirSync(DIR, { recursive: true, mode: 0o700 });
chmodSync(DIR, 0o700);
function readJson<T>(f: string, dflt: T): T {
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : dflt;
}
function writeSecretJson(f: string, v: unknown) {
  writeFileSync(f, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 });
  chmodSync(f, 0o600);
}
const st: State = { txs: {}, accounts: {}, collections: {}, sigs: {}, mints: {}, ...readJson<Partial<State>>(STATE_FILE, {}) };
const save = () => writeSecretJson(STATE_FILE, st);

const W = readJson<Partial<Wallets>>(WALLETS_FILE, {});
{
  let changed = false;
  const fresh = () => toHex(randomBytes(32));
  for (const n of WALLET_NAMES) {
    if (!W[n]) {
      W[n] = { privateKey: fresh(), mainMaster: fresh(), recMaster: fresh() };
      changed = true;
    }
  }
  if (changed) writeSecretJson(WALLETS_FILE, W);
  else chmodSync(WALLETS_FILE, 0o600);
}
const deployerJson = JSON.parse(readFileSync(`${KEYS_DIR}/deployer.json`, "utf8")) as { privateKey: Hex };
const deployer = privateKeyToAccount(deployerJson.privateKey);
const acct = (n: WalletName) => privateKeyToAccount(W[n]!.privateKey);
const addr = (n: WalletName) => acct(n).address;
// A creator must not be the deployer (the admin launches without credits and could make the
// collection official) or the cosigner of the house account.
for (const n of WALLET_NAMES) if (addr(n) === deployer.address) throw new Error(`${n} equals the deployer`);

const unhex = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
const treeCache = new Map<string, LmsPrivateKey>();
function tree(master: Hex, purpose: KeyPurpose): LmsPrivateKey {
  const k = `${master}/${purpose}`;
  let t = treeCache.get(k);
  if (!t) {
    t = buildTree(unhex(master), purpose, CHAIN_ID, VAULT, 0n);
    treeCache.set(k, t);
  }
  return t;
}
const mainKey = (n: WalletName) => tree(W[n]!.mainMaster, KeyPurpose.Main);
const recKey = (n: WalletName) => tree(W[n]!.recMaster, KeyPurpose.Recovery);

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

// ------------------------------------------------------------------ chain helpers

const read = <T>(address: Address, abi: Abi, functionName: string, args: unknown[] = [], blockNumber?: bigint) =>
  pub.readContract({ address, abi, functionName, args, blockNumber } as never) as Promise<T>;
const rv = <T>(fn: string, args: unknown[] = [], b?: bigint) => read<T>(VAULT, VABI, fn, args, b);
const rf = <T>(fn: string, args: unknown[] = [], b?: bigint) => read<T>(FACTORY, FABI, fn, args, b);
const rc = <T>(c: Address, fn: string, args: unknown[] = [], b?: bigint) => read<T>(c, CABI, fn, args, b);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.shortMessage;
    return e.shortMessage;
  }
  return String(e);
}

const nextNonce = new Map<Address, number>();
async function waitTx(label: string, hash: Hex): Promise<TransactionReceipt> {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 1500 });
  if (r.status !== "success") throw new Error(`${label}: transaction ${hash} reverted`);
  return r;
}
/**
 * Sends one transaction, recorded under `label` before it is awaited. A label that already
 * has a hash is not sent again: its receipt is returned (a rerun resumes there).
 */
async function send(
  label: string,
  from: PrivateKeyAccount,
  call: { to: Address; fn?: string; args?: unknown[]; value?: bigint },
): Promise<TransactionReceipt> {
  if (st.txs[label]) return waitTx(label, st.txs[label]!);
  const wallet = createWalletClient({ account: from, chain, transport });
  let lastErr: unknown;
  // A load-balanced RPC can answer from a node a block behind (stale nonce, or an estimate
  // that does not see the previous transaction yet): retry the estimate a few times.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const pending = await pub.getTransactionCount({ address: from.address, blockTag: "pending" });
      const nonce = Math.max(pending, nextNonce.get(from.address) ?? 0);
      let hash: Hex;
      if (call.fn) {
        const { request } = await pub.simulateContract({
          account: from,
          address: call.to,
          abi: ALL_ABI,
          functionName: call.fn,
          args: call.args ?? [],
          value: call.value,
          nonce,
        } as never);
        hash = await wallet.writeContract(request as never);
      } else {
        hash = await wallet.sendTransaction({ to: call.to, value: call.value ?? 0n, nonce } as never);
      }
      nextNonce.set(from.address, nonce + 1);
      st.txs[label] = hash;
      save();
      console.log(`${label}: ${hash}`);
      return waitTx(label, hash);
    } catch (e) {
      lastErr = e;
      if (st.txs[label]) throw e; // sent: never resend under the same label
      console.log(`${label}: attempt ${attempt + 1} failed (${errName(e)}), retrying`);
      await sleep(3000);
    }
  }
  throw new Error(`${label}: ${errName(lastErr)}`);
}
const logs = (r: TransactionReceipt, eventName: string) =>
  parseEventLogs({ abi: ALL_ABI, logs: r.logs, eventName } as never) as unknown as { args: Record<string, unknown>; address: Address }[];

// ------------------------------------------------------------------ steps

async function preflight() {
  const id = BigInt(await pub.getChainId());
  if (id !== CHAIN_ID) throw new Error(`RPC is on chain ${id}, not the testnet ${CHAIN_ID}`);
  const [admin, open, vaultFactory] = await Promise.all([rf<Address>("admin"), rf<boolean>("launchesOpen"), rv<Address>("factory")]);
  if (getAddress(vaultFactory) !== FACTORY) throw new Error("vault.factory() is not the factory of 46630.json");
  if (getAddress(admin) !== deployer.address) throw new Error("the deployer is not the factory admin; it cannot lower the launch cost");
  if (!open) throw new Error("launches are not open on the testnet factory");
  const house = getAddress(await rv<Address>("cosignerOf", [HOUSE_ACCOUNT]));
  for (const n of WALLET_NAMES) if (addr(n) === house) throw new Error(`${n} is the house account's cosigner`);
}

async function fund() {
  for (const n of WALLET_NAMES) {
    if (n === "minter" && process.env.SKIP_MINT === "1") continue;
    const target = n === "minter" ? FUND_MINTER : FUND_CREATOR;
    const label = `fund-${n}`;
    if (st.txs[label]) {
      await waitTx(label, st.txs[label]!);
      continue;
    }
    // Only an account not opened yet can still need its first funding.
    const bal = await pub.getBalance({ address: addr(n) });
    if (st.accounts[n] || bal >= target) continue;
    await send(label, deployer, { to: addr(n), value: target - bal });
  }
}

async function openAccounts() {
  for (const n of WALLET_NAMES) {
    if (n === "minter" && process.env.SKIP_MINT === "1") continue;
    if (st.accounts[n]) continue;
    const label = `open-${n}`;
    const m = mainKey(n);
    const r = recKey(n);
    if (!st.txs[label] && (await rv<boolean>("isKeyUsed", [toHex(m.publicKey())]))) {
      throw new Error(`${n}: its main key is already registered but state.json has no account; fix state.json by hand`);
    }
    const d = openPopDigest({ chainId: CHAIN_ID, vault: VAULT, mainPub: m.publicKey(), recoveryPub: r.publicKey(), cosigner: addr(n) });
    const args = [toHex(m.publicKey()), toHex(r.publicKey()), lmsSign(m, 0, d), lmsSign(r, 0, d)];
    const rcpt = await send(label, acct(n), { to: VAULT, fn: "openAccount", args });
    const id = logs(rcpt, "AccountOpened")[0]!.args.accountId as bigint;
    st.accounts[n] = id.toString();
    save();
    const a = await rv<{ cosigner: Address }>("getAccount", [id], rcpt.blockNumber);
    if (getAddress(a.cosigner) !== addr(n)) throw new Error(`${n}: account ${id} cosigner mismatch`);
    console.log(`${n}: wallet ${addr(n)} opened PQ account ${id}`);
  }
}

/** Finds a collection this creator already made (a create tx that landed but was not saved). */
async function findExisting(key: PartnerKey, creator: Address): Promise<Address | undefined> {
  const n = await rf<bigint>("collectionCount");
  const list = await rf<Address[]>("collections", [0n, n]);
  for (const c of list) {
    if (getAddress(await rc<Address>(c, "creator")) === creator && (await rc<string>(c, "symbol")) === CONFIG[key].symbol) return getAddress(c);
  }
  return undefined;
}

async function restoreBurnCost(where: string) {
  if (!st.burnLowered) return;
  const want = BigInt(st.burnLowered.restoreTo);
  const now = await rv<bigint>("launchBurnCost");
  if (now !== want) {
    const label = `burn-restore-${(st.burnRestoredTx?.length ?? 0) + 1}`;
    const r = await send(label, deployer, { to: VAULT, fn: "setLaunchBurnCost", args: [want] });
    (st.burnRestoredTx ??= []).push(r.transactionHash);
  }
  // Read at the latest block until a node shows the restored value.
  for (let i = 0; i < 10 && (await rv<bigint>("launchBurnCost")) !== want; i++) await sleep(1500);
  if ((await rv<bigint>("launchBurnCost")) !== want) throw new Error(`launch cost not restored to ${want} (${where})`);
  delete st.burnLowered;
  save();
  console.log(`launch burn cost restored to ${want} (${where})`);
}

async function createCollections() {
  for (const { key, creator } of COLLECTIONS) {
    if (st.collections[key]) continue;
    const label = `create-${key}`;
    if (st.txs[label]) {
      const r = await waitTx(label, st.txs[label]!);
      st.collections[key] = getAddress(logs(r, "CollectionCreated")[0]!.args.collection as Address);
      save();
      continue;
    }
    const found = await findExisting(key, addr(creator));
    if (found) {
      st.collections[key] = found;
      save();
    }
  }
  const todo = COLLECTIONS.filter((c) => !st.collections[c.key]);
  if (!todo.length) return;

  const before = await rv<bigint>("launchBurnCost");
  if (!st.burnLowered && before !== RESTORE_BURN_COST) {
    throw new Error(`launch cost is ${before}, not ${RESTORE_BURN_COST}; refusing to change it (someone else set it)`);
  }
  st.burnLowered ??= { restoreTo: RESTORE_BURN_COST.toString(), at: new Date().toISOString() };
  save();
  try {
    if ((await rv<bigint>("launchBurnCost")) !== 0n) {
      const n = Object.keys(st.txs).filter((l) => l.startsWith("burn-zero")).length + 1;
      await send(`burn-zero-${n}`, deployer, { to: VAULT, fn: "setLaunchBurnCost", args: [0n] });
    }
    for (const { key, creator } of todo) {
      const c = CONFIG[key];
      const t = traitsOf(key);
      const r = await send(`create-${key}`, acct(creator), {
        to: FACTORY,
        fn: "createCollection",
        args: [
          {
            name: c.name,
            symbol: c.symbol,
            description: t.description,
            baseURI: "",
            maxSupply: BigInt(c.maxSupply),
            price: BigInt(c.price),
            maxPerWallet: BigInt(c.maxPerWallet),
            startTime: 0n,
            endTime: 0n,
            royaltyBps: c.royaltyBps,
            creatorAccountId: BigInt(st.accounts[creator]!),
          },
        ],
      });
      st.collections[key] = getAddress(logs(r, "CollectionCreated")[0]!.args.collection as Address);
      save();
      console.log(`${key}: collection ${st.collections[key]}`);
    }
  } finally {
    // Back to 10 right after the creates: the upload and seal need no launch credits.
    await restoreBurnCost("after createCollection");
  }
}

/** Same logic as setupGenesis in deploy.ts: sends only what is missing, refuses a mismatch. */
async function setupTraits(key: PartnerKey, creator: WalletName) {
  const col = st.collections[key]!;
  const t = traitsOf(key);
  const from = acct(creator);
  if (await rc<boolean>(col, "sealed_")) return;
  const palette = ("0x" + t.palette.map((h) => h.replace(/^#/, "")).join("")).toLowerCase() as Hex;
  const onPalette = (await rc<Hex>(col, "palette")).toLowerCase();
  if (onPalette === "0x") await send(`${key}-palette`, from, { to: col, fn: "setPalette", args: [palette] });
  else if (onPalette !== palette) throw new Error(`${key}: palette on-chain differs from ${CONFIG[key].traits}`);

  let have = Number(await rc<bigint>(col, "categoryCount"));
  if (have > t.categories.length) throw new Error(`${key}: more categories on-chain than in the file`);
  for (const [ci, cat] of t.categories.entries()) {
    if (ci >= have) {
      await send(`${key}-cat-${ci}`, from, { to: col, fn: "addCategory", args: [cat.name] });
      have++;
    }
    let onName = "";
    let onCount = 0n;
    // The next read can hit a node that has not seen the addCategory yet.
    for (let i = 0; i < 10; i++) {
      try {
        [onName, onCount] = await rc<[string, bigint]>(col, "category", [BigInt(ci)]);
        break;
      } catch {
        await sleep(1500);
      }
    }
    if (onName !== cat.name) throw new Error(`${key}: category ${ci} is "${onName}" on-chain, "${cat.name}" in the file`);
    const done = Number(onCount);
    if (done > cat.traits.length) throw new Error(`${key}: category ${cat.name} has more traits on-chain than the file`);
    if (done > 0) {
      const [lastName] = await rc<[string]>(col, "trait", [BigInt(ci), BigInt(done - 1)]);
      if (lastName !== cat.traits[done - 1]!.name) throw new Error(`${key}: ${cat.name} trait ${done - 1} on-chain differs from the file`);
    }
    for (let i = done; i < cat.traits.length; i += TRAIT_BATCH) {
      const batch = cat.traits.slice(i, i + TRAIT_BATCH);
      await send(`${key}-traits-${ci}-${i}`, from, {
        to: col,
        fn: "addTraits",
        args: [BigInt(ci), batch.map((x) => x.name), batch.map((x) => x.weight), batch.map((x) => ("0x" + x.rle.replace(/^0x/, "")) as Hex)],
      });
    }
  }
  await send(`${key}-seal`, from, { to: col, fn: "seal" });
}

type Check = { name: string; ok: boolean; value: string };
async function verify(key: PartnerKey, creator: WalletName) {
  const col = st.collections[key]!;
  const c = CONFIG[key];
  const t = traitsOf(key);
  const now = (await pub.getBlock({ blockTag: "latest" })).timestamp;
  const [sealed, start, end, official, isCol, creatorAddr, payout, price, perWallet, supply, royalty, accountId, cats, reserve, onchain] = await Promise.all([
    rc<boolean>(col, "sealed_"),
    rc<bigint>(col, "startTime"),
    rc<bigint>(col, "endTime"),
    rf<boolean>("isOfficial", [col]),
    rf<boolean>("isCollection", [col]),
    rc<Address>(col, "creator"),
    rv<Address>("collectionPayout", [col]),
    rc<bigint>(col, "price"),
    rc<bigint>(col, "maxPerWallet"),
    rc<bigint>(col, "maxSupply"),
    rc<number>(col, "royaltyBps"),
    rc<bigint>(col, "creatorAccountId"),
    rc<bigint>(col, "categoryCount"),
    rc<bigint>(col, "reserve"),
    rc<boolean>(col, "onchainTraits"),
  ]);
  const checks: Check[] = [
    { name: "sealed", ok: sealed, value: String(sealed) },
    { name: "mintOpen", ok: sealed && start <= now && (end === 0n || end >= now), value: `start=${start} end=${end}` },
    { name: "isOfficial == false", ok: !official, value: String(official) },
    { name: "isCollection", ok: isCol, value: String(isCol) },
    { name: "creator == creator wallet", ok: getAddress(creatorAddr) === addr(creator), value: creatorAddr },
    { name: "collectionPayout == creator wallet", ok: getAddress(payout) === addr(creator), value: payout },
    { name: "creatorAccountId", ok: accountId.toString() === st.accounts[creator] && accountId !== HOUSE_ACCOUNT, value: accountId.toString() },
    { name: "price", ok: price === BigInt(c.price), value: price.toString() },
    { name: "maxPerWallet", ok: perWallet === BigInt(c.maxPerWallet), value: perWallet.toString() },
    { name: "maxSupply", ok: supply === BigInt(c.maxSupply), value: supply.toString() },
    { name: "royaltyBps", ok: Number(royalty) === c.royaltyBps, value: String(royalty) },
    { name: "categories", ok: Number(cats) === t.categories.length, value: cats.toString() },
    { name: "reserve == 0", ok: reserve === 0n, value: reserve.toString() },
    { name: "onchainTraits", ok: onchain, value: String(onchain) },
  ];
  for (const [ci, cat] of t.categories.entries()) {
    const [n, count] = await rc<[string, bigint]>(col, "category", [BigInt(ci)]);
    checks.push({ name: `category ${ci} ${cat.name}`, ok: n === cat.name && Number(count) === cat.traits.length, value: `${n}:${count}` });
  }
  return checks;
}

async function testMint() {
  if (process.env.SKIP_MINT === "1" || !st.accounts.minter) return;
  const to = BigInt(st.accounts.minter);
  for (const { key } of COLLECTIONS) {
    const col = st.collections[key]!;
    let m = st.mints[key];
    if (!m) {
      const r = await send(`mint-${key}`, acct("minter"), { to: col, fn: "mint", args: [1n, to], value: 0n });
      const ev = logs(r, "NftMinted").find((l) => getAddress(l.address) === VAULT);
      m = { tokenId: (ev!.args.firstTokenId as bigint).toString(), revealed: false };
      st.mints[key] = m;
      save();
    }
    if (!m.revealed) {
      for (let i = 0; i <= 6; i++) {
        const [done, count] = await Promise.all([rc<bigint>(col, "revealedBatches"), rc<bigint>(col, "commitCount")]);
        if (done >= count) {
          m.revealed = true;
          save();
          break;
        }
        if (i === 6) break; // checked once more after the last attempt
        await sleep(2000);
        // A fresh label per attempt, also across reruns: a label already in state.json would
        // only re-await the old receipt and never send a new reveal.
        const n = Object.keys(st.txs).filter((l) => l.startsWith(`reveal-${key}-`)).length;
        try {
          await send(`reveal-${key}-${n}`, acct("minter"), { to: col, fn: "reveal", args: [10n] });
        } catch (e) {
          console.log(`reveal-${key}: ${errName(e)}`);
        }
      }
    }
  }
}

async function probe() {
  const cost = await rv<bigint>("launchBurnCost");
  console.log({ launchBurnCost: cost.toString(), burnLowered: !!st.burnLowered, accounts: st.accounts, collections: st.collections, wallets: Object.fromEntries(WALLET_NAMES.map((n) => [n, addr(n)])) });
}

async function main() {
  await preflight();
  if (process.argv[2] === "probe") return probe();
  // A run that stopped while the cost was lowered restores it before anything else.
  await restoreBurnCost("start of run");
  try {
    await fund();
    await openAccounts();
    await createCollections();
    for (const { key, creator } of COLLECTIONS) await setupTraits(key, creator);
  } finally {
    await restoreBurnCost("final");
  }

  const results: Record<string, unknown> = {};
  let allOk = true;
  for (const { key, creator } of COLLECTIONS) {
    const checks = await verify(key, creator);
    const bad = checks.filter((c) => !c.ok);
    if (bad.length) allOk = false;
    results[key] = {
      collection: st.collections[key],
      creatorWallet: addr(creator),
      creatorAccountId: st.accounts[creator],
      checks: Object.fromEntries(checks.map((c) => [c.name, { ok: c.ok, value: c.value }])),
    };
    console.log(`${key}: ${st.collections[key]} checks ${bad.length ? "FAILED: " + bad.map((b) => `${b.name}=${b.value}`).join(", ") : "all passed"}`);
  }

  let mintError: string | null = null;
  try {
    if (allOk) await testMint();
  } catch (e) {
    mintError = errName(e);
    console.log(`test mint failed: ${mintError}`);
  }
  if (st.accounts.minter) {
    const holdings = await rv<{ collection: Address; tokenId: bigint }[]>("holdingsOf", [BigInt(st.accounts.minter)]);
    results.testMint = {
      minterWallet: addr("minter"),
      minterAccountId: st.accounts.minter,
      mints: st.mints,
      holdings: holdings.map((h) => ({ collection: h.collection, tokenId: h.tokenId.toString() })),
      error: mintError,
    };
  }

  const cost = await rv<bigint>("launchBurnCost");
  if (cost !== RESTORE_BURN_COST) allOk = false;
  const out = {
    chainId: Number(CHAIN_ID),
    vault: VAULT,
    factory: FACTORY,
    generatedAt: new Date().toISOString(),
    launchBurnCost: cost.toString(),
    allChecksPassed: allOk,
    ...results,
    txs: st.txs,
  };
  writeFileSync(RESULT_FILE, JSON.stringify(out, null, 2) + "\n", { mode: 0o600 });
  console.log(`launch burn cost on-chain: ${cost}`);
  console.log(`result: ${RESULT_FILE}`);
  if (!allOk) process.exitCode = 1;
}

await main();
