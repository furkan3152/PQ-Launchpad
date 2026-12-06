import { KeyPurpose, OpType, keyPopDigest, openPopDigest, opDigest } from "@qwaddle/pq-signer";

export { KeyPurpose, OpType, opDigest };

/** Mirrors QwaddleVault.openPopDigest(mainPub, recoveryPub, cosigner): both keys sign it with leaf 0. */
export function openPopMessage(mainPub: Uint8Array, recoveryPub: Uint8Array, cosigner: string, chainId: number, vault: string): Uint8Array {
  return openPopDigest({ chainId: BigInt(chainId), vault, mainPub, recoveryPub, cosigner });
}

/** Mirrors QwaddleVault.keyPopDigest(accountId, opType, pub): a key added to an account signs it with leaf 0. */
export function keyPopMessage(pub: Uint8Array, accountId: bigint, opType: OpType, chainId: number, vault: string): Uint8Array {
  return keyPopDigest({ chainId: BigInt(chainId), vault, accountId, opType, pub });
}
