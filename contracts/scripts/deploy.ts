/**
 * Deploys QwaddleRenderer + QwaddleFactory + QwaddleVault (and optionally the Genesis
 * collection) and writes the addresses for the app to app/public/deployments/<chainId>.json.
 *
 *   npx hardhat run scripts/deploy.ts --network <hardhat|localhost|robinhoodTestnet|robinhoodMainnet>
 *
 * Treasury keys: set TREASURY_MAIN_PUB and TREASURY_RECOVERY_PUB (56-byte LMS public
 * keys, hex) and TREASURY_VAULT. Keys are derived per chain and vault address, so first
 * run with PREDICT_ONLY=1: it prints the address the vault will get for the deployer's
 * current nonce and exits without sending anything. Generate the keys for that address
 * (in the owner's browser, or `npm run keygen -w packages/pq-signer -- <chainId> <vault>`),
 * then run again with them. TREASURY_VAULT must match the predicted address, otherwise the
 * script stops. Any transaction from the deployer in between changes the address. Only on
 * the local dev chain (31337) are throwaway keys derived when they are missing.
 * TREASURY_CHAIN_ID is required off the dev chain and must equal the chain the RPC reports:
 * the public keys alone do not show which chain they were made for.
 *
 * Env:
 *   PROTOCOL_PAYOUT        wallet that receives the primary fee and the market fee, sent directly
 *                          in each mint and sale (the vault holds no revenue). Required off the
 *                          dev chain (the owner's normal wallet on mainnet); defaults to the
 *                          deployer on 31337. Changeable later only by the factory admin through
 *                          the 48 h timelock (proposeProtocolPayout / executeProtocolPayout).
 *                          On mainnet it must equal the hand-off wallet unless PAYOUT_DIFFERS_OK=1.
 *   GENESIS_PAYOUT         wallet that receives Genesis mint revenue and royalties (default:
 *                          PROTOCOL_PAYOUT). Set with vault.setCollectionPayout right after Genesis
 *                          is created, while the deployer is still cosigner of account 1. Account 1
 *                          stays the house vault account that owns Genesis; it receives no revenue.
 *                          GENESIS_RESUME / FINISH use the same default (else the factory's
 *                          protocolPayout on-chain). Before the hand-off the script checks
 *                          vault.collectionPayout(genesis) on-chain and stops if it is not this
 *                          wallet, or (off the dev chain) if it is the deployer key, unless
 *                          GENESIS_PAYOUT_DEPLOYER_OK=1.
 *   TREASURY_COSIGNER      cosigner wallet of treasury account 1. Defaults to the deployer
 *                          on 31337/46630 only; required on any other chain.
 *   MARKET_FEE_BPS (100), PRIMARY_FEE_BPS (250), ACCOUNT_CAP_ETH (5), TVL_CAP_ETH (100),
 *   RECOVERY_DELAY_SECONDS (3 days)
 *   DEPLOY_GENESIS=1       create and seal the Genesis collection (always on 31337).
 *                          GENESIS_PRICE_ETH is required off the dev chain (see
 *                          scripts/genesis-price.ts; Dec 18 plan: 0.00048, shown in the app as
 *                          "Free mint · 0.00048 ETH platform fee per NFT" (~0.70 USD), but on
 *                          chain it is simply the mint price, paid in every GTD and public mint
 *                          and paid out like any mint price: primary fee to PROTOCOL_PAYOUT, the
 *                          rest to GENESIS_PAYOUT); GENESIS_SUPPLY (3333),
 *                          GENESIS_PER_WALLET (2: in total, GTD and public mints together),
 *                          GENESIS_RESERVE (111: the free team reserve out of the supply, set with
 *                          setReserve before the seal; the public and GTD mints can reach at most
 *                          supply - unminted reserve until CLAIM_END). Genesis is created by the deployer for
 *                          account 1, so it needs TREASURY_COSIGNER = deployer.
 *                          Off the dev chain the price must be inside GENESIS_PRICE_MIN_ETH
 *                          (0.0001) .. GENESIS_PRICE_MAX_ETH (0.01). GENESIS_PRICE_USD (optional,
 *                          from genesis-price.ts) is only printed in the summary.
 *                          GENESIS_START (unix seconds, default 0 = open as soon as sealed): the
 *                          public mint opening time. It is immutable once Genesis is created, so
 *                          off the dev chain it must be in the future and at most 30 days ahead.
 *   CLAIM_START, CLAIM_END (unix seconds, optional, both or neither; DEPLOY_GENESIS only): the
 *                          Genesis GTD (guaranteed) window [CLAIM_START, CLAIM_END): wallets on the
 *                          Merkle list (testnet top 111 + approved WL) mint with claimMint, PAID at
 *                          the normal price, up to GENESIS_PER_WALLET, from the public supply (not
 *                          the reserve), counted in mintedBy with the public mint. The script sends
 *                          setClaims(0x0, CLAIM_START, CLAIM_END) after the seal, while the deployer
 *                          is still cosigner of account 1: NO claim root at deploy. The root is set
 *                          later (Thursday) by the cosigner of account 1 with
 *                          setClaims(root, CLAIM_START, CLAIM_END) (scripts/claim-root.ts prints
 *                          the exact arguments); that is possible until CLAIM_START, after which
 *                          the window is final. From CLAIM_END on, reserveMint and GTD mints stop and
 *                          every unminted reserve token joins the public supply automatically
 *                          (publicCap() = maxSupply). So the team must reserveMint its share BEFORE
 *                          CLAIM_END. CLAIM_END should equal GENESIS_START (the public opens when
 *                          the GTD window closes, so nobody else can mint during it); on mainnet a difference stops the script unless
 *                          CLAIM_END_DIFFERS_OK=1. Both must be in the future, CLAIM_START < CLAIM_END,
 *                          at most 30 days ahead. Mainnet plan (Fri Dec 18 2026): GENESIS_START =
 *                          CLAIM_END = 1797604200 (14:30 UTC), CLAIM_START = 1797600600 (13:30 UTC);
 *                          team reserveMint of 111 at 13:00 UTC (1797598800); price 0.00048 ETH,
 *                          2 per wallet, reserve 111. A window already on
 *                          chain is left alone when it matches, has a root, or has started.
 *   GENESIS_RESUME=0x...   continue the setup of a Genesis collection that was created but not
 *                          sealed (a run that stopped halfway). Deploys nothing new: reads what
 *                          is already on-chain and sends only the missing palette, categories,
 *                          traits and the seal. Needs app/public/deployments/<chainId>.json.
 *   GAS_BUDGET             gas units the whole run may use (default: measured on the dev chain,
 *                          see GAS_UNITS below). The deployer must hold 2x that at the current
 *                          gas price before anything is sent.
 *   TREASURY_HANDOFF_FILE  path to qwaddle-treasury-handoff-<chain>.json from the Treasury keys page,
 *                          or instead the three lines TREASURY_HANDOFF_COSIGNER, TREASURY_HANDOFF_DEADLINE,
 *                          TREASURY_HANDOFF_SIG. The owner signed SetCosigner(owner wallet) for account 1
 *                          with leaf 0 of the treasury main key. Checked offline before anything is
 *                          sent (chain, vault, keys, deadline at least 2 h away, LMS signature), and
 *                          sent by the deployer after Genesis is sealed, before NEW_ADMIN. The owner
 *                          then calls acceptCosigner(1). Required on mainnet whenever the deployer is
 *                          the treasury cosigner (always with DEPLOY_GENESIS=1).
 *                          On mainnet NEW_ADMIN, when set, must equal the hand-off wallet, unless
 *                          HANDOFF_OWNER_DIFFERS_OK=1 (a different one is usually a typo).
 *   NEW_ADMIN=0x...        after deploying, propose this address as factory admin
 *                          (two-step: it must call acceptAdmin(), e.g. in the admin panel).
 *   OPEN_LAUNCHES=1        open launching to everyone (irreversible).
 *   FINISH=1               finish a run that stopped after the core contracts were deployed
 *                          (also what GENESIS_RESUME does after the Genesis setup): sends the
 *                          hand-off, OPEN_LAUNCHES and NEW_ADMIN if not done yet, skipping each
 *                          step the chain already shows as done. Rerun with the same env.
 *                          A hand-off the chain already shows as sent or accepted is not checked
 *                          again (so an expired deadline does not block NEW_ADMIN). An unsent one
 *                          needs at least 30 minutes left.
 *   HANDOFF_EXPIRED_OK=1   GENESIS_RESUME / FINISH only: when the hand-off can no longer be sent
 *                          (deadline passed or under 30 minutes away), continue without it, so the
 *                          deployer can still seal Genesis on mainnet. Leaf 0 of the treasury key
 *                          must never sign a second hand-off. The owner then takes account 1 with
 *                          the recovery code on the Security tab of the Vault page (waits RECOVERY_DELAY).
 *   PREDICT_ONLY=1         print the predicted vault address and exit.
 *   CONFIRM_MAINNET=4663   required on chain 4663. The script prints a full summary first.
 *
 * Mainnet uses its own key variable (MAINNET_DEPLOYER_KEY in hardhat.config.ts), so the
 * testnet deployer key is never picked up by mistake.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import { formatEther, formatGwei, getAddress, getContractAddress, isAddress, parseEther, toHex, type Address, type Hex } from "viem";
import { KeyPurpose, buildTree } from "@qwaddle/pq-signer";
import {
  HANDOFF_RESUME_MARGIN,
  checkHandoffVsNewAdmin,
  handoffFromEnv,
  handoffNextSteps,
  handoffState,
  openLaunchesOnce,
  proposeAdmin,
  sendHandoff,
  verifyHandoff,
  type Handoff,
} from "./treasury-handoff.js";

const here = dirname(fileURLToPath(import.meta.url));

const { viem } = await network.connect();
const publicClient = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const chainId = BigInt(await publicClient.getChainId());
const MAINNET = 4663n;
const DEV = chainId === 31337n;
const TESTNET = chainId === 46630n;

function env(name: string, fallback: string) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}
function required(name: string, why: string) {
  const v = process.env[name];
  if (v === undefined || v === "") throw new Error(`${name} is required ${why}`);
  return v;
}
function address(name: string, value: string) {
  if (!isAddress(value)) throw new Error(`${name} is not an address: ${value}`);
  const a = getAddress(value);
  if (a === "0x0000000000000000000000000000000000000000") throw new Error(`${name} is the zero address`);
  return a;
}
function lmsPub(name: string, value: string) {
  if (!/^0x[0-9a-fA-F]{112}$/.test(value)) throw new Error(`${name} must be a 56-byte hex LMS public key (0x + 112 hex chars)`);
  // Same check as QwaddleVault._parseKey: LMS_SHA256_M32_H10 (6) then LMOTS_SHA256_N32_W4 (3).
  // Checked here so a wrong key stops the run before the renderer and factory are paid for.
  if (value.slice(2, 10) !== "00000006" || value.slice(10, 18) !== "00000003") {
    throw new Error(`${name} is not an LMS SHA256/M32/H10 key with LMOTS SHA256/N32/W4 (type codes 6 and 3)`);
  }
  return value.toLowerCase() as Hex;
}

type GenesisTraits = {
  name: string;
  symbol: string;
  description: string;
  palette: string[];
  categories: { name: string; traits: { name: string; weight: number; rle: string }[] }[];
};
const genesisTraits = () =>
  JSON.parse(readFileSync(join(here, "..", "..", "brand", "genesis", "traits.json"), "utf8")) as GenesisTraits;
const deploymentFile = join(here, "..", "..", "app", "public", "deployments", `${chainId}.json`);
const TRAIT_BATCH = 6;
/// Free team reserve of Genesis (setReserve before the seal). Also used by GENESIS_RESUME.
const genesisReserve = BigInt(env("GENESIS_RESERVE", "111"));
/// Public mint opening time of Genesis (immutable once created).
const genesisStart = BigInt(env("GENESIS_START", "0"));
{
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (genesisStart < 0n || (genesisStart !== 0n && (genesisStart <= now || genesisStart > now + 30n * 86400n)))
    throw new Error(`GENESIS_START ${genesisStart} must be 0 or a unix time in the next 30 days`);
}
/// GTD window of Genesis (setClaims with root 0 after the seal); undefined = none.
const claimWindow = (() => {
  const s = process.env.CLAIM_START ?? "";
  const e = process.env.CLAIM_END ?? "";
  if (s === "" && e === "") return undefined;
  if (s === "" || e === "") throw new Error("CLAIM_START and CLAIM_END go together");
  if (!/^\d+$/.test(s) || !/^\d+$/.test(e)) throw new Error("CLAIM_START and CLAIM_END must be unix seconds");
  const start = BigInt(s);
  const end = BigInt(e);
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (start <= now || end <= start || end > now + 30n * 86400n) {
    throw new Error(`GTD window ${start}..${end} must satisfy now < CLAIM_START < CLAIM_END <= now + 30 days`);
  }
  if (genesisReserve === 0n) throw new Error("a GTD window needs GENESIS_RESERVE > 0 (setClaims requires a reserve)");
  if (genesisStart !== end) {
    const msg = `CLAIM_END ${end} differs from GENESIS_START ${genesisStart}: the public mint would not open exactly when the GTD window closes`;
    if (chainId === MAINNET && process.env.CLAIM_END_DIFFERS_OK !== "1") throw new Error(`${msg} (set CLAIM_END_DIFFERS_OK=1 if intended)`);
    console.log(`WARNING: ${msg}`);
  }
  return { start, end };
})();

/**
 * Uploads the palette, categories and traits of brand/genesis/traits.json and seals.
 * Reads what the collection already holds first and sends only what is missing, so the
 * same code finishes a setup that stopped halfway (GENESIS_RESUME). Refuses when what is
 * on-chain does not match the file.
 */
