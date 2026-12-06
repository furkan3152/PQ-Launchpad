/**
 * Deploys QwaddleFactory + QwaddleVault and writes the addresses for the app.
 *
 *   npx hardhat run scripts/deploy.ts --network <name>
 *
 * Treasury keys: set TREASURY_MAIN_PUB and TREASURY_RECOVERY_PUB (56-byte LMS public
 * keys, hex) and TREASURY_VAULT, all from the output of
 * `npm run keygen -w packages/pq-signer -- <chainId> <vaultAddress>` run offline. Keys
 * are derived per vault address, so run this script once without them: it stops and
 * prints the address the vault will get. TREASURY_VAULT must match that address when
 * the vault is deployed, otherwise the script stops. Only on the local dev chain (31337)
 * are throwaway keys derived when they are missing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

const nonce = await publicClient.getTransactionCount({ address: deployer!.account.address });
const predicted = getContractAddress({ from: deployer!.account.address, nonce: BigInt(nonce + 2) });

let treasuryMain = process.env.TREASURY_MAIN_PUB as Hex | undefined;
let treasuryRecovery = process.env.TREASURY_RECOVERY_PUB as Hex | undefined;
if (!treasuryMain || !treasuryRecovery) {
  if (chainId !== 31337n) {
    throw new Error(
      `TREASURY_MAIN_PUB, TREASURY_RECOVERY_PUB and TREASURY_VAULT are required off the dev chain. ` +
        `The vault will be deployed at ${predicted}; generate the keys offline with ` +
        `npm run keygen -w packages/pq-signer -- ${chainId} ${predicted}`,
    );
  }
  console.warn("DEV ONLY: deriving throwaway treasury keys from a fixed seed");
  const devMaster = new Uint8Array(32).fill(0x42);
  treasuryMain = toHex(buildTree(devMaster, KeyPurpose.Main, chainId, predicted, 0n).publicKey());
  treasuryRecovery = toHex(buildTree(devMaster, KeyPurpose.Recovery, chainId, predicted, 0n).publicKey());
} else if ((process.env.TREASURY_VAULT ?? "").toLowerCase() !== predicted.toLowerCase()) {
  throw new Error(
    `TREASURY_VAULT (${process.env.TREASURY_VAULT ?? "unset"}) is not the address this deployment will use (${predicted}). ` +
      `Treasury keys are derived per vault; generate them for ${predicted}.`,
  );
}

const marketFeeBps = BigInt(env("MARKET_FEE_BPS", "100"));
const primaryFeeBps = BigInt(env("PRIMARY_FEE_BPS", "250"));
const accountCap = parseEther(env("ACCOUNT_CAP_ETH", "5"));
const tvlCap = parseEther(env("TVL_CAP_ETH", "100"));
const recoveryDelay = BigInt(env("RECOVERY_DELAY_SECONDS", String(3 * 86_400)));

const renderer = await viem.deployContract("QwaddleRenderer");
const factory = await viem.deployContract("QwaddleFactory", [predicted, renderer.address]);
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

if (chainId === 31337n || process.env.DEPLOY_GENESIS === "1") {
  // Qwaddle Genesis: the house collection, created by the treasury account in on-chain
  // trait mode from brand/genesis/traits.json, then sealed so the traits can never change.
  const genesis = JSON.parse(readFileSync(join(here, "..", "..", "brand", "genesis", "traits.json"), "utf8")) as {
    name: string;
    symbol: string;
    description: string;
    palette: string[];
    categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
  };
  const hash = await factory.write.createCollection([
    {
      name: genesis.name,
      symbol: genesis.symbol,
      description: genesis.description,
      baseURI: "",
      maxSupply: BigInt(env("GENESIS_SUPPLY", "3333")),
      price: parseEther(env("GENESIS_PRICE_ETH", "0.01")),
      maxPerWallet: BigInt(env("GENESIS_PER_WALLET", "3")),
      startTime: 0n,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: 1n,
    },
  ]);
  await publicClient.waitForTransactionReceipt({ hash });
  const [address] = await factory.read.collections([(await factory.read.collectionCount()) - 1n, 1n]);
  const col = await viem.getContractAt("QwaddleCollection", address!);
  const send = async (p: Promise<Hex>) => publicClient.waitForTransactionReceipt({ hash: await p });
  await send(col.write.setPalette([("0x" + genesis.palette.map((h) => h.slice(1)).join("")) as Hex]));
  for (const [c, cat] of genesis.categories.entries()) {
    await send(col.write.addCategory([cat.name]));
    for (let i = 0; i < cat.traits.length; i += 6) {
      const batch = cat.traits.slice(i, i + 6);
      await send(
        col.write.addTraits([
          BigInt(c),
          batch.map((t) => t.name),
          batch.map((t) => t.weight),
          batch.map((t) => ("0x" + t.rle.replace(/^0x/, "")) as Hex),
        ]),
      );
    }
  }
  await send(col.write.seal());
  console.log(`Genesis collection ${address} sealed with ${genesis.categories.length} trait categories`);
}

// Launching starts closed: only the deployer (the team) and creators it allowlists can
// launch, so Genesis mints first. Open it later from the app's admin page, or here with
// OPEN_LAUNCHES=1 (irreversible).
if (process.env.OPEN_LAUNCHES === "1") {
  await publicClient.waitForTransactionReceipt({ hash: await factory.write.openLaunches() });
  console.log("Launches opened to everyone");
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
