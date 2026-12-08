/**
 * Free Genesis claims (collection.claimReserve). The house cosigner publishes a Merkle root
 * on chain (claimRoot); the list itself, with one proof per wallet, is a static file the site
 * serves: /claims/<chainId>-<collection lowercase>.json, shaped
 *   { "root": "0x…", "claims": { "<address>": ["0x…", …] } }
 * (addresses checksummed or lowercase). A file whose root is not the on-chain claimRoot is
 * ignored (and logged): a stale file must never offer a claim the contract would refuse.
 */
import { concat, encodeAbiParameters, keccak256, type Address, type Hex } from "viem";
import { collectionAbi } from "../abi.generated";
import type { Reader } from "./chain";

export const ZERO_ROOT = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;

export interface ClaimsFile {
  root: Hex;
  /** Lowercased address -> proof. */
  claims: Map<string, Hex[]>;
}

const HEX32 = /^0x[0-9a-fA-F]{64}$/;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

export const claimsPath = (chainId: number, collection: string) => `/claims/${chainId}-${collection.toLowerCase()}.json`;

/** Parses a claims file; null when it is malformed. */
export function parseClaims(raw: unknown): ClaimsFile | null {
  if (!raw || typeof raw !== "object") return null;
  const { root, claims } = raw as { root?: unknown; claims?: unknown };
  if (typeof root !== "string" || !HEX32.test(root) || !claims || typeof claims !== "object" || Array.isArray(claims)) return null;
  const out = new Map<string, Hex[]>();
  for (const [addr, proof] of Object.entries(claims as Record<string, unknown>)) {
    if (!ADDR.test(addr) || !Array.isArray(proof) || !proof.every((p) => typeof p === "string" && HEX32.test(p))) return null;
    out.set(addr.toLowerCase(), proof as Hex[]);
  }
  return { root: root.toLowerCase() as Hex, claims: out };
}

const fileCache = new Map<string, Promise<ClaimsFile | null>>();

/** The claims file of a collection, or null when there is none (404) or it is malformed. Cached per page load. */
export function loadClaimsFile(chainId: number, collection: string): Promise<ClaimsFile | null> {
  const path = claimsPath(chainId, collection);
  let p = fileCache.get(path);
  if (!p) {
    p = fetch(path, { cache: "no-cache" }).then(async (res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Could not load the claim list (HTTP ${res.status}).`);
      // A static host may answer a missing file with index.html (SPA fallback).
      if (!(res.headers.get("content-type") ?? "").includes("json")) return null;
      const parsed = parseClaims(await res.json().catch(() => null));
      if (!parsed) console.warn(`[claims] ${path} is malformed; free claims are hidden.`);
      return parsed;
    });
    fileCache.set(path, p);
    p.catch(() => fileCache.delete(path));
  }
  return p;
}

export async function readClaimRoot(r: Reader, collection: Address): Promise<Hex> {
  return (await r.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "claimRoot" }).catch(() => ZERO_ROOT)) as Hex;
}

export type ClaimState =
  | { kind: "none" }
  /** On the list (file root matches the chain). */
  | { kind: "eligible"; proof: Hex[]; claimed: boolean; count: number };

/**
 * Whether `wallet` can claim on `collection`: claimRoot set on chain, a claims file with the
 * same root, and the wallet in it (case-insensitive). `claimed` comes from the contract.
 */
export async function claimStateFor(r: Reader, collection: Address, claimRoot: Hex, wallet: Address | null): Promise<ClaimState> {
  if (!claimRoot || claimRoot.toLowerCase() === ZERO_ROOT || !wallet) return { kind: "none" };
  const file = await loadClaimsFile(r.chainId, collection);
  if (!file) return { kind: "none" };
  if (file.root !== claimRoot.toLowerCase()) {
    console.warn(`[claims] the claim list root ${file.root} does not match claimRoot ${claimRoot} on chain; free claims are hidden.`);
    return { kind: "none" };
  }
  const proof = file.claims.get(wallet.toLowerCase());
  if (!proof) return { kind: "none" };
  if (!verifyProof(claimRoot, wallet, proof)) {
    console.warn(`[claims] the proof of ${wallet} in the claim list does not match claimRoot; free claims are hidden.`);
    return { kind: "none" };
  }
  const claimed = (await r.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "claimed", args: [wallet] })) as boolean;
  return { kind: "eligible", proof, claimed, count: file.claims.size };
}

/** Number of wallets on a collection's claim list (null when no matching file). */
export async function claimCount(chainId: number, collection: string, claimRoot: Hex): Promise<number | null> {
  const file = await loadClaimsFile(chainId, collection).catch(() => null);
  if (!file || file.root !== claimRoot.toLowerCase()) return null;
  return file.claims.size;
}

/**
 * The leaf claimReserve checks for `wallet`: OpenZeppelin StandardMerkleTree over ["address"],
 * keccak256(bytes.concat(keccak256(abi.encode(wallet)))).
 */
export function claimLeaf(wallet: Address): Hex {
  return keccak256(keccak256(encodeAbiParameters([{ type: "address" }], [wallet.toLowerCase() as Address])));
}

/** MerkleProof.verify (sorted pairs), as the contract runs it. */
export function verifyProof(root: Hex, wallet: Address, proof: readonly Hex[]): boolean {
  let h = claimLeaf(wallet);
  for (const p of proof) h = BigInt(h) < BigInt(p) ? keccak256(concat([h, p])) : keccak256(concat([p, h]));
  return h.toLowerCase() === root.toLowerCase();
}

/** Wallets of a claim list whose proof does not lead to `root` (empty when the list is sound). */
export function badProofs(root: Hex, claims: Iterable<[string, readonly Hex[]]>): string[] {
  const bad: string[] = [];
  for (const [w, proof] of claims) if (!verifyProof(root, w as Address, proof)) bad.push(w);
  return bad;
}

/** Friendly text for the claim errors (also added to chain.ts error texts). */
export const CLAIM_ERRORS: Record<string, string> = {
  ClaimClosed: "The free mint is not open right now. You can still mint in the public phase.",
  AlreadyClaimed: "This wallet already minted its free Genesis.",
  BadProof: "This wallet is not on the free mint list (the proof was refused).",
  SoldOut: "All free-mint spots are taken.",
  MintClosed: "The free mint is not open yet.",
  NotSealed: "The collection is not sealed yet, so the free mint has not opened.",
  ReserveReleased: "The free mint has ended. You can still mint in the public phase.",
};

/**
 * How many wallets of the claim list have minted their free token: claimed(wallet) for every
 * wallet in the claims file, read together (one multicall). Exact, needs no event scan, and
 * works on any RPC. null when there is no claims file matching the on-chain root.
 */
export async function claimProgress(r: Reader, collection: Address, claimRoot: Hex): Promise<{ list: number; minted: number } | null> {
  if (!claimRoot || claimRoot.toLowerCase() === ZERO_ROOT) return null;
  const file = await loadClaimsFile(r.chainId, collection).catch(() => null);
  if (!file || file.root !== claimRoot.toLowerCase()) return null;
  const wallets = [...file.claims.keys()] as Address[];
  const flags = await Promise.all(
    wallets.map((w) => r.publicClient.readContract({ address: collection, abi: collectionAbi, functionName: "claimed", args: [w] }) as Promise<boolean>),
  );
  return { list: wallets.length, minted: flags.filter(Boolean).length };
}
