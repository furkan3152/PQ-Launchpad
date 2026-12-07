import {
  BaseError,
  ContractFunctionRevertedError,
  UserRejectedRequestError,
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  type Address,
  type EIP1193Provider,
  type Hex,
  type Log,
  type PublicClient,
  type WalletClient,
} from "viem";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export interface Deployment {
  chainId: number;
  vault: Address;
  factory: Address;
  deployBlock: number;
}

/** Read-only view of a deployment; enough to browse without a wallet. */
export interface Reader {
  chainId: number;
  deployment: Deployment;
  publicClient: PublicClient;
}

export interface Chain extends Reader {
  account: Address;
  walletClient: WalletClient;
}

const DEFAULT_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
const DEFAULT_RPC = String(import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545");
/** Optional second read RPC, used when the first one fails or times out. */
const FALLBACK_RPC = (import.meta.env.VITE_RPC_FALLBACK_URL as string | undefined) || undefined;
/** Public RPC endpoints of the known chains, handed to wallets by default. */
const PUBLIC_RPC: Record<number, string> = {
  4663: "https://rpc.mainnet.chain.robinhood.com",
  46630: "https://rpc.testnet.chain.robinhood.com",
};
/**
 * The RPC handed to wallets in wallet_addEthereumChain. Kept apart from the read RPC so
 * reads can use a keyed provider while wallets only ever get the public endpoint: wallets
 * store this URL for good. On the known chains it defaults to their public endpoint, never
 * to VITE_RPC_URL; elsewhere VITE_RPC_URL is used (vite.config.ts refuses a keyed one).
 */
const WALLET_RPC =
  (import.meta.env.VITE_WALLET_RPC_URL as string | undefined) ||
  PUBLIC_RPC[DEFAULT_CHAIN_ID] ||
  (import.meta.env.VITE_RPC_URL as string | undefined) ||
  undefined;
/** Names for the wallet's "add network" prompt when VITE_CHAIN_NAME is not set. */
const KNOWN_NAMES: Record<number, string> = { 4663: "Robinhood Chain", 46630: "Robinhood Chain Testnet" };
/** Multicall3 is deployed at the same address on every chain that has it (not on a fresh local node). */
const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";

function chainDef(chainId: number, rpc: string[] = []) {
  return {
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: rpc } },
    ...(chainId === 31337 ? {} : { contracts: { multicall3: { address: MULTICALL3 } } }),
  };
}

/**
 * Reads go straight to the public RPC, not through the wallet: phone wallets relay every
 * call over their own bridge, which is slow. Reads made in the same tick are folded into
 * one multicall, and requests into one JSON-RPC batch, so a page costs a few round trips.
 */
function readClient(chainId: number, rpc: string, fallbackRpc?: string): PublicClient {
  const multicall = chainId !== 31337;
  const urls = fallbackRpc && fallbackRpc !== rpc ? [rpc, fallbackRpc] : [rpc];
  // With a fallback, each endpoint retries once and gives up after 10 s, so a dead primary
  // hands over quickly instead of stacking retries and timeouts.
  const opts =
    urls.length > 1
      ? ({ batch: { batchSize: 50, wait: 8 }, retryCount: 1, timeout: 10_000 } as const)
      : ({ batch: { batchSize: 50, wait: 8 }, retryCount: 3 } as const);
  return createPublicClient({
    chain: chainDef(chainId, urls),
    // With a second RPC, a failing request moves on to it (viem fallback transport).
    transport: urls.length > 1 ? fallback(urls.map((u) => http(u, opts)), { retryCount: 1 }) : http(rpc, opts),
    batch: multicall ? { multicall: { batchSize: 4096, wait: 8 } } : undefined,
  }) as PublicClient;
}

async function loadDeployment(chainId: number): Promise<Deployment> {
  const res = await fetch(`/deployments/${chainId}.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Qwaddle is not deployed on chain ${chainId}. Switch network in your wallet.`);
  const deployment = (await res.json()) as Deployment;
  if (deployment.chainId !== chainId) throw new Error("Deployment file does not match the chain");
  return deployment;
}

/** Public RPC reader for the default chain (VITE_CHAIN_ID / VITE_RPC_URL). */
export async function publicReader(): Promise<Reader> {
  const deployment = await loadDeployment(DEFAULT_CHAIN_ID);
  return { chainId: DEFAULT_CHAIN_ID, deployment, publicClient: readClient(DEFAULT_CHAIN_ID, DEFAULT_RPC, FALLBACK_RPC) };
}

/**
 * Asks the wallet to switch to the app's chain, adding it first when the wallet does
 * not know it. Skipped for local dev chains, which have no public RPC to hand over.
 */
