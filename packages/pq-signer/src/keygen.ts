/**
 * Offline key generation for operator accounts (e.g. the treasury).
 *
 *   node dist/keygen.js <chainId> <vaultAddress>
 *
 * Prints two fresh 32-byte master secrets (main, recovery) and their LMS public keys for
 * the vault at <vaultAddress> (deploy.ts prints the address it will deploy to). Keys are
 * derived per vault address, so the same secrets give a different tree in every
 * deployment and a leaf is never shared between two vaults. Store each secret offline
 * and separately; only the public keys go into deployment.
 */
import { randomBytes } from "node:crypto";
import { KeyPurpose, buildTree } from "./qwaddle.js";

const [chainArg, vault] = process.argv.slice(2);
if (!chainArg || !vault || !/^0x[0-9a-fA-F]{40}$/.test(vault)) {
  console.error("usage: node dist/keygen.js <chainId> <vaultAddress>");
  process.exit(1);
}
const chainId = BigInt(chainArg);
const hex = (b: Uint8Array) => "0x" + Buffer.from(b).toString("hex");
const main = new Uint8Array(randomBytes(32));
const recovery = new Uint8Array(randomBytes(32));
console.log(
  JSON.stringify(
    {
      chainId: chainId.toString(),
      vault: vault.toLowerCase(),
      mainSecret: hex(main),
      recoverySecret: hex(recovery),
      TREASURY_MAIN_PUB: hex(buildTree(main, KeyPurpose.Main, chainId, vault, 0n).publicKey()),
      TREASURY_RECOVERY_PUB: hex(buildTree(recovery, KeyPurpose.Recovery, chainId, vault, 0n).publicKey()),
    },
    null,
    2,
  ),
);
