/**
 * Treasury key setup, run in the owner's browser before a deployment.
 *
 * Mirrors packages/pq-signer/src/keygen.ts: two fresh 32-byte masters (main, recovery)
 * from crypto.getRandomValues, LMS trees for (purpose, chainId, vault, epoch 0), so the
 * public keys match what the vault's constructor stores for account 1. The trees are
 * built in the signer worker and dropped right after.
 *
 * The main master leaves this module only as a password-encrypted key file in the same
 * format account creation saves (keystore.ts), bound to account 1 of that vault, so the
 * Vault page's "Import key file" unlocks it after the deployment. The recovery master is
 * returned as raw bytes for the one-time recovery code display; the caller zeroes it.
 *
 * Hand-off: while the main key is loaded it signs ONE operation for account 1 with leaf 0:
 * SetCosigner(owner wallet), key epoch 0, with a deadline. The deployer is cosigner of
 * account 1 at first (it has to create Genesis); deploy.ts submits this signature after
 * Genesis is sealed, and the owner accepts with acceptCosigner(1). The signature is public:
 * it only lets the current cosigner propose that exact wallet before the deadline. Leaf 0 is
 * recorded as used in the key file, so the app never signs with it again.
 */
import { getAddress, isAddress, zeroAddress } from "viem";
import { treasuryHandoffDigest, verifyTreasuryHandoff } from "@qwaddle/pq-signer";
import { decryptSecret, encryptSecret, newSecret, toHex, type KeyFile } from "./keystore";
import { KeyPurpose, dropKey, loadKey, signTreasuryHandoff } from "./pq";

/** Treasury is always the first account the vault creates (in its constructor). */
export const TREASURY_ACCOUNT_ID = "1";
/** Hand-off deadline choices (days). The deploy script refuses less than 2 hours left. */
export const HANDOFF_DAYS_DEFAULT = 7;
export const HANDOFF_DAYS_MAX = 30;

/** Public part of the hand-off: the deploy script's TREASURY_HANDOFF_* values. */
export interface TreasuryHandoffOut {
  /** Checksummed owner wallet proposed as cosigner of account 1. */
  cosigner: string;
  /** Unix seconds. */
  deadline: number;
  /** 0x-hex LMS signature (leaf 0). */
  sig: string;
}

export interface TreasuryKeys {
  chainId: number;
  /** Checksummed vault address the keys are bound to. */
  vault: string;
  /** 0x-hex of the 56-byte LMS public keys, the deploy script's TREASURY_MAIN_PUB / TREASURY_RECOVERY_PUB. */
  mainPub: string;
  recoveryPub: string;
  /** Encrypted main master, bound to account 1. */
  file: KeyFile;
  /** Raw recovery master. Show once as a recovery code, then zero it. */
  recovery: Uint8Array;
  handoff: TreasuryHandoffOut;
}

/** The small public JSON for the operator (scripts/treasury-handoff.ts parses it). */
export function handoffJson(k: { chainId: number; vault: string; mainPub: string; recoveryPub: string; handoff: TreasuryHandoffOut }) {
  return JSON.stringify(
    {
      kind: "qwaddle-treasury-handoff",
      v: 1,
      chainId: k.chainId,
      vault: k.vault,
      mainPub: k.mainPub,
      recoveryPub: k.recoveryPub,
      cosigner: k.handoff.cosigner,
      deadline: k.handoff.deadline,
      sig: k.handoff.sig,
    },
    null,
    2,
  );
}

export async function generateTreasuryKeys(
  chainId: number,
  vaultInput: string,
  password: string,
  owner: { wallet: string; days: number },
  onStep: (step: "main" | "recovery" | "handoff" | "encrypt" | "check") => void,
): Promise<TreasuryKeys> {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error("Enter a valid chain ID.");
  if (password.length < 10) throw new Error("Password must be at least 10 characters");
  const vault = getAddress(vaultInput);
  if (!isAddress(owner.wallet) || owner.wallet.toLowerCase() === zeroAddress) throw new Error("Enter the owner wallet address.");
  const cosigner = getAddress(owner.wallet);
  if (cosigner === vault) throw new Error("The owner wallet cannot be the vault address.");
  if (!Number.isInteger(owner.days) || owner.days < 1 || owner.days > HANDOFF_DAYS_MAX) throw new Error(`Pick 1 to ${HANDOFF_DAYS_MAX} days.`);
  const deadline = Math.floor(Date.now() / 1000) + owner.days * 86_400;
  const main = newSecret();
  const recovery = newSecret();
  const names = [`treasury-main-${Date.now()}`, `treasury-recovery-${Date.now()}`] as const;
  try {
    onStep("main");
    const mainKey = await loadKey(names[0], main, KeyPurpose.Main, chainId, vault, 0);
    onStep("recovery");
    const recKey = await loadKey(names[1], recovery, KeyPurpose.Recovery, chainId, vault, 0);
    onStep("handoff");
    const ctx = { chainId: BigInt(chainId), vault, cosigner, deadline: BigInt(deadline) };
    const digest = treasuryHandoffDigest(ctx);
    const sig = await signTreasuryHandoff(mainKey, digest);
    if (!verifyTreasuryHandoff(mainKey.pub, ctx, sig)) throw new Error("The hand-off signature did not verify. Nothing was saved; try again.");
    onStep("encrypt");
    const enc = await encryptSecret(main, password, { chainId, vault });
    // Leaf 0 signed the hand-off: the file says so, so the app starts past it after import.
    const file: KeyFile = { ...enc, accountId: TREASURY_ACCOUNT_ID, leaves: { [mainKey.keyId]: 0 }, pops: { [mainKey.keyId]: toHex(digest) } };
    // Decrypt once before handing the file out, so a file that cannot be opened is never the only copy.
    onStep("check");
    const back = await decryptSecret(file, password);
    const same = back.length === main.length && back.every((b, i) => b === main[i]);
    back.fill(0);
    if (!same) throw new Error("The key file did not decrypt to the same key. Nothing was saved; try again.");
    return {
      chainId,
      vault,
      mainPub: `0x${toHex(mainKey.pub)}`,
      recoveryPub: `0x${toHex(recKey.pub)}`,
      file,
      recovery,
      handoff: { cosigner, deadline, sig: `0x${toHex(sig)}` },
    };
  } catch (e) {
    recovery.fill(0);
    throw e;
  } finally {
    main.fill(0);
    await Promise.all(names.map((n) => dropKey(n).catch(() => null)));
  }
}