async function setupGenesis(address: Address, genesis: GenesisTraits) {
  const col = await viem.getContractAt("QwaddleCollection", address);
  const send = async (p: Promise<Hex>) => {
    const r = await publicClient.waitForTransactionReceipt({ hash: await p });
    if (r.status !== "success") throw new Error(`transaction ${r.transactionHash} reverted`);
    gasUsed += r.gasUsed;
    return r;
  };
  if (await col.read.sealed_()) {
    console.log(`Genesis ${address} is already sealed; nothing to do`);
    return;
  }
  const palette = ("0x" + genesis.palette.map((h) => h.slice(1)).join("")).toLowerCase() as Hex;
  const onchainPalette = (await col.read.palette()).toLowerCase();
  if (onchainPalette === "0x") await send(col.write.setPalette([palette]));
  else if (onchainPalette !== palette) throw new Error("Genesis palette on-chain differs from traits.json");

  let have = Number(await col.read.categoryCount());
  if (have > genesis.categories.length) throw new Error("Genesis has more categories on-chain than traits.json");
  for (const [c, cat] of genesis.categories.entries()) {
    if (c >= have) {
      await send(col.write.addCategory([cat.name]));
      have++;
    }
    const [onName, onCount] = await col.read.category([BigInt(c)]);
    if (onName !== cat.name) throw new Error(`Genesis category ${c} is "${onName}" on-chain, "${cat.name}" in traits.json`);
    const done = Number(onCount);
    if (done > cat.traits.length) throw new Error(`Genesis category ${cat.name} has more traits on-chain than traits.json`);
    // Spot-check the last stored trait, so a resume never appends after a different list.
    if (done > 0) {
      const [lastName] = await col.read.trait([BigInt(c), BigInt(done - 1)]);
      if (lastName !== cat.traits[done - 1]!.name) throw new Error(`Genesis category ${cat.name}: trait ${done - 1} on-chain differs from traits.json`);
    }
    for (let i = done; i < cat.traits.length; i += TRAIT_BATCH) {
      const batch = cat.traits.slice(i, i + TRAIT_BATCH);
      await send(
        col.write.addTraits([
          BigInt(c),
          batch.map((t) => t.name),
          batch.map((t) => t.weight),
          batch.map((t) => ("0x" + t.rle.replace(/^0x/, "")) as Hex),
        ]),
      );
    }
    if (done < cat.traits.length) console.log(`  ${cat.name}: traits ${done}..${cat.traits.length - 1} added`);
  }
  // Team reserve: fixed before the seal, never changeable after it.
  const supply = await col.read.maxSupply();
  // Same rule as a new deploy: a reserve equal to the supply would seal Genesis with no
  // public supply, and the seal cannot be undone.
  if (genesisReserve >= supply) throw new Error(`GENESIS_RESERVE ${genesisReserve} must be below the supply ${supply}`);
  if ((await col.read.reserve()) !== genesisReserve) await send(col.write.setReserve([genesisReserve]));
  console.log(`Genesis team reserve: ${genesisReserve} (public supply ${supply - genesisReserve})`);
  await send(col.write.seal());
  console.log(`Genesis collection ${address} sealed with ${genesis.categories.length} trait categories`);
}
let gasUsed = 0n;

