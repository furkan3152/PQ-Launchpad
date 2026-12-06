/**
 * Deploys QwaddleFactory + QwaddleVault and writes the addresses for the app.
 *
 *   npx hardhat run scripts/deploy.ts --network <name>
 *
 * Treasury keys: set TREASURY_MAIN_PUB and TREASURY_RECOVERY_PUB (56-byte LMS public
 * keys, hex) generated offline with `npm run keygen -w packages/pq-signer`. Only on the
 * local dev chain (31337) are throwaway keys derived when they are missing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { getContractAddress, parseEther, toHex, type Hex } from "viem";
import { KeyPurpose, buildTree } from "@qwaddle/pq-signer";

const here = dirname(fileURLToPath(import.meta.url));

const { viem } = await network.connect();
const publicClient = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const chainId = BigInt(await publicClient.getChainId());

function env(name: string, fallback: string) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

let treasuryMain = process.env.TREASURY_MAIN_PUB as Hex | undefined;
let treasuryRecovery = process.env.TREASURY_RECOVERY_PUB as Hex | undefined;
if (!treasuryMain || !treasuryRecovery) {
  if (chainId !== 31337n) throw new Error("TREASURY_MAIN_PUB and TREASURY_RECOVERY_PUB are required off the dev chain");
  console.warn("DEV ONLY: deriving throwaway treasury keys from a fixed seed");
  const devMaster = new Uint8Array(32).fill(0x42);
  treasuryMain = toHex(buildTree(devMaster, KeyPurpose.Main, chainId, 0n).publicKey());
  treasuryRecovery = toHex(buildTree(devMaster, KeyPurpose.Recovery, chainId, 0n).publicKey());
}

const marketFeeBps = BigInt(env("MARKET_FEE_BPS", "100"));
const primaryFeeBps = BigInt(env("PRIMARY_FEE_BPS", "250"));
const accountCap = parseEther(env("ACCOUNT_CAP_ETH", "5"));
const tvlCap = parseEther(env("TVL_CAP_ETH", "100"));
const recoveryDelay = BigInt(env("RECOVERY_DELAY_SECONDS", String(3 * 86_400)));

const nonce = await publicClient.getTransactionCount({ address: deployer!.account.address });
const predicted = getContractAddress({ from: deployer!.account.address, nonce: BigInt(nonce + 1) });
const factory = await viem.deployContract("QwaddleFactory", [predicted]);
const vault = await viem.deployContract("QwaddleVault", [
  factory.address,
  marketFeeBps,
  primaryFeeBps,
  accountCap,
  tvlCap,
  recoveryDelay,
  deployer!.account.address,
  treasuryMain,
  treasuryRecovery,
]);
if (vault.address.toLowerCase() !== predicted.toLowerCase()) throw new Error("vault address mismatch");

if (chainId === 31337n) {
  // A demo collection owned by the treasury account so the local app has something to mint.
  await factory.write.createCollection([
    {
      name: "Qwaddle Genesis",
      symbol: "QWG",
      baseURI: "",
      maxSupply: 500n,
      price: parseEther("0.01"),
      maxPerWallet: 20n,
      startTime: 0n,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: 1n,
    },
  ]);
}

const out = {
  chainId: Number(chainId),
  vault: vault.address,
  factory: factory.address,
  deployBlock: Number(await publicClient.getBlockNumber()),
};
const file = join(here, "..", "..", "app", "public", "deployments", `${chainId}.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.log(out);
