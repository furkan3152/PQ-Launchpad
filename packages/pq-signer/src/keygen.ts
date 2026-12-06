/**
 * Offline key generation for operator accounts (e.g. the treasury).
 *
 *   node dist/keygen.js <chainId>
 *
 * Prints two fresh 32-byte master secrets (main, recovery) and their LMS public keys.
 * Store each secret offline and separately; only the public keys go into deployment.
 */
import { randomBytes } from "node:crypto";
import { KeyPurpose, buildTree } from "./qwaddle.js";

if (!process.argv[2]) {
  console.error("usage: node dist/keygen.js <chainId>");
  process.exit(1);
}
const chainId = BigInt(process.argv[2]);
const hex = (b: Uint8Array) => "0x" + Buffer.from(b).toString("hex");
const main = new Uint8Array(randomBytes(32));
const recovery = new Uint8Array(randomBytes(32));
console.log(
  JSON.stringify(
    {
      chainId: chainId.toString(),
      mainSecret: hex(main),
      recoverySecret: hex(recovery),
      TREASURY_MAIN_PUB: hex(buildTree(main, KeyPurpose.Main, chainId, 0n).publicKey()),
      TREASURY_RECOVERY_PUB: hex(buildTree(recovery, KeyPurpose.Recovery, chainId, 0n).publicKey()),
    },
    null,
    2,
  ),
);