/**
 * Sends setClaims(0x0, CLAIM_START, CLAIM_END) on Genesis when CLAIM_START/CLAIM_END are set.
 * Needs the deployer to be the cosigner of account 1 (before the hand-off). Never overwrites
 * a window that already has a root (the cosigner set the list), has started, or matches.
 */
async function ensureClaimWindow(address: Address) {
  if (!claimWindow) return;
  const col = await viem.getContractAt("QwaddleCollection", address);
  const [root, start, end] = await Promise.all([col.read.claimRoot(), col.read.claimStart(), col.read.claimEnd()]);
  const now = BigInt((await publicClient.getBlock({ blockTag: "latest" })).timestamp);
  if (start === claimWindow.start && end === claimWindow.end) {
    console.log(`Genesis GTD window already ${start}..${end}`);
    return;
  }
  if (BigInt(root) !== 0n || (start !== 0n && now >= start)) {
    console.log(`WARNING: Genesis GTD window on-chain is ${start}..${end} (root ${root}); left as is`);
    return;
  }
  const r = await publicClient.waitForTransactionReceipt({
    hash: await col.write.setClaims([`0x${"0".repeat(64)}`, claimWindow.start, claimWindow.end]),
  });
  if (r.status !== "success") throw new Error(`setClaims ${r.transactionHash} reverted`);
  gasUsed += r.gasUsed;
  console.log(
    `Genesis GTD window set: ${new Date(Number(claimWindow.start) * 1000).toISOString()} .. ` +
      `${new Date(Number(claimWindow.end) * 1000).toISOString()} (no root yet: the cosigner of account 1 sets it with setClaims before the start)`,
  );
}

/**
 * Points Genesis revenue at `payout` (vault.setCollectionPayout). Needs the deployer to be the
 * cosigner of account 1, so it runs before the hand-off. Skipped when already set.
 */
async function ensureGenesisPayout(vaultAddress: Address, genesisAddress: Address, payout: Address) {
  const v = await viem.getContractAt("QwaddleVault", vaultAddress);
  const current = getAddress(await v.read.collectionPayout([genesisAddress]));
  if (current === payout) {
    console.log(`Genesis payout is ${payout}`);
    return;
  }
  const r = await publicClient.waitForTransactionReceipt({ hash: await v.write.setCollectionPayout([genesisAddress, payout]) });
  if (r.status !== "success") throw new Error(`setCollectionPayout ${r.transactionHash} reverted`);
  gasUsed += r.gasUsed;
  console.log(`Genesis payout set to ${payout} (was ${current})`);
}

/**
 * Refuses to go on (hand-off, admin transfer) unless Genesis revenue goes to `want`. Off the dev
 * chain it also refuses a payout equal to the deployer hot key, unless GENESIS_PAYOUT_DEPLOYER_OK=1.
 * After the hand-off the deployer can no longer change the payout, so this runs before it.
 */