async function ensureNetwork(eth: EIP1193Provider) {
  const want = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
  const rpc = WALLET_RPC;
  if (!rpc || !rpc.startsWith("https://")) return;
  const current = Number(await eth.request({ method: "eth_chainId" }));
  if (current === want) return;
  const chainId = `0x${want.toString(16)}` as Hex;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (err) {
    const code = (err as { code?: number; data?: { originalError?: { code?: number } } }).code ?? (err as { data?: { originalError?: { code?: number } } }).data?.originalError?.code;
    if (code !== 4902) throw new Error(`Switch your wallet to ${import.meta.env.VITE_CHAIN_NAME || KNOWN_NAMES[want] || `chain ${want}`} to continue.`);
    const explorer = import.meta.env.VITE_EXPLORER_URL as string | undefined;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: String(import.meta.env.VITE_CHAIN_NAME || KNOWN_NAMES[want] || `Chain ${want}`),
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: [rpc],
          ...(explorer ? { blockExplorerUrls: [explorer] } : {}),
        },
      ],
    } as never);
  }
}

/**
 * Runs a log query whose range ends at a head block read just before. The public RPC
 * sits behind a load balancer, and a node a block or two behind the one that answered
 * eth_blockNumber rejects the range ("block range extends beyond current head block").
 * That is retried a few times with a short pause; any other error is thrown at once.
 */
export async function logsUpToHead<T>(query: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await query();
    } catch (e) {
      const text = `${(e as { details?: string }).details ?? ""} ${(e as Error).message ?? ""}`;
      if (attempt >= 5 || !/beyond current head/i.test(text)) throw e;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

/** Errors a provider gives when one getLogs answer would be too large (not rate limits). */
const TOO_MANY = /too many|more than \d+|response size|too large|exceed(s|ed)? (the )?(max|limit)|limit exceeded|block range/i;

/**
 * getLogs for one contract over [from, to]. When the provider refuses the answer as too large,
 * the range is halved and each half is fetched on its own, down to single blocks.
 */
export async function getLogsSplit(r: Reader, address: Address, from: bigint, to: bigint): Promise<Log[]> {
  try {
    return await logsUpToHead(() => r.publicClient.getLogs({ address, fromBlock: from, toBlock: to }));
  } catch (e) {
    const text = `${(e as { details?: string }).details ?? ""} ${(e as Error).message ?? ""}`;
    if (to <= from || /rate/i.test(text) || !TOO_MANY.test(text)) throw e;
    const mid = from + (to - from) / 2n;
    return [...(await getLogsSplit(r, address, from, mid)), ...(await getLogsSplit(r, address, mid + 1n, to))];
  }
}

export interface LogStore {
  /** Last block kept in `logs`; never closer to head than LOG_CONFIRMATIONS. */
  to: bigint;
  logs: Log[];
}
const LOG_CHUNK = 20_000n;
/** Blocks near head are fetched fresh on every scan and not cached, so a reorg there is picked up. */
export const LOG_CONFIRMATIONS = 12n;

/**
 * Every log of `address` from the store's block to head. Ranges up to head minus
 * LOG_CONFIRMATIONS are appended to the store (scanned once per session); the last few
 * blocks are read again on every call and returned without being cached.
 */
export async function scanLogs(r: Reader, address: Address, store: LogStore): Promise<Log[]> {
  const head = await r.publicClient.getBlockNumber({ cacheTime: 0 });
  const safe = head > LOG_CONFIRMATIONS ? head - LOG_CONFIRMATIONS : 0n;
  for (let from = store.to + 1n; from <= safe; from += LOG_CHUNK) {
    const to = from + LOG_CHUNK - 1n > safe ? safe : from + LOG_CHUNK - 1n;
    store.logs.push(...(await getLogsSplit(r, address, from, to)));
    store.to = to;
  }
  if (store.to >= head) return store.logs;
  const tail = await getLogsSplit(r, address, store.to + 1n, head);
  return tail.length ? [...store.logs, ...tail] : store.logs;
}

export async function connect(): Promise<Chain> {
  const eth = window.ethereum;
  if (!eth) throw new Error("No browser wallet found. Install an EVM wallet to continue.");
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  if (!accounts[0]) throw new Error("Wallet returned no account");
  await ensureNetwork(eth);
  const chainId = Number(await eth.request({ method: "eth_chainId" }));
  const deployment = await loadDeployment(chainId);
  const chain = chainDef(chainId);
  const transport = custom(eth);
  const walletClient = createWalletClient({ chain, transport, account: accounts[0] });
  // Report wallet prompts and submitted hashes so the UI can show tx progress.
  // The call itself is unchanged.
  const write = walletClient.writeContract;
  walletClient.writeContract = (async (args: Parameters<typeof write>[0]) => {
    emitTx({ phase: "wallet" });
    const hash = await write(args);
    emitTx({ phase: "submitted", hash });
    return hash;
  }) as typeof write;
  return {
    chainId,
    account: accounts[0],
    deployment,
    publicClient: chainId === DEFAULT_CHAIN_ID ? readClient(chainId, DEFAULT_RPC, FALLBACK_RPC) : (createPublicClient({ chain, transport }) as PublicClient),
    walletClient,
  };
}

// ------------------------------------------------------------- tx progress

export type TxEvent = { phase: "wallet" } | { phase: "submitted"; hash: Hex };
const txListeners = new Set<(e: TxEvent) => void>();

function emitTx(e: TxEvent) {
  for (const l of txListeners) l(e);
}

/** Subscribes to wallet prompts / submitted hashes of the connected wallet. Returns an unsubscribe function. */
export function onTx(listener: (e: TxEvent) => void): () => void {
  txListeners.add(listener);
  return () => txListeners.delete(listener);
}

/** Block explorer link for a transaction, when VITE_EXPLORER_URL is configured. */
export function explorerTx(hash: string): string | null {
  const base = import.meta.env.VITE_EXPLORER_URL as string | undefined;
  return base ? `${base.replace(/\/$/, "")}/tx/${hash}` : null;
}

/** Block explorer link for an address, when VITE_EXPLORER_URL is configured. */
export function explorerAddress(address: string): string | null {
  const base = import.meta.env.VITE_EXPLORER_URL as string | undefined;
  return base ? `${base.replace(/\/$/, "")}/address/${address}` : null;
}

/** Readable message for a failed call, using the contract's custom error names. */
export function explain(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name) return errorText(name);
    }
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return "You declined the request in your wallet. Nothing was sent.";
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

