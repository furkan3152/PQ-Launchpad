/**
 * DEV ONLY. Seeds the local hardhat chain (chainId 31337) with partner projects so the
 * app shows real launchpad and marketplace data next to the official Qwaddle Genesis.
 * Refuses to run on any other chain. Never use these keys or this script anywhere else.
 *
 *   npx hardhat node                       # terminal 1
 *   npm run deploy:local -w contracts      # terminal 2, writes app/public/deployments/31337.json
 *   npm run seed:dev -w contracts
 *
 * What it does, as real transactions:
 * - the factory admin (dev wallet 0) allowlists dev wallets 7, 8 and 9 as creators
 *   (skipped if launches are already open); E2E wallets 1-6 are left untouched
 * - the launch cost (burn-to-launch) is set to 0 for these three launches, then restored
 * - each of wallets 7-9 opens a vault account with throwaway LMS keys derived from a
 *   fixed seed, with the usual leaf-0 proofs of possession
 * - three partner collections from brand/dev-seed/*.json are created in on-chain trait
 *   mode, their traits uploaded and sealed:
 *     Polar Relics   (wallet 7)  minted out
 *     Southern Skies (wallet 8)  still minting
 *     Krill Club     (wallet 9)  mint starts in 3 days ("Soon")
 * - tokens are minted from the other dev wallets, a few are listed through LMS-signed
 *   vault ops, a couple are bought and one listing is cancelled, so floor, volume and
 *   activity come from real events.
 *
 * The throwaway account keys live only in this process, so these accounts cannot be
 * operated from the app. Run it once per fresh chain; a second run exits early.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { encodeAbiParameters, formatEther, hexToBytes, parseEther, parseEventLogs, toHex, type Hex } from "viem";
import { KeyPurpose, OpType, buildTree, openPopDigest, opDigest, type LmsPrivateKey } from "@qwaddle/pq-signer";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

const { viem } = await network.connect();
const publicClient = await viem.getPublicClient();
const chainId = BigInt(await publicClient.getChainId());
if (chainId !== 31337n) throw new Error(`seed-dev is for the local dev chain only (got chainId ${chainId})`);

const wallets = await viem.getWalletClients();
if (wallets.length < 10) throw new Error("expected the 20 default hardhat dev accounts");
const admin = wallets[0]!;

const dep = JSON.parse(readFileSync(join(root, "app", "public", "deployments", "31337.json"), "utf8")) as {
  vault: Hex;
  factory: Hex;
};
if ((await publicClient.getCode({ address: dep.factory })) === undefined) {
  throw new Error("no factory at the address in app/public/deployments/31337.json: run deploy:local first");
}
const factory = await viem.getContractAt("QwaddleFactory", dep.factory);
const vault = await viem.getContractAt("QwaddleVault", dep.vault);

const send = async (p: Promise<Hex>) => {
  const r = await publicClient.waitForTransactionReceipt({ hash: await p });
  if (r.status !== "success") throw new Error(`transaction ${r.transactionHash} reverted`);
  return r;
};

// ------------------------------------------------------------------ accounts

type Seeded = { index: number; w: (typeof wallets)[number]; id: bigint; main: LmsPrivateKey };

function sign(k: LmsPrivateKey, accountId: bigint, keyEpoch: bigint, leaf: number, opType: OpType, opData: Hex, deadline: bigint): Hex {
  const digest = opDigest({ chainId, vault: dep.vault, accountId, keyEpoch, leaf, opType, deadline, opData: hexToBytes(opData) });
  return toHex(k.sign(leaf, digest));
}

/** Leaf-0 proof by `k` that it opens an account with `main`, `recovery` and `cosigner`. */
function pop(k: LmsPrivateKey, main: LmsPrivateKey, recovery: LmsPrivateKey, cosigner: Hex): Hex {
  const digest = openPopDigest({ chainId, vault: dep.vault, mainPub: main.publicKey(), recoveryPub: recovery.publicKey(), cosigner });
  return toHex(k.sign(0, digest));
}