async function assertGenesisPayout(vaultAddress: Address, genesisAddress: Address, want: Address, deployerAddr: Address) {
  const v = await viem.getContractAt("QwaddleVault", vaultAddress);
  const current = getAddress(await v.read.collectionPayout([genesisAddress]));
  if (current !== getAddress(want)) {
    throw new Error(`Genesis payout on-chain is ${current}, expected ${want}. Nothing further was sent.`);
  }
  if (!DEV && current === getAddress(deployerAddr) && process.env.GENESIS_PAYOUT_DEPLOYER_OK !== "1") {
    throw new Error(
      `Genesis payout is the deployer key ${current}. Set GENESIS_PAYOUT (or PROTOCOL_PAYOUT) to the owner's wallet, ` +
        `or rerun with GENESIS_PAYOUT_DEPLOYER_OK=1 if this is intended. Nothing further was sent.`,
    );
  }
  console.log(`Genesis payout checked on-chain: ${current}`);
}

/**
 * Burn-to-launch: makes Genesis the vault's launch pass (the collection creators burn for
 * launch credits). Needs the deployer to be the factory admin, so it runs before NEW_ADMIN.
 * Only sets an unset pass; never overrides one the admin chose. Warns when the deployer is no
 * longer the admin.
 */
async function ensureLaunchPass(vaultAddress: Address, factoryAddress: Address, genesisAddress: Address, me: Address) {
  const v = await viem.getContractAt("QwaddleVault", vaultAddress);
  const f = await viem.getContractAt("QwaddleFactory", factoryAddress);
  const current = getAddress(await v.read.launchPass());
  if (current === getAddress(genesisAddress)) {
    console.log(`Launch pass is Genesis ${genesisAddress} (launch cost ${await v.read.launchBurnCost()} burns)`);
    return;
  }
  if (current !== "0x0000000000000000000000000000000000000000") {
    console.log(`Launch pass is ${current} (set by the admin), not Genesis ${genesisAddress}; left as is.`);
    return;
  }
  if (getAddress(await f.read.admin()) !== me) {
    console.log(`WARNING: launch pass is ${current}, not Genesis; the factory admin must call vault.setLaunchPass(${genesisAddress}).`);
    return;
  }
  const r = await publicClient.waitForTransactionReceipt({ hash: await v.write.setLaunchPass([genesisAddress]) });
  if (r.status !== "success") throw new Error(`setLaunchPass ${r.transactionHash} reverted`);
  gasUsed += r.gasUsed;
  console.log(`Launch pass set to Genesis ${genesisAddress} (launch cost ${await v.read.launchBurnCost()} burns)`);
  if ((await v.read.launchBurnCost()) === 0n) {
    console.log("NOTE: launch cost is 0 credits, so launches burn nothing. The admin can raise it with vault.setLaunchBurnCost.");
  }
}

async function printHandoffNextSteps(vault: { read: unknown }, factory: { read: unknown }, h: Handoff, tx: Hex | null) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  console.log((await handoffNextSteps(vault as any, factory as any, h, tx)).join("\n"));
}

const newAdmin = process.env.NEW_ADMIN ? address("NEW_ADMIN", process.env.NEW_ADMIN) : undefined;
const openLaunches = process.env.OPEN_LAUNCHES === "1";
const handoffExpiredOk = process.env.HANDOFF_EXPIRED_OK === "1";

