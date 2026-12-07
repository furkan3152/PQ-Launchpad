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
 */
import { getAddress } from "viem";
import { decryptSecret, encryptSecret, newSecret, toHex, type KeyFile } from "./keystore";
import { KeyPurpose, dropKey, loadKey } from "./pq";

/** Treasury is always the first account the vault creates (in its constructor). */
export const TREASURY_ACCOUNT_ID = "1";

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
}

export async function generateTreasuryKeys(
  chainId: number,
  vaultInput: string,
  password: string,
  onStep: (step: "main" | "recovery" | "encrypt" | "check") => void,
): Promise<TreasuryKeys> {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error("Enter a valid chain ID.");
  if (password.length < 10) throw new Error("Password must be at least 10 characters");
  const vault = getAddress(vaultInput);
  const main = newSecret();
  const recovery = newSecret();
  const names = [`treasury-main-${Date.now()}`, `treasury-recovery-${Date.now()}`] as const;
  try {
    onStep("main");
    const mainKey = await loadKey(names[0], main, KeyPurpose.Main, chainId, vault, 0);
    onStep("recovery");
    const recKey = await loadKey(names[1], recovery, KeyPurpose.Recovery, chainId, vault, 0);
    onStep("encrypt");
    const enc = await encryptSecret(main, password, { chainId, vault });
    const file: KeyFile = { ...enc, accountId: TREASURY_ACCOUNT_ID };
    // Decrypt once before handing the file out, so a file that cannot be opened is never the only copy.
    onStep("check");
    const back = await decryptSecret(file, password);
    const same = back.length === main.length && back.every((b, i) => b === main[i]);
    back.fill(0);
    if (!same) throw new Error("The key file did not decrypt to the same key. Nothing was saved; try again.");
    return { chainId, vault, mainPub: `0x${toHex(mainKey.pub)}`, recoveryPub: `0x${toHex(recKey.pub)}`, file, recovery };
  } catch (e) {
    recovery.fill(0);
    throw e;
  } finally {
    main.fill(0);
    await Promise.all(names.map((n) => dropKey(n).catch(() => null)));
  }
}
