import { KeyPurpose, opDigest, popDigestMessage, type OpType } from "./digest";
import { markLeafUsed, toHex } from "./keystore";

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

export async function loadKey(name: string, master: Uint8Array, purpose: KeyPurpose, chainId: number, epoch: number): Promise<PqKey> {
  // The worker zeroes its copy; keep the caller's buffer intact.
  const pub = await call<Uint8Array>({
    op: "build",
    name,
    master: master.slice(),
    purpose,
    chainId: String(chainId),
    epoch: String(epoch),
  });
  return { name, pub, keyId: toHex(pub.subarray(8, 24)) };
}

export function dropKey(name?: string) {
  return call<null>({ op: "drop", name });
}

/** Records the leaf as used BEFORE the signature exists, then signs. */
async function signLeaf(key: PqKey, leaf: number, digest: Uint8Array): Promise<Uint8Array> {
  markLeafUsed(key.keyId, leaf);
  return call<Uint8Array>({ op: "sign", name: key.name, leaf, digest });
}

export function signOp(
  key: PqKey,
  ctx: { chainId: number; vault: string; accountId: bigint; keyEpoch: number; leaf: number; opType: OpType; opData: Uint8Array },
) {
  return signLeaf(
    key,
    ctx.leaf,
    opDigest({ ...ctx, chainId: BigInt(ctx.chainId), keyEpoch: BigInt(ctx.keyEpoch) }),
  );
}

/** Proof of possession: leaf 0 over popDigest(pub, cosigner). Deterministic, so resending is safe. */
export function signPop(key: PqKey, chainId: number, vault: string, cosigner: string) {
  return signLeaf(key, 0, popDigestMessage(key.pub, cosigner, chainId, vault));
}

export { KeyPurpose };