if (process.env.GENESIS_RESUME || process.env.FINISH === "1") {
  // Finishes a run that stopped after the core contracts were deployed: the Genesis setup
  // (GENESIS_RESUME), the hand-off, OPEN_LAUNCHES and NEW_ADMIN. Deploys nothing new; every
  // step reads the chain first and is skipped when already done, so it can be rerun.
  const me = getAddress(deployer!.account.address);
  const dep = JSON.parse(readFileSync(deploymentFile, "utf8")) as { chainId: number; factory: Address; vault: Address; genesis?: Address };
  if (BigInt(dep.chainId) !== chainId) throw new Error(`${deploymentFile} is for chain ${dep.chainId}, not ${chainId}`);
  const factory = await viem.getContractAt("QwaddleFactory", dep.factory);
  const vault = await viem.getContractAt("QwaddleVault", dep.vault);
  const acct1 = await vault.read.getAccount([1n]);
  const deployerIsCosigner = getAddress(acct1.cosigner) === me;
  const onchainPub = (k: { I: Hex; T: Hex }) => `0x0000000600000003${k.I.slice(2)}${k.T.slice(2)}`.toLowerCase() as Hex;

  let resumeAddress: Address | undefined;
  let genesis: GenesisTraits | undefined;
  let needSetup = false;
  if (process.env.GENESIS_RESUME) {
    resumeAddress = address("GENESIS_RESUME", process.env.GENESIS_RESUME);
    if (!(await factory.read.isCollection([resumeAddress]))) throw new Error(`${resumeAddress} is not a collection of factory ${dep.factory}`);
    const col = await viem.getContractAt("QwaddleCollection", resumeAddress);
    const [accountId, onchain, name, sealed] = await Promise.all([col.read.creatorAccountId(), col.read.onchainTraits(), col.read.name(), col.read.sealed_()]);
    genesis = genesisTraits();
    if (accountId !== 1n || !onchain || name !== genesis.name) {
      throw new Error(`${resumeAddress} is not the Genesis collection (account ${accountId}, on-chain traits ${onchain}, name "${name}")`);
    }
    needSetup = !sealed;
    if (needSetup && !deployerIsCosigner) {
      throw new Error(`only the cosigner of account 1 (${acct1.cosigner}) can continue the Genesis setup; this key is ${me}`);
    }
  }

  // The hand-off, when given, is checked against the keys account 1 has on-chain. If the
  // chain already shows it sent or accepted, the offline checks (deadline) are skipped.
  const resumeHandoff = handoffFromEnv();
  let sendIt = false;
  if (resumeHandoff) {
    const state = await handoffState(vault, resumeHandoff.cosigner);
    if (state !== "unsent") {
      console.log(`Treasury hand-off to ${resumeHandoff.cosigner} is already ${state} on-chain; it will not be sent again`);
    } else {
      if (!deployerIsCosigner) throw new Error(`the cosigner of account 1 is ${acct1.cosigner}, not the deployer; the hand-off cannot be sent from here`);
      const block = await publicClient.getBlock({ blockTag: "latest" });
      try {
        verifyHandoff(resumeHandoff, {
          chainId,
          vault: dep.vault,
          mainPub: onchainPub(acct1.main),
          recoveryPub: onchainPub(acct1.recovery),
          deployer: me,
          now: BigInt(Math.max(Math.floor(Date.now() / 1000), Number(block.timestamp))),
          minMargin: HANDOFF_RESUME_MARGIN,
        });
        sendIt = true;
        console.log(`Treasury hand-off to ${resumeHandoff.cosigner} checked offline (deadline ${new Date(Number(resumeHandoff.deadline) * 1000).toISOString()})`);
      } catch (err) {
        const tooLate = /minutes away/.test((err as Error).message);
        if (!(tooLate && handoffExpiredOk)) throw err;
        console.log(
          `WARNING (HANDOFF_EXPIRED_OK=1): the hand-off is too close to or past its deadline and is NOT sent. ` +
            `The deployer stays cosigner of account 1; the owner must take account 1 with the recovery code (it waits the recovery delay).`,
        );
      }
    }
    const warn = checkHandoffVsNewAdmin(resumeHandoff, newAdmin, chainId === MAINNET, process.env.HANDOFF_OWNER_DIFFERS_OK === "1");
    if (warn) console.log(warn);
  } else if (chainId === MAINNET && deployerIsCosigner && !handoffExpiredOk) {
    throw new Error(
      "On mainnet the treasury hand-off is required (TREASURY_HANDOFF_FILE): the deployer must not stay cosigner of account 1. " +
        "If the hand-off can no longer be sent (deadline passed), rerun with HANDOFF_EXPIRED_OK=1; the owner then takes account 1 with the recovery code.",
    );
  }
  if (chainId === MAINNET && deployerIsCosigner && handoffExpiredOk && !sendIt) {
    console.log("WARNING: continuing on mainnet without a hand-off (HANDOFF_EXPIRED_OK=1). Tell the owner to start a recovery of account 1.");
  }

  console.log(
    `Finishing deployment on chain ${chainId}: ${resumeAddress ? `Genesis ${resumeAddress} (${needSetup ? "setup to finish" : "already sealed"}), ` : ""}` +
      `hand-off ${sendIt ? "to send" : "nothing to send"}, open launches ${openLaunches ? "yes" : "no"}, new admin ${newAdmin ?? "none"}`,
  );
  if (chainId === MAINNET && process.env.CONFIRM_MAINNET !== "4663") {
    console.log("Chain 4663 is mainnet. Nothing was sent. Rerun with CONFIRM_MAINNET=4663.");
    process.exit(1);
  }
  if (needSetup) await setupGenesis(resumeAddress!, genesis!);
  if (resumeAddress && claimWindow) {
    if (deployerIsCosigner) await ensureClaimWindow(resumeAddress);
    else console.log(`WARNING: CLAIM_START/CLAIM_END ignored: only the cosigner of account 1 (${acct1.cosigner}) can call setClaims`);
  }
  // Same default as a fresh run: GENESIS_PAYOUT, else PROTOCOL_PAYOUT, else the factory's
  // protocolPayout on-chain (the PROTOCOL_PAYOUT the first run deployed with).
  const genesisAddr = resumeAddress ?? (dep.genesis ? getAddress(dep.genesis) : undefined);
  if (genesisAddr) {
    const want = process.env.GENESIS_PAYOUT
      ? address("GENESIS_PAYOUT", process.env.GENESIS_PAYOUT)
      : process.env.PROTOCOL_PAYOUT
        ? address("PROTOCOL_PAYOUT", process.env.PROTOCOL_PAYOUT)
        : getAddress(await factory.read.protocolPayout());
    const current = getAddress(await vault.read.collectionPayout([genesisAddr]));
    if (current !== want) {
      if (!deployerIsCosigner) throw new Error(`Genesis payout is ${current}; only the cosigner of account 1 (${acct1.cosigner}) can set it to ${want}`);
      await ensureGenesisPayout(dep.vault, genesisAddr, want);
    }
    if (deployerIsCosigner) await assertGenesisPayout(dep.vault, genesisAddr, want, me);
    await ensureLaunchPass(dep.vault, dep.factory, genesisAddr, me);
  }
  let handoffTx: Hex | null = null;
  if (sendIt) {
    const r = await sendHandoff(publicClient, vault, me, resumeHandoff!, onchainPub(acct1.main));
    if (r) {
      gasUsed += r.gasUsed;
      handoffTx = r.transactionHash;
    }
  }
  if (openLaunches) {
    const r = await openLaunchesOnce(publicClient, factory, me);
    if (r) gasUsed += r.gasUsed;
  }
  if (newAdmin) {
    const { receipt } = await proposeAdmin(publicClient, factory, me, newAdmin);
    if (receipt) gasUsed += receipt.gasUsed;
  } else {
    console.log(`NEW_ADMIN not set: factory admin stays ${await factory.read.admin()}.`);
  }
  if (resumeHandoff) await printHandoffNextSteps(vault, factory, resumeHandoff, handoffTx);
  console.log(`gas used: ${gasUsed}`);
  process.exit(0);
}

const deployerAddress = deployer!.account.address;
const nonce = await publicClient.getTransactionCount({ address: deployerAddress, blockTag: "pending" });
// RESUME_FACTORY=0x.. (with RESUME_RENDERER and RESUME_DEPLOY_BLOCK): the renderer and the factory
// of this run were deployed but the vault deploy failed; the vault goes at the current nonce.
const resumeFactory = process.env.RESUME_FACTORY ? address("RESUME_FACTORY", process.env.RESUME_FACTORY) : undefined;
const resumeRenderer = process.env.RESUME_RENDERER ? address("RESUME_RENDERER", process.env.RESUME_RENDERER) : undefined;
if (!!resumeFactory !== !!resumeRenderer || (resumeFactory && !process.env.RESUME_DEPLOY_BLOCK))
  throw new Error("RESUME_FACTORY, RESUME_RENDERER and RESUME_DEPLOY_BLOCK go together");
const predicted = getContractAddress({ from: deployerAddress, nonce: BigInt(nonce + (resumeFactory ? 0 : 2)) });

if (process.env.PREDICT_ONLY === "1") {
  console.log(`chain ${chainId}, deployer ${deployerAddress}, nonce ${nonce}`);
  if (!DEV && !TESTNET && nonce !== 0) console.log(`WARNING: the deployer has already sent ${nonce} transaction(s); the plan is a fresh key.`);
  console.log(`Predicted vault address: ${predicted}`);
  console.log("Generate the treasury keys for this chain and address. Any deployer transaction before the deploy changes it.");
  process.exit(0);
}

