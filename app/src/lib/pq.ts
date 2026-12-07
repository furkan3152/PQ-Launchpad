import { KeyPurpose, keyPopMessage, opDigest, openPopMessage, type OpType } from "./digest";
import { checkPopDigest, claimLeaf, toHex } from "./keystore";

const worker = new Worker(new URL("./signer.worker.ts", import.meta.url), { type: "module" });
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
  const p = pending.get(e.data.id);
  if (!p) return;
  pending.delete(e.data.id);
  if (e.data.ok) p.resolve(e.data.result);
  else p.reject(new Error(e.data.error));
};

function call<T>(msg: Record<string, unknown>): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker.postMessage({ ...msg, id });
  });
}

/** A loaded LMS key held by the worker. */
export interface PqKey {
  name: string;
  pub: Uint8Array;
  /** Hex of the 16-byte LMS identifier I. */
  keyId: string;
}

/** Builds the tree for (`master`, `purpose`, chain, vault, `epoch`) in the worker. */
export async function loadKey(
  name: string,
  master: Uint8Array,
  purpose: KeyPurpose,
  chainId: number,
  vault: string,
  epoch: number,
): Promise<PqKey> {
  // The worker zeroes its copy; keep the caller's buffer intact.
  const pub = await call<Uint8Array>({
    op: "build",
    name,
    master: master.slice(),
    purpose,
    chainId: String(chainId),
    vault,
    epoch: String(epoch),
  });
  return { name, pub, keyId: toHex(pub.subarray(8, 24)) };
}

/** Drops one key, or every key except those named in `keep`. */
export function dropKey(name?: string, keep: string[] = []) {
  return call<null>({ op: "drop", name, keep });
}

/** Records the leaf as used BEFORE the signature exists, then signs. Leaf 0 is reserved for proofs. */
async function signLeaf(key: PqKey, leaf: number, digest: Uint8Array): Promise<Uint8Array> {
  if (leaf === 0) checkPopDigest(key.keyId, toHex(digest));
  else claimLeaf(key.keyId, leaf);
  return call<Uint8Array>({ op: "sign", name: key.name, leaf, digest });
}

export function signOp(
  key: PqKey,
  ctx: {
    chainId: number;
    vault: string;
    accountId: bigint;
    keyEpoch: number;
    leaf: number;
    opType: OpType;
    deadline: bigint;
    opData: Uint8Array;
  },
) {
  if (ctx.leaf === 0) throw new Error("one-time key #0 is reserved for the proof of possession");
  return signLeaf(key, ctx.leaf, opDigest({ ...ctx, chainId: BigInt(ctx.chainId), keyEpoch: BigInt(ctx.keyEpoch) }));
}

/**
 * Leaf-0 proofs for openAccount: the main and the recovery key both sign
 * openPopDigest(main, recovery, cosigner). A key's leaf 0 signs only one such message;
 * opening the same key with another recovery key or wallet is refused.
 */
export async function signOpenPops(main: PqKey, recovery: PqKey, chainId: number, vault: string, cosigner: string) {
  const digest = openPopMessage(main.pub, recovery.pub, cosigner, chainId, vault);
  return [await signLeaf(main, 0, digest), await signLeaf(recovery, 0, digest)] as const;
}

/**
 * Leaf-0 signature of the treasury hand-off: SetCosigner(owner wallet) for account 1, epoch
 * 0 (see treasuryHandoffDigest in @qwaddle/pq-signer). The treasury main key needs no
 * proof of possession (the vault constructor adds it), so its leaf 0 is free for this one
 * operation. Recorded like a proof: leaf 0 of this key never signs another message here.
 */
export function signTreasuryHandoff(key: PqKey, digest: Uint8Array) {
  return signLeaf(key, 0, digest);
}

/** Leaf-0 proof for a key added to `accountId` by `opType` (RotateKey, StartRecovery, RotateRecovery). */
export function signKeyPop(key: PqKey, accountId: bigint, opType: OpType, chainId: number, vault: string) {
  return signLeaf(key, 0, keyPopMessage(key.pub, accountId, opType, chainId, vault));
}

export { KeyPurpose };
