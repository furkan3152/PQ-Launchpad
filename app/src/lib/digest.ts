import { KeyPurpose, OpType, opDigest } from "@qwaddle/pq-signer";
import { fromHex } from "./keystore";

export { KeyPurpose, OpType, opDigest };

/** Mirrors QwaddleVault.popDigest(pub, cosigner). */
export function popDigestMessage(pub: Uint8Array, cosigner: string, chainId: number, vault: string): Uint8Array {
  const data = new Uint8Array(pub.length + 20);
  data.set(pub);
  data.set(fromHex(cosigner), pub.length);
  return opDigest({ chainId: BigInt(chainId), vault, accountId: 0n, keyEpoch: 0n, leaf: 0, opType: OpType.Open, opData: data });
}