let treasuryMain = process.env.TREASURY_MAIN_PUB as Hex | undefined;
let treasuryRecovery = process.env.TREASURY_RECOVERY_PUB as Hex | undefined;
if (!treasuryMain || !treasuryRecovery) {
  if (!DEV) {
    throw new Error(
      `TREASURY_MAIN_PUB, TREASURY_RECOVERY_PUB and TREASURY_VAULT are required off the dev chain. ` +
        `The vault will be deployed at ${predicted}; generate the keys for chain ${chainId} and that address ` +
        `(PREDICT_ONLY=1 prints it without the other checks).`,
    );
  }
  console.warn("DEV ONLY: deriving throwaway treasury keys from a fixed seed");
  const devMaster = new Uint8Array(32).fill(0x42);
  treasuryMain = toHex(buildTree(devMaster, KeyPurpose.Main, chainId, predicted, 0n).publicKey());
  treasuryRecovery = toHex(buildTree(devMaster, KeyPurpose.Recovery, chainId, predicted, 0n).publicKey());
} else {
  treasuryMain = lmsPub("TREASURY_MAIN_PUB", treasuryMain);
  treasuryRecovery = lmsPub("TREASURY_RECOVERY_PUB", treasuryRecovery);
  if (treasuryMain === treasuryRecovery) throw new Error("TREASURY_MAIN_PUB and TREASURY_RECOVERY_PUB must differ");
  // The keys are derived from the chain ID, and nothing in a public key shows which chain
  // it was made for. Keys made for another chain would deploy fine and never sign here.
  if (!DEV) {
    const keyChain = required("TREASURY_CHAIN_ID", `off the dev chain (the chain the treasury keys were made for)`);
    if (!/^\d+$/.test(keyChain) || BigInt(keyChain) !== chainId) {
      throw new Error(`TREASURY_CHAIN_ID is ${keyChain}, but the RPC is chain ${chainId}. Make the treasury keys for chain ${chainId}.`);
    }
  }
  if ((process.env.TREASURY_VAULT ?? "").toLowerCase() !== predicted.toLowerCase()) {
    throw new Error(
      `TREASURY_VAULT (${process.env.TREASURY_VAULT ?? "unset"}) is not the address this deployment will use (${predicted}). ` +
        `Treasury keys are derived per vault; generate them for ${predicted}.`,
    );
  }
}

const protocolPayout = DEV
  ? address("PROTOCOL_PAYOUT", env("PROTOCOL_PAYOUT", deployerAddress))
  : address("PROTOCOL_PAYOUT", required("PROTOCOL_PAYOUT", `on chain ${chainId} (the owner's wallet that receives the fees)`));
const genesisPayout = address("GENESIS_PAYOUT", env("GENESIS_PAYOUT", protocolPayout));
if (protocolPayout.toLowerCase() === predicted.toLowerCase() || genesisPayout.toLowerCase() === predicted.toLowerCase()) {
  throw new Error("PROTOCOL_PAYOUT / GENESIS_PAYOUT must be a wallet, not the vault");
}

const treasuryCosigner =
  DEV || TESTNET
    ? address("TREASURY_COSIGNER", env("TREASURY_COSIGNER", deployerAddress))
    : address("TREASURY_COSIGNER", required("TREASURY_COSIGNER", `on chain ${chainId}`));

// Treasury hand-off (see scripts/treasury-handoff.ts). Checked here, before anything is sent.
const handoff = handoffFromEnv();
const deployerIsCosigner = treasuryCosigner === getAddress(deployerAddress);
if (handoff) {
  if (!deployerIsCosigner) {
    throw new Error(`a treasury hand-off was given, but TREASURY_COSIGNER (${treasuryCosigner}) is not the deployer; it only works from the deployer`);
  }
  const block = await publicClient.getBlock({ blockTag: "latest" });
  verifyHandoff(handoff, {
    chainId,
    vault: predicted,
    mainPub: treasuryMain,
    recoveryPub: treasuryRecovery,
    deployer: getAddress(deployerAddress),
    now: BigInt(Math.max(Math.floor(Date.now() / 1000), Number(block.timestamp))),
  });
} else if (chainId === MAINNET && deployerIsCosigner) {
  throw new Error(
    "On mainnet the deployer may only be the treasury cosigner together with a signed hand-off to the owner wallet. " +
      "Set TREASURY_HANDOFF_FILE (from the Treasury keys page) or the TREASURY_HANDOFF_* lines. Nothing was sent.",
  );
}

const marketFeeBps = BigInt(env("MARKET_FEE_BPS", "100"));
const primaryFeeBps = BigInt(env("PRIMARY_FEE_BPS", "250"));
const accountCap = parseEther(env("ACCOUNT_CAP_ETH", "5"));
const tvlCap = parseEther(env("TVL_CAP_ETH", "100"));
const recoveryDelay = BigInt(env("RECOVERY_DELAY_SECONDS", String(3 * 86_400)));
// Same limits as the vault constructor, checked here so nothing is sent with a bad config.
if (marketFeeBps > 1000n || primaryFeeBps > 1000n) throw new Error("fee above the vault's MAX_FEE_BPS (1000)");
if (accountCap === 0n || tvlCap < accountCap) throw new Error("ACCOUNT_CAP_ETH must be > 0 and <= TVL_CAP_ETH");
if (recoveryDelay < 3600n || recoveryDelay > 90n * 86_400n) throw new Error("RECOVERY_DELAY_SECONDS must be 1 hour .. 90 days");

const deployGenesis = DEV || process.env.DEPLOY_GENESIS === "1";
const genesisSupply = BigInt(env("GENESIS_SUPPLY", "3333"));
const genesisPerWallet = BigInt(env("GENESIS_PER_WALLET", "2"));
const genesisPrice = deployGenesis
  ? parseEther(DEV ? env("GENESIS_PRICE_ETH", "0.01") : required("GENESIS_PRICE_ETH", "off the dev chain when DEPLOY_GENESIS=1"))
  : 0n;