async function openAccount(index: number): Promise<Seeded> {
  const w = wallets[index]!;
  // Throwaway dev keys from a fixed per-wallet seed (deploy.ts uses 0x42 for the treasury).
  const master = new Uint8Array(32).fill(0x50 + index);
  const main = buildTree(master, KeyPurpose.Main, chainId, dep.vault, 0n);
  const recovery = buildTree(master, KeyPurpose.Recovery, chainId, dep.vault, 0n);
  await send(
    vault.write.openAccount(
      [toHex(main.publicKey()), toHex(recovery.publicKey()), pop(main, main, recovery, w.account.address), pop(recovery, main, recovery, w.account.address)],
      { account: w.account },
    ),
  );
  const ids = await vault.read.accountsOf([w.account.address]);
  const id = ids[ids.length - 1]!;
  console.log(`  wallet ${index} ${w.account.address} -> account #${id}`);
  return { index, w, id, main };
}

/** Signs `opType(opData)` with the account's next leaf and sends execute() from its cosigner. */
async function exec(a: Seeded, opType: OpType, opData: Hex) {
  const acc = await vault.read.getAccount([a.id]);
  const deadline = (await publicClient.getBlock()).timestamp + 1800n;
  const sig = sign(a.main, a.id, BigInt(acc.keyEpoch), acc.nextLeaf, opType, opData, deadline);
  const r = await send(vault.write.execute([a.id, opType, opData, deadline, sig], { account: a.w.account }));
  const failed = parseEventLogs({ abi: vault.abi, eventName: "OpFailed", logs: r.logs });
  if (failed.length) throw new Error(`op ${opType} failed inside the vault: ${failed[0]!.args.reason}`);
  return r;
}

const listData = (collection: Hex, tokenId: bigint, price: bigint) =>
  encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "uint256" }], [collection, tokenId, price]);

// --------------------------------------------------------------- collections

type Traits = {
  name: string;
  symbol: string;
  description: string;
  palette: string[];
  categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
};

async function launch(
  creator: Seeded,
  slug: string,
  cfg: { maxSupply: bigint; price: bigint; maxPerWallet: bigint; startTime: bigint; royaltyBps: number },
) {
  const t = JSON.parse(readFileSync(join(root, "brand", "dev-seed", `${slug}.json`), "utf8")) as Traits;
  const as = { account: creator.w.account };
  await send(
    factory.write.createCollection(
      [
        {
          name: t.name,
          symbol: t.symbol,
          description: t.description,
          baseURI: "",
          maxSupply: cfg.maxSupply,
          price: cfg.price,
          maxPerWallet: cfg.maxPerWallet,
          startTime: cfg.startTime,
          endTime: 0n,
          royaltyBps: cfg.royaltyBps,
          creatorAccountId: creator.id,
        },
      ],
      as,
    ),
  );
  const [address] = await factory.read.collections([(await factory.read.collectionCount()) - 1n, 1n]);
  const col = await viem.getContractAt("QwaddleCollection", address!);
  await send(col.write.setPalette([("0x" + t.palette.map((h) => h.slice(1)).join("")) as Hex], as));
  for (const [c, cat] of t.categories.entries()) {
    await send(col.write.addCategory([cat.name], as));
    for (let i = 0; i < cat.traits.length; i += 6) {
      const batch = cat.traits.slice(i, i + 6);
      await send(
        col.write.addTraits(
          [BigInt(c), batch.map((x) => x.name), batch.map((x) => x.weight), batch.map((x) => ("0x" + x.rle) as Hex)],
          as,
        ),
      );
    }
  }
  await send(col.write.seal(as));
  console.log(`  ${t.name} ${address} by account #${creator.id}, ${t.categories.length} trait layers sealed`);
  return col;
}

type Collection = Awaited<ReturnType<typeof launch>>;

async function mint(col: Collection, buyer: Seeded, quantity: bigint) {
  const price = await col.read.price();
  await send(col.write.mint([quantity, buyer.id], { account: buyer.w.account, value: price * quantity }));
}

async function list(seller: Seeded, col: Collection, tokenId: bigint, eth: string) {
  await exec(seller, OpType.List, listData(col.address, tokenId, parseEther(eth)));
  return vault.read.listingCount();
}

async function buy(buyer: Seeded, listingId: bigint) {
  const l = await vault.read.getListing([listingId]);
  await send(vault.write.buy([listingId, buyer.id], { account: buyer.w.account, value: l.price }));
}

// ---------------------------------------------------------------------- run

