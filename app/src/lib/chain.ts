import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type EIP1193Provider,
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

function chainDef(chainId: number, rpc: string[] = []) {
  return {
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: rpc } },
  };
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
  const chainId = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
  const rpc = String(import.meta.env.VITE_RPC_URL ?? "http://127.0.0.1:8545");
  const deployment = await loadDeployment(chainId);
  return {
    chainId,
    deployment,
    publicClient: createPublicClient({ chain: chainDef(chainId, [rpc]), transport: http(rpc) }) as PublicClient,
  };
}

export async function connect(): Promise<Chain> {
  const eth = window.ethereum;
  if (!eth) throw new Error("No browser wallet found. Install an EVM wallet to continue.");
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  if (!accounts[0]) throw new Error("Wallet returned no account");
  const chainId = Number(await eth.request({ method: "eth_chainId" }));
  const deployment = await loadDeployment(chainId);
  const chain = chainDef(chainId);
  const transport = custom(eth);
  return {
    chainId,
    account: accounts[0],
    deployment,
    publicClient: createPublicClient({ chain, transport }) as PublicClient,
    walletClient: createWalletClient({ chain, transport, account: accounts[0] }),
  };
}

/** Readable message for a failed call, using the contract's custom error names. */
export function explain(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name) return ERROR_TEXT[name] ?? name;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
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
  WalletLimit: "Wallet mint limit reached.",
  NotCreator: "Only the account's cosigner can create a collection for it.",
  NotSealed: "The creator has not sealed the traits yet, so minting has not opened.",
  Sealed: "The traits are sealed and can no longer change.",
  BadText: "Names may use plain ASCII letters, digits and punctuation (no quotes or backslashes).",
  BadTraits: "The trait data was rejected (palette, weights or limits).",
  BadLayer: "A trait layer is not a valid 32x32 image for this palette.",
  BadQuantity: "Mint between 1 and 20 at a time.",
  BadConfig: "The collection settings are not valid.",
};