const genesisUsd = process.env.GENESIS_PRICE_USD;
if (deployGenesis) {
  if (genesisSupply === 0n || genesisPerWallet === 0n) throw new Error("GENESIS_SUPPLY and GENESIS_PER_WALLET must be > 0");
  if (genesisReserve >= genesisSupply) throw new Error("GENESIS_RESERVE must be below GENESIS_SUPPLY");
  if (!DEV) {
    // A 0 price would make the mint free, and a misplaced digit is easy to miss.
    const min = parseEther(env("GENESIS_PRICE_MIN_ETH", "0.0001"));
    const max = parseEther(env("GENESIS_PRICE_MAX_ETH", "0.01"));
    if (genesisPrice === 0n) throw new Error("GENESIS_PRICE_ETH is 0: the mint would be free");
    if (genesisPrice < min || genesisPrice > max) {
      throw new Error(
        `GENESIS_PRICE_ETH ${formatEther(genesisPrice)} is outside ${formatEther(min)} .. ${formatEther(max)} ETH. ` +
          `Check it against scripts/genesis-price.ts, or set GENESIS_PRICE_MIN_ETH / GENESIS_PRICE_MAX_ETH.`,
      );
    }
  }
  // createCollection needs msg.sender to be the cosigner of the creator account (1), and
  // only the factory admin gets the official mark, so the deployer must be both here.
  if (treasuryCosigner !== getAddress(deployerAddress)) {
    throw new Error(
      `DEPLOY_GENESIS=1 needs TREASURY_COSIGNER = deployer (${deployerAddress}); it is ${treasuryCosigner}. ` +
        `Only the cosigner of account 1 can create Genesis. Deploy without DEPLOY_GENESIS and create it ` +
        `from the cosigner wallet once it is also the factory admin.`,
    );
  }
}
if (handoff) {
  const warn = checkHandoffVsNewAdmin(handoff, newAdmin, chainId === MAINNET, process.env.HANDOFF_OWNER_DIFFERS_OK === "1");
  if (warn) console.log(warn);
  // Revenue goes to the owner's wallet: a different payout than the hand-off wallet is usually a typo.
  for (const [name, p] of [["PROTOCOL_PAYOUT", protocolPayout], ["GENESIS_PAYOUT", genesisPayout]] as const) {
    if (getAddress(p) !== getAddress(handoff.cosigner)) {
      const msg = `${name} (${p}) differs from the hand-off wallet (${handoff.cosigner})`;
      if (chainId === MAINNET && process.env.PAYOUT_DIFFERS_OK !== "1") throw new Error(`${msg}. Rerun with PAYOUT_DIFFERS_OK=1 if this is intended. Nothing was sent.`);
      console.log(`WARNING: ${msg}`);
    }
  }
}

const balance = await publicClient.getBalance({ address: deployerAddress });
const gasPrice = await publicClient.getGasPrice();
// Gas units for the whole run, measured on the dev chain with this script (renderer, factory,
// vault, then Genesis: create, palette, categories, traits, seal, plus admin transfer), rounded
// up. On Arbitrum chains gasUsed also carries the L1 data fee, which moves with L1 prices, so
// the balance check asks for 2x. Override with GAS_BUDGET.
const GAS_UNITS = { core: 14_000_000n, genesis: 24_000_000n, handoff: 1_000_000n } as const; // measured: 12.13M (factory now also creates QwaddleCollectionDeployer), 21.11M (with setClaims), 0.37M
const gasBudget = BigInt(
  env("GAS_BUDGET", String(GAS_UNITS.core + (deployGenesis ? GAS_UNITS.genesis : 0n) + (handoff ? GAS_UNITS.handoff : 0n))),
);
const needed = gasBudget * gasPrice * 2n;
const summary: [string, string][] = [
  ["chain", `${chainId}${chainId === MAINNET ? " (MAINNET)" : ""}`],
  ["deployer", deployerAddress],
  ["deployer balance", `${formatEther(balance)} ETH`],
  ["deployer nonce", String(nonce)],
  ["gas price", `${formatGwei(gasPrice)} gwei`],
  ["needed (2x budget)", `${formatEther(needed)} ETH (${gasBudget} gas)`],
  ["predicted vault", predicted],
  ["market fee", `${marketFeeBps} bps`],
  ["primary fee", `${primaryFeeBps} bps`],
  ["account cap", `${formatEther(accountCap)} ETH`],
  ["TVL cap", `${formatEther(tvlCap)} ETH`],
  ["recovery delay", `${recoveryDelay} s (${Number(recoveryDelay) / 86_400} days)`],
  ["protocol payout", `${protocolPayout} (primary + market fee, sent directly)`],
  ["Genesis payout", deployGenesis ? `${genesisPayout} (mint revenue + royalties, sent directly)` : "-"],
  ["treasury cosigner", treasuryCosigner],
  [
    "account 1 hand-off",
    !deployerIsCosigner
      ? "none needed (cosigner is not the deployer)"
      : handoff
        ? `propose ${handoff.cosigner} after setup (signature checked, valid until ${new Date(Number(handoff.deadline) * 1000).toISOString()})` +
          (newAdmin ? (getAddress(newAdmin) === handoff.cosigner ? " = NEW_ADMIN" : " DIFFERS FROM NEW_ADMIN") : "")
        : DEV
          ? "deployer is cosigner (dev chain)"
          : "NONE: the deployer stays cosigner of account 1 (no TREASURY_HANDOFF_FILE)",
  ],
  ["treasury keys chain", DEV ? "dev keys" : String(process.env.TREASURY_CHAIN_ID ?? "unset")],
  ["treasury main pub", treasuryMain],
  ["treasury recovery pub", treasuryRecovery],
  [
    "Genesis",
    deployGenesis
      ? `yes: price ${formatEther(genesisPrice)} ETH${genesisUsd ? ` (~${genesisUsd} USD per genesis-price.ts)` : ""}, supply ${genesisSupply} (team reserve ${genesisReserve}, free), ${genesisPerWallet} per wallet in total (GTD + public), public mint opens ${genesisStart === 0n ? "when sealed" : new Date(Number(genesisStart) * 1000).toISOString()}`
      : "no",
  ],
  [
    "Genesis GTD window (paid)",
    deployGenesis && claimWindow
      ? `${new Date(Number(claimWindow.start) * 1000).toISOString()} .. ${new Date(Number(claimWindow.end) * 1000).toISOString()} ` +
        `(setClaims with no root; unminted reserve released to the public at the end)`
      : "none (reserve held for reserveMint; set later with setClaims)",
  ],
  ["new factory admin", newAdmin ? `${newAdmin} (must call acceptAdmin)` : "none (deployer stays admin)"],
  ["open launches", openLaunches ? "YES (irreversible)" : "no"],
  [
    "burn-to-launch",
    deployGenesis
      ? "launch pass = Genesis, 10 burns per launch (admin exempt)"
      : "no launch pass (no Genesis): launch cost set to 0, so allowlisted creators can launch",
  ],
];
console.log("\nDeployment summary");
for (const [k, v] of summary) console.log(`  ${k.padEnd(22)} ${v}`);
console.log("");

if (chainId === MAINNET && process.env.CONFIRM_MAINNET !== "4663") {
  console.log("Chain 4663 is mainnet. Nothing was sent. Check the summary, then rerun with CONFIRM_MAINNET=4663.");
  process.exit(1);
}
if (balance === 0n) throw new Error("deployer has no ETH");
if (balance < needed) {
  throw new Error(
    `deployer holds ${formatEther(balance)} ETH, the run needs about ${formatEther(needed)} ETH ` +
      `(2x ${gasBudget} gas at ${formatGwei(gasPrice)} gwei). Nothing was sent.`,
  );
}
// The vault address depends on the nonce read at the start. Check again right before the
// first transaction: a pending or dropped deployer transaction would move the address after
// the renderer and factory were paid for.
{
  const [latest, pending] = await Promise.all([
    publicClient.getTransactionCount({ address: deployerAddress, blockTag: "latest" }),
    publicClient.getTransactionCount({ address: deployerAddress, blockTag: "pending" }),
  ]);
  if (latest !== pending || pending !== nonce) {
    throw new Error(
      `deployer nonce moved (start ${nonce}, now latest ${latest} / pending ${pending}). Nothing was sent. ` +
        `Wait until no deployer transaction is pending, run PREDICT_ONLY=1 again and check the vault address.`,
    );
  }
}

