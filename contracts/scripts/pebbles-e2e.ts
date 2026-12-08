/**
 * Live end-to-end check that Pebbles earned on the Robinhood Chain TESTNET (46630) reach the
 * PUBLIC Pebbles API (wallet endpoint and leaderboard). Testnet only.
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/pebbles-e2e.ts          run (or resume)
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/pebbles-e2e.ts probe    print state, send nothing
 *
 * Steps (each one skipped when state.json shows it done, so a rerun resumes):
 *   1. make ONE fresh wallet (EOA key + LMS main/recovery masters), kept only in
 *      E2E_DIR/wallet.json (mode 600), and fund it with FUND (0.004 test ETH) from the deployer.
 *   2. open its PQ vault account (openAccount with leaf-0 pops, same flow as the app).
 *   3. mint 1 Genesis into that account at the on-chain price, then reveal() like the app.
 *   4. poll GET /pebbles/status, /pebbles/wallet/<addr> and /pebbles/leaderboard for up to
 *      POLL_MAX_MS and record when the +50 (account) and +10 (mint) appear.
 * Results go to E2E_DIR/result.json. Only addresses, tx hashes and timings are printed.
 *
 * Env: RPC_URL (default: the Alchemy testnet endpoint; the proxy adds the key), E2E_DIR
 * (default /root/.qwaddle-testnet/pebbles-e2e), PEBBLES_API (default https://rpc.qwaddle.app).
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
import { collectionAbi, vaultAbi } from "../../app/src/abi.generated.js";

const CHAIN_ID = 46630n;
const RPC = process.env.RPC_URL ?? "https://robinhood-testnet.g.alchemy.com/v2/";
const API = (process.env.PEBBLES_API ?? "https://rpc.qwaddle.app").replace(/\/$/, "");
const SEASON = "testnet1";
const KEYS_DIR = "/root/.qwaddle-testnet";
const DIR = process.env.E2E_DIR ?? `${KEYS_DIR}/pebbles-e2e`;
const STATE_FILE = join(DIR, "state.json");
const WALLET_FILE = join(DIR, "wallet.json");
const RESULT_FILE = join(DIR, "result.json");
const FUND = parseEther("0.004");
const EXPECTED_PRICE = parseEther("0.0014");
const POLL_MAX_MS = 5 * 60_000;
const here = dirname(fileURLToPath(import.meta.url));

const DEPLOYMENT = JSON.parse(readFileSync(join(here, "..", "..", "app", "public", "deployments", "46630.json"), "utf8")) as {
  chainId: number;
  vault: Address;
  genesis: Address;
};
const VAULT = getAddress(DEPLOYMENT.vault);
const GENESIS = getAddress(DEPLOYMENT.genesis);
// Pinned: this script must only ever run against the v6 testnet deployment.
if (DEPLOYMENT.chainId !== 46630 || VAULT !== getAddress("0xe5b97f1965675396013f85b3981834671ea613e0") || GENESIS !== getAddress("0x2A72481Eb6ede67186C68eceeB96685352bF30AC")) {
  throw new Error("app/public/deployments/46630.json is not the v6 testnet deployment this script was written for");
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
const CABI = collectionAbi as unknown as Abi;
const ALL_ABI = [...VABI, ...CABI] as Abi;

// ------------------------------------------------------------------ state and wallet

type State = {
  txs: Record<string, Hex>;
  accountId?: string;
  sigs: Record<string, Record<string, Hex>>;
  mint?: { tokenId: string; block: string; receiptAt: number; revealed: boolean };
  openReceiptAt?: number;
  poll?: Record<string, unknown>;
};
type Wallet = { privateKey: Hex; mainMaster: Hex; recMaster: Hex };

mkdirSync(DIR, { recursive: true, mode: 0o700 });
chmodSync(DIR, 0o700);
const readJson = <T>(f: string, d: T): T => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : d);
function writeSecretJson(f: string, v: unknown) {
  writeFileSync(f, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 });
  chmodSync(f, 0o600);
}
const st: State = { txs: {}, sigs: {}, ...readJson<Partial<State>>(STATE_FILE, {}) };
const save = () => writeSecretJson(STATE_FILE, st);

let W = readJson<Wallet | null>(WALLET_FILE, null);
if (!W) {
  const fresh = () => toHex(randomBytes(32));
  W = { privateKey: fresh(), mainMaster: fresh(), recMaster: fresh() };
  writeSecretJson(WALLET_FILE, W);
} else chmodSync(WALLET_FILE, 0o600);
const deployer = privateKeyToAccount((JSON.parse(readFileSync(`${KEYS_DIR}/deployer.json`, "utf8")) as { privateKey: Hex }).privateKey);
const me = privateKeyToAccount(W.privateKey);
if (me.address === deployer.address) throw new Error("test wallet equals the deployer");

const unhex = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
const mainKey: LmsPrivateKey = buildTree(unhex(W.mainMaster), KeyPurpose.Main, CHAIN_ID, VAULT, 0n);
const recKey: LmsPrivateKey = buildTree(unhex(W.recMaster), KeyPurpose.Recovery, CHAIN_ID, VAULT, 0n);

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

const rv = <T>(fn: string, args: unknown[] = [], blockNumber?: bigint) =>
  pub.readContract({ address: VAULT, abi: VABI, functionName: fn, args, blockNumber } as never) as Promise<T>;
const rc = <T>(fn: string, args: unknown[] = []) => pub.readContract({ address: GENESIS, abi: CABI, functionName: fn, args } as never) as Promise<T>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.shortMessage;
    return e.shortMessage;
  }
  return String(e);
}

async function waitTx(label: string, hash: Hex): Promise<TransactionReceipt> {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 1000 });
  if (r.status !== "success") throw new Error(`${label}: transaction ${hash} reverted`);
  return r;
}
const nextNonce = new Map<Address, number>();
async function send(
  label: string,
  from: PrivateKeyAccount,
  call: { to: Address; fn?: string; args?: unknown[]; value?: bigint; headroom?: boolean },
): Promise<TransactionReceipt> {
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
        const req = request as { gas?: bigint };
        if (call.headroom) {
          // Same headroom as the app's collectionGas (another mint can add a pending batch).
          const est = await pub.estimateContractGas({ account: from, address: call.to, abi: ALL_ABI, functionName: call.fn, args: call.args ?? [], value: call.value } as never);
          req.gas = (est * 12n) / 10n + 150_000n;
        }
        hash = await wallet.writeContract(req as never);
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
      if (st.txs[label]) throw e;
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
}

async function fund() {
  if (st.txs.fund) return void (await waitTx("fund", st.txs.fund));
  if (st.accountId) return;
  const bal = await pub.getBalance({ address: me.address });
  if (bal >= FUND) return;
  await send("fund", deployer, { to: me.address, value: FUND - bal });
}

async function openAccount() {
  if (st.accountId) return;
  if (!st.txs.open && (await rv<boolean>("isKeyUsed", [toHex(mainKey.publicKey())]))) throw new Error("main key already registered but no account in state.json");
  const d = openPopDigest({ chainId: CHAIN_ID, vault: VAULT, mainPub: mainKey.publicKey(), recoveryPub: recKey.publicKey(), cosigner: me.address });
  const args = [toHex(mainKey.publicKey()), toHex(recKey.publicKey()), lmsSign(mainKey, 0, d), lmsSign(recKey, 0, d)];
  const r = await send("open", me, { to: VAULT, fn: "openAccount", args });
  st.openReceiptAt ??= Date.now();
  const id = logs(r, "AccountOpened")[0]!.args.accountId as bigint;
  st.accountId = id.toString();
  save();
  const a = await rv<{ cosigner: Address }>("getAccount", [id], r.blockNumber);
  if (getAddress(a.cosigner) !== me.address) throw new Error(`account ${id} cosigner mismatch`);
  console.log(`wallet ${me.address} opened PQ account ${id} in block ${r.blockNumber}`);
}

async function mintGenesis() {
  if (!st.mint) {
    const price = await rc<bigint>("price");
    if (price !== EXPECTED_PRICE) throw new Error(`Genesis price on chain is ${price}, expected ${EXPECTED_PRICE}`);
    const r = await send("mint", me, { to: GENESIS, fn: "mint", args: [1n, BigInt(st.accountId!)], value: price, headroom: true });
    const ev = logs(r, "NftMinted").find((l) => getAddress(l.address) === VAULT);
    st.mint = { tokenId: (ev!.args.firstTokenId as bigint).toString(), block: r.blockNumber.toString(), receiptAt: Date.now(), revealed: false };
    save();
    console.log(`minted Genesis #${st.mint.tokenId} in block ${r.blockNumber}`);
  }
  if (!st.mint.revealed) {
    for (let i = 0; i <= 6; i++) {
      const [done, count] = await Promise.all([rc<bigint>("revealedBatches"), rc<bigint>("commitCount")]);
      if (done >= count) {
        st.mint.revealed = true;
        save();
        break;
      }
      if (i === 6) break;
      await sleep(2000);
      const n = Object.keys(st.txs).filter((l) => l.startsWith("reveal-")).length;
      try {
        await send(`reveal-${n}`, me, { to: GENESIS, fn: "reveal", args: [count - done], headroom: true });
      } catch (e) {
        console.log(`reveal: ${errName(e)}`);
      }
    }
    console.log(`reveal settled: ${st.mint.revealed}`);
  }
}

async function getJson(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API}${path}`, { headers: { accept: "application/json" } });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function pollApi() {
  const w = me.address.toLowerCase();
  const t0 = st.mint!.receiptAt;
  const mintBlock = BigInt(st.mint!.block);
  const seen: Record<string, number | null> = { statusPastMint: null, account50: null, mint10: null, total60: null, onLeaderboard: null };
  let last: { wallet?: unknown; lbRow?: unknown; status?: unknown } = {};
  const start = Date.now();
  while (Date.now() - start < POLL_MAX_MS) {
    const now = () => Date.now() - t0;
    const s = await getJson("/pebbles/status");
    const tn = (s.body as { chains?: { chainId: number; cursor: number; head: number; lagBlocks: number }[] })?.chains?.find((c) => c.chainId === 46630);
    last.status = tn;
    if (tn && seen.statusPastMint === null && BigInt(tn.cursor) >= mintBlock) seen.statusPastMint = now();
    const wr = await getJson(`/pebbles/wallet/${w}?chain=46630&season=${SEASON}`);
    const wb = wr.body as { pebbles?: number; rank?: number | null; banned?: boolean; breakdown?: Record<string, number> } | null;
    last.wallet = wb;
    if (wb?.breakdown?.account === 50 && seen.account50 === null) seen.account50 = now();
    if ((wb?.breakdown?.mint ?? 0) >= 10 && seen.mint10 === null) seen.mint10 = now();
    if (wb?.pebbles === 60 && seen.total60 === null) seen.total60 = now();
    const lb = await getJson(`/pebbles/leaderboard?chain=46630&season=${SEASON}&limit=50`);
    const row = Array.isArray(lb.body) ? (lb.body as { wallet: string }[]).find((r) => r.wallet?.toLowerCase() === w) : undefined;
    last.lbRow = row ?? null;
    if (row && seen.onLeaderboard === null) seen.onLeaderboard = now();
    console.log(`t+${(now() / 1000).toFixed(1)}s cursor=${tn?.cursor} head=${tn?.head} pebbles=${wb?.pebbles} breakdown=${JSON.stringify(wb?.breakdown)} lb=${row ? JSON.stringify(row) : "-"}`);
    if (seen.total60 !== null && seen.onLeaderboard !== null) break;
    await sleep(3000);
  }
  st.poll = { seenMsAfterMintReceipt: seen, last, polledAt: new Date().toISOString() };
  save();
  return st.poll;
}

async function main() {
  await preflight();
  if (process.argv[2] === "probe") {
    console.log({ wallet: me.address, accountId: st.accountId, mint: st.mint, txs: st.txs });
    return;
  }
  console.log(`test wallet: ${me.address}`);
  await fund();
  await openAccount();
  await mintGenesis();
  const poll = await pollApi();
  const result = { chainId: 46630, wallet: me.address, accountId: st.accountId, mint: st.mint, openReceiptAt: st.openReceiptAt, txs: st.txs, poll, generatedAt: new Date().toISOString() };
  writeSecretJson(RESULT_FILE, result);
  console.log(JSON.stringify({ wallet: me.address, accountId: st.accountId, poll }, null, 2));
}

main().catch((e) => {
  console.error(errName(e));
  process.exit(1);
});