/** Plain-English text for a contract custom error name (the name itself when unknown). */
export function errorText(name: string): string {
  return ERROR_TEXT[name] ?? name;
}

const ERROR_TEXT: Record<string, string> = {
  BadSignature: "The post-quantum signature was rejected.",
  BadLeaf: "This one-time key was already used. Try again; a fresh leaf will be used.",
  NotCosigner: "This wallet is not the cosigner of the account.",
  NoAccount: "That PQ account does not exist.",
  NotHolder: "The NFT is not in this account.",
  AlreadyListed: "The NFT is already listed.",
  ListingInactive: "The listing is no longer available.",
  WrongPrice: "Payment does not match the price.",
  WrongPayment: "Payment does not match the mint price.",
  CapExceeded: "Beta deposit limit reached.",
  InsufficientBalance: "Not enough balance in the PQ account.",
  KeyAlreadyUsed: "This key is already registered.",
  RecoveryNotReady: "The recovery delay has not passed yet.",
  NoRecovery: "There is no pending recovery.",
  MintClosed: "Minting is closed.",
  SoldOut: "Sold out.",
  WalletLimit: "Mint limit reached for this wallet.",
  Expired: "The signature expired before the transaction reached the chain. Nothing changed; try again.",
  OutOfGas: "The transaction ran out of gas. Nothing changed; try again.",
  UnknownOp: "The vault does not know this operation.",
  ZeroAddress: "The address cannot be the zero address.",
  TransferFailed: "The ETH transfer failed. If this was a mint, the collection's payout wallet refuses ETH; its creator has to set a normal wallet.",
  BadPublicKey: "The public key is not a valid Qwaddle LMS key.",
  OnlyVault: "Only the vault can run this step.",
  NotRevealed: "The traits are not revealed yet. They appear once the reveal is stored on chain.",
  NoDirectDeposit: "NFTs cannot be sent to the vault directly. Use the deposit button so the vault knows which account owns it.",
  NotCollection: "That contract is not a Qwaddle collection.",
  ERC721InsufficientApproval: "The vault is not approved to move this item yet. Approve it first, then deposit.",
  ERC721IncorrectOwner: "The connected wallet does not hold this item.",
  ERC721NonexistentToken: "That token does not exist.",
  NotCreator: "Only the account's cosigner can create a collection for it.",
  NotSealed: "The creator has not sealed the traits yet, so minting has not opened.",
  Sealed: "The traits are sealed and can no longer change.",
  BadText: "Names may use plain ASCII letters, digits and punctuation (no quotes or backslashes).",
  BadTraits: "The trait data was rejected (palette, weights or limits).",
  BadLayer: "A trait layer is not a valid 32x32 image for this palette.",
  BadQuantity: "Mint between 1 and 20 at a time.",
  BadConfig: "The collection settings are not valid.",
  NotReady: "No fee wallet change is pending, or its waiting time has not passed yet.",
  NotAdmin: "Only the launchpad admin can do this.",
  LaunchesClosed: "The launchpad is not open yet. Only the admin and allowlisted creators can launch.",
  AlreadyOpen: "The launchpad is already open to everyone.",
  NotEnoughCredits: "Not enough launch credits. Burn Genesis NFTs from this PQ account to earn them (one credit per burn).",
  NotLaunchPass: "Only the launch-pass collection (Genesis) can be burned for launch credits.",
  NotFactory: "Only the launchpad factory can spend launch credits.",
  NotVault: "Only the vault can burn an item.",
};