const deployBlock = resumeFactory ? BigInt(process.env.RESUME_DEPLOY_BLOCK!) : await publicClient.getBlockNumber();
const renderer = resumeRenderer
  ? await viem.getContractAt("QwaddleRenderer", resumeRenderer)
  : await viem.deployContract("QwaddleRenderer");
const factory = resumeFactory
  ? await viem.getContractAt("QwaddleFactory", resumeFactory)
  : await viem.deployContract("QwaddleFactory", [predicted, renderer.address, protocolPayout]);
// The vault constructor reads factory.vault(). A load-balanced RPC can estimate the vault deploy
// on a node that has not seen the factory yet, so wait until the factory answers first.
for (let i = 0; ; i++) {
  const v = await factory.read.vault().catch(() => undefined);
  if (v && getAddress(v) === getAddress(predicted)) break;
  if (v && getAddress(v) !== getAddress(predicted)) throw new Error(`factory.vault() is ${v}, expected ${predicted}`);
  if (i >= 30) throw new Error("factory does not answer vault() after 60 s");
  await new Promise((r) => setTimeout(r, 2000));
}
const vault = await viem.deployContract("QwaddleVault", [
  factory.address,
  marketFeeBps,
  primaryFeeBps,
  accountCap,
  tvlCap,
  recoveryDelay,
  treasuryCosigner,
  treasuryMain,
  treasuryRecovery,
]);
if (vault.address.toLowerCase() !== predicted.toLowerCase()) throw new Error("vault address mismatch");
const coreEndBlock = await publicClient.getBlockNumber();

// Written right away, so the addresses are kept even if a later step (Genesis, admin) fails.
const out: { chainId: number; vault: Address; factory: Address; deployBlock: number; genesis?: Address } = {
  chainId: Number(chainId),
  vault: vault.address,
  factory: factory.address,
  deployBlock: Number(deployBlock), // block before the first deploy tx, so log scans see every event
};
mkdirSync(dirname(deploymentFile), { recursive: true });
writeFileSync(deploymentFile, JSON.stringify(out, null, 2) + "\n");
console.log(out);

if (deployGenesis) {
  // Qwaddle Genesis: the house collection, created by the treasury account in on-chain
  // trait mode from brand/genesis/traits.json, then sealed so the traits can never change.
  const genesis = genesisTraits();
  const hash = await factory.write.createCollection([
    {
      name: genesis.name,
      symbol: genesis.symbol,
      description: genesis.description,
      baseURI: "",
      maxSupply: genesisSupply,
      price: genesisPrice,
      maxPerWallet: genesisPerWallet,
      startTime: genesisStart,
      endTime: 0n,
      royaltyBps: 500,
      creatorAccountId: 1n,
    },
  ]);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`createCollection ${hash} reverted`);
  // Read at the receipt's block: a load-balanced RPC can answer from a node one block behind.
  const count = await factory.read.collectionCount({ blockNumber: receipt.blockNumber });
  const [address] = await factory.read.collections([count - 1n, 1n], { blockNumber: receipt.blockNumber });
  // Saved before the setup, so a run that stops halfway can continue with GENESIS_RESUME.
  out.genesis = address!;
  writeFileSync(deploymentFile, JSON.stringify(out, null, 2) + "\n");
  console.log(`Genesis collection created at ${address} (if the setup stops, rerun with GENESIS_RESUME=${address})`);
  // Before the hand-off: only the cosigner of account 1 (the deployer, now) can set it.
  await ensureGenesisPayout(vault.address, address!, genesisPayout);
  await setupGenesis(address!, genesis);
  await ensureClaimWindow(address!);
  // Burn-to-launch: creators burn Genesis for launch credits. Before NEW_ADMIN (admin only).
  await ensureLaunchPass(vault.address, factory.address, address!, getAddress(deployerAddress));
}

// Without Genesis there is nothing to burn, so the default cost (10 credits) would block every
// launch but the admin's. Set it to 0; the admin sets a cost again with the launch pass.
if (!deployGenesis) {
  const r = await publicClient.waitForTransactionReceipt({ hash: await vault.write.setLaunchBurnCost([0n]) });
  if (r.status !== "success") throw new Error(`setLaunchBurnCost ${r.transactionHash} reverted`);
  gasUsed += r.gasUsed;
  console.log("No launch pass (no Genesis): launch cost set to 0 credits. Set the pass and a cost later from the admin page.");
}

// Hand account 1 to the owner wallet: after Genesis is sealed (creating it needs the
// deployer as cosigner) and before the admin transfer.
// If this or a later step fails, rerun with FINISH=1 (or GENESIS_RESUME=<genesis>) and the
// same env: it skips what is already done.
let handoffTx: Hex | null = null;
if (deployGenesis && out.genesis) await assertGenesisPayout(vault.address, out.genesis, genesisPayout, getAddress(deployerAddress));
if (handoff) {
  const r = await sendHandoff(publicClient, vault, getAddress(deployerAddress), handoff, treasuryMain);
  handoffTx = r ? r.transactionHash : null;
}

// Launching starts closed: only the deployer (the team) and creators it allowlists can
// launch, so Genesis mints first. Open it later from the app's admin page, or here with
// OPEN_LAUNCHES=1 (irreversible).
if (openLaunches) await openLaunchesOnce(publicClient, factory, getAddress(deployerAddress));

if (newAdmin) await proposeAdmin(publicClient, factory, getAddress(deployerAddress), newAdmin);

if (handoff) await printHandoffNextSteps(vault, factory, handoff, handoffTx);

const spent = balance - (await publicClient.getBalance({ address: deployerAddress }));
console.log(`deployer spent ${formatEther(spent)} ETH`);
if (DEV) {
  // Measures the gas units of this run for GAS_UNITS (one transaction per block on the dev chain).
  let core = 0n;
  let total = 0n;
  for (let b = deployBlock + 1n, end = await publicClient.getBlockNumber(); b <= end; b++) {
    const g = (await publicClient.getBlock({ blockNumber: b })).gasUsed;
    total += g;
    if (b <= coreEndBlock) core += g;
  }
  console.log(`gas used by this run: ${total} (renderer + factory + vault: ${core})`);
}