if (((await factory.read.admin()) as Hex).toLowerCase() !== admin.account.address.toLowerCase()) {
  throw new Error("dev wallet 0 is not the factory admin; was the stack deployed with deploy:local?");
}
if ((await vault.read.accountsOf([wallets[7]!.account.address])).length > 0) {
  console.log("Dev wallet 7 already has a vault account: this chain is already seeded. Nothing to do.");
  process.exit(0);
}

console.log("Allowlisting partner creators");
const DEV = [7, 8, 9];
if (await factory.read.launchesOpen()) {
  console.log("  launches are already open, no allowlist needed");
} else {
  for (const i of DEV) await send(factory.write.setCreatorAllowed([wallets[i]!.account.address, true], { account: admin.account }));
  console.log(`  wallets ${DEV.join(", ")} can launch (use a wallet outside this list to test the launch gate)`);
}

console.log("Opening vault accounts (building LMS trees, takes a moment)");
const [w7, w8, w9] = [await openAccount(7), await openAccount(8), await openAccount(9)];

console.log("Launching partner collections");
// Burn-to-launch: the seed creators have no Genesis to burn, so the admin sets the launch
// cost to 0 for these launches and puts it back afterwards (real transactions, dev chain only).
const burnCost = await vault.read.launchBurnCost();
if (burnCost !== 0n) await send(vault.write.setLaunchBurnCost([0n], { account: admin.account }));
const now = (await publicClient.getBlock()).timestamp;
const relics = await launch(w7, "polar-relics", {
  maxSupply: 24n,
  price: parseEther("0.004"),
  maxPerWallet: 10n,
  startTime: 0n,
  royaltyBps: 500,
});
const skies = await launch(w8, "southern-skies", {
  maxSupply: 256n,
  price: parseEther("0.006"),
  maxPerWallet: 12n,
  startTime: 0n,
  royaltyBps: 400,
});
await launch(w9, "krill-club", {
  maxSupply: 512n,
  price: parseEther("0.003"),
  maxPerWallet: 10n,
  startTime: now + 3n * 86_400n,
  royaltyBps: 300,
});
if (burnCost !== 0n) await send(vault.write.setLaunchBurnCost([burnCost], { account: admin.account }));

console.log("Minting");
// Polar Relics sells out: #1-10 to wallet 8, #11-20 to wallet 9, #21-24 to wallet 7.
await mint(relics, w8, 10n);
await mint(relics, w9, 10n);
await mint(relics, w7, 4n);
// Southern Skies keeps minting: #1-3 to wallet 7, #4-8 to wallet 9, #9-10 to wallet 8.
await mint(skies, w7, 3n);
await mint(skies, w9, 5n);
await mint(skies, w8, 2n);
console.log(`  Polar Relics ${await relics.read.totalMinted()}/24, Southern Skies ${await skies.read.totalMinted()}/256`);

console.log("Listing, buying and cancelling through the vault");
await list(w8, relics, 2n, "0.012");
const r5 = await list(w8, relics, 5n, "0.015");
const r7 = await list(w8, relics, 7n, "0.02");
const r12 = await list(w9, relics, 12n, "0.009");
await list(w9, relics, 15n, "0.011");
await list(w9, relics, 18n, "0.025");
await list(w7, relics, 22n, "0.03");
const s4 = await list(w9, skies, 4n, "0.01");
await list(w9, skies, 6n, "0.014");
await list(w7, skies, 2n, "0.012");

await buy(w7, r12); // Polar Relics #12 -> wallet 7
await buy(w9, r5); // Polar Relics #5 -> wallet 9
await buy(w8, s4); // Southern Skies #4 -> wallet 8
await list(w9, relics, 5n, "0.019"); // resold at a higher ask
await exec(w8, OpType.Cancel, encodeAbiParameters([{ type: "uint256" }], [r7]));

const valid: string[] = [];
for (let id = 1n; id <= (await vault.read.listingCount()); id++) {
  if (await vault.read.isListingValid([id])) {
    const l = await vault.read.getListing([id]);
    valid.push(`#${id} ${l.collection.slice(0, 8)} token ${l.tokenId} ${formatEther(l.price)} ETH`);
  }
}
console.log(`  ${valid.length} active listings:\n    ${valid.join("\n    ")}`);
console.log("Dev seed done: Polar Relics (minted out), Southern Skies (minting), Krill Club (soon).");
