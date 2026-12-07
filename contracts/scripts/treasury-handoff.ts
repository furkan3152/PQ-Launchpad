/**
 * Treasury hand-off: checks and submission used by deploy.ts (and its tests).
 *
 * The owner signs SetCosigner(ownerWallet) for account 1 with leaf 0 of the treasury
 * main key on the Treasury keys page (#/admin/treasury-keys) and gives the operator a
 * small public JSON file (qwaddle-treasury-handoff-<chain>.json) or three env lines:
 *
 *   TREASURY_HANDOFF_COSIGNER=0x...   the owner wallet
 *   TREASURY_HANDOFF_DEADLINE=<unix>  the signature expires after this time
 *   TREASURY_HANDOFF_SIG=0x...        2508-byte LMS signature (leaf 0)
 *
 * Everything is checked offline before the deploy sends anything; right before the
 * hand-off is sent it is checked again against the chain and simulated with eth_call.
 * Nothing here is secret.
 */
import { readFileSync } from "node:fs";
import { getAddress, isAddress, toHex, type Address, type Hex } from "viem";
import { OpType, sigLeaf, treasuryHandoffDigest, verifyTreasuryHandoff, type TreasuryHandoff } from "@qwaddle/pq-signer";

export const HANDOFF_KIND = "qwaddle-treasury-handoff";
/** The deadline must leave at least this much time when the deploy starts. */
export const HANDOFF_MIN_MARGIN = 2n * 3600n;
/** The page lets the owner pick at most 30 days; anything longer is refused. */
export const HANDOFF_MAX_TTL = 31n * 86_400n;
/** GENESIS_RESUME / FINISH runs send only a few transactions, so they accept a closer deadline. */
export const HANDOFF_RESUME_MARGIN = 30n * 60n;

/** The public JSON the Treasury keys page downloads. */
export interface HandoffFile {
  kind: typeof HANDOFF_KIND;
  v: 1;
  chainId: number;
  vault: string;
  mainPub: string;
  recoveryPub: string;
  cosigner: string;
  deadline: number;
  sig: string;
}

export interface Handoff {
  /** Set only when the hand-off came from a file. */
  file?: { chainId: bigint; vault: Address; mainPub: Hex; recoveryPub: Hex };
  cosigner: Address;
  deadline: bigint;
  sig: Hex;
}

const hexRe = (bytes: number) => new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`);

function addr(name: string, v: unknown): Address {
  if (typeof v !== "string" || !isAddress(v)) throw new Error(`hand-off ${name} is not an address: ${String(v)}`);
  const a = getAddress(v);
  if (a === "0x0000000000000000000000000000000000000000") throw new Error(`hand-off ${name} is the zero address`);
  return a;
}

function sigHex(v: unknown): Hex {
  if (typeof v !== "string" || !hexRe(2508).test(v)) throw new Error("hand-off signature must be 2508 bytes of hex (0x + 5016 hex chars)");
  return v.toLowerCase() as Hex;
}

function unix(v: unknown): bigint {
  const s = String(v);
  if (!/^\d{1,12}$/.test(s)) throw new Error(`hand-off deadline is not a unix time: ${s}`);
  return BigInt(s);
}

/** Parses the downloaded JSON. Shape only; verifyHandoff does the real checks. */
export function parseHandoffFile(text: string): Handoff {
  const j = JSON.parse(text) as Partial<HandoffFile>;
  if (j.kind !== HANDOFF_KIND || j.v !== 1) throw new Error("not a Qwaddle treasury hand-off file");
  if (!Number.isSafeInteger(j.chainId) || (j.chainId as number) <= 0) throw new Error("hand-off chainId is missing");
  for (const k of ["mainPub", "recoveryPub"] as const) {
    if (typeof j[k] !== "string" || !hexRe(56).test(j[k] as string)) throw new Error(`hand-off ${k} is not a 56-byte hex key`);
  }
  return {
    file: {
      chainId: BigInt(j.chainId as number),
      vault: addr("vault", j.vault),
      mainPub: (j.mainPub as string).toLowerCase() as Hex,
      recoveryPub: (j.recoveryPub as string).toLowerCase() as Hex,
    },
    cosigner: addr("cosigner", j.cosigner),
    deadline: unix(j.deadline),
    sig: sigHex(j.sig),
  };
}

/** TREASURY_HANDOFF_FILE, or the three TREASURY_HANDOFF_* lines; undefined when none is set. */
export function handoffFromEnv(env: NodeJS.ProcessEnv = process.env): Handoff | undefined {
  const file = env.TREASURY_HANDOFF_FILE;
  const lines = [env.TREASURY_HANDOFF_COSIGNER, env.TREASURY_HANDOFF_DEADLINE, env.TREASURY_HANDOFF_SIG];
  if (file && lines.some(Boolean)) throw new Error("set TREASURY_HANDOFF_FILE or the TREASURY_HANDOFF_* lines, not both");
  if (file) return parseHandoffFile(readFileSync(file, "utf8"));
  if (!lines.some(Boolean)) return undefined;
  if (!lines.every(Boolean)) throw new Error("TREASURY_HANDOFF_COSIGNER, TREASURY_HANDOFF_DEADLINE and TREASURY_HANDOFF_SIG must all be set");
  return { cosigner: addr("cosigner", lines[0]), deadline: unix(lines[1]), sig: sigHex(lines[2]) };
}

export const hexToBytes = (h: string) => Uint8Array.from(Buffer.from(h.replace(/^0x/, ""), "hex"));

export function handoffContext(chainId: bigint, vault: Address, h: Handoff): TreasuryHandoff {
  return { chainId, vault, cosigner: h.cosigner, deadline: h.deadline };
}

/**
 * Offline checks. Throws with a plain reason when the hand-off cannot work for this
 * deployment: another chain, vault or key, the deployer as target, a deadline too close,
 * not leaf 0, or a signature that does not verify against the main key.
 */
export function verifyHandoff(
  h: Handoff,
  want: { chainId: bigint; vault: Address; mainPub: Hex; recoveryPub: Hex; deployer: Address; now: bigint; minMargin?: bigint },
) {
  const minMargin = want.minMargin ?? HANDOFF_MIN_MARGIN;
  if (h.file) {
    if (h.file.chainId !== want.chainId) throw new Error(`hand-off is for chain ${h.file.chainId}, this deployment is chain ${want.chainId}`);
    if (h.file.vault !== getAddress(want.vault)) throw new Error(`hand-off is for vault ${h.file.vault}, this deployment uses ${want.vault}`);
    if (h.file.mainPub !== want.mainPub.toLowerCase()) throw new Error("hand-off mainPub differs from TREASURY_MAIN_PUB");
    if (h.file.recoveryPub !== want.recoveryPub.toLowerCase()) throw new Error("hand-off recoveryPub differs from TREASURY_RECOVERY_PUB");
  }
  if (h.cosigner === getAddress(want.deployer)) {
    throw new Error("hand-off cosigner is the deployer itself; it must be the owner wallet");
  }
  if (h.deadline < want.now + minMargin) {
    throw new Error(
      `hand-off deadline ${h.deadline} (${new Date(Number(h.deadline) * 1000).toISOString()}) has passed or is less than ${Number(minMargin) / 60} minutes away. ` +
        `Before the deploy: make new treasury keys on the Treasury keys page (never sign a second hand-off with the same key). ` +
        `During a GENESIS_RESUME / FINISH run: see HANDOFF_EXPIRED_OK in deploy.ts.`,
    );
  }
  if (h.deadline > want.now + HANDOFF_MAX_TTL) throw new Error("hand-off deadline is more than 31 days away; the page never signs that");
  const sig = hexToBytes(h.sig);
  const leaf = sigLeaf(sig);
  if (leaf !== 0) throw new Error(`hand-off is signed with one-time key #${leaf}; it must be #0 (the treasury's first operation)`);
  if (!verifyTreasuryHandoff(hexToBytes(want.mainPub), handoffContext(want.chainId, want.vault, h), sig)) {
    throw new Error(
      "hand-off signature does not verify against TREASURY_MAIN_PUB for this chain, vault, cosigner and deadline. " +
        "It was made for other keys, another vault or another wallet, or the file was changed.",
    );
  }
}

/** The arguments of vault.execute for the hand-off. */
export function handoffExecuteArgs(h: Handoff) {
  const opData = `0x000000000000000000000000${h.cosigner.slice(2).toLowerCase()}` as Hex;
  return [1n, OpType.SetCosigner, opData, h.deadline, h.sig] as const;
}

export function handoffDigestHex(chainId: bigint, vault: Address, h: Handoff): Hex {
  return toHex(treasuryHandoffDigest(handoffContext(chainId, vault, h)));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type VaultLike = {
  address: Address;
  abi: readonly unknown[];
  read: any;
  write: any;
  simulate: any;
};

/**
 * Sends the hand-off from the deployer (the current cosigner of account 1). Checks the
 * chain first: account 1 still has key epoch 0, leaf 0 unused, the expected main key, the
 * deployer as cosigner and no pending proposal; then simulates with eth_call. After the
 * transaction it checks pendingCosigner(1) and nextLeaf. Throws on any mismatch.
 */
export async function sendHandoff(
  publicClient: any,
  vault: VaultLike,
  deployer: Address,
  h: Handoff,
  mainPub: Hex,
  log: (s: string) => void = console.log,
) {
  const acct = await vault.read.getAccount([1n]);
  const onchainMain = `${acct.main.I.slice(2)}${acct.main.T.slice(2)}`.toLowerCase();
  if (onchainMain !== mainPub.slice(18).toLowerCase()) throw new Error("account 1's main key on-chain is not TREASURY_MAIN_PUB");
  if (getAddress(acct.cosigner) !== getAddress(deployer)) {
    throw new Error(`the cosigner of account 1 is ${acct.cosigner}, not the deployer ${deployer}; the hand-off cannot be sent from here`);
  }
  if (acct.keyEpoch !== 0) throw new Error(`account 1 is at key epoch ${acct.keyEpoch}; the hand-off was signed for epoch 0`);
  const pendingNow = await vault.read.pendingCosigner([1n]);
  if (acct.nextLeaf === 1 && getAddress(pendingNow) === h.cosigner) {
    log(`Hand-off was already sent: pendingCosigner(1) = ${pendingNow}. Nothing to send.`);
    return null;
  }
  if (acct.nextLeaf !== 0) {
    throw new Error(`account 1 already used one-time key #0 (nextLeaf ${acct.nextLeaf}); the hand-off can no longer be sent. Nothing was sent.`);
  }
  if (pendingNow !== "0x0000000000000000000000000000000000000000") throw new Error(`account 1 already has a pending cosigner ${pendingNow}`);
  const block = await publicClient.getBlock({ blockTag: "latest" });
  if (block.timestamp + 600n > h.deadline) throw new Error("hand-off expires in less than 10 minutes on-chain; nothing was sent");

  const args = handoffExecuteArgs(h);
  const sim = await vault.simulate.execute(args, { account: deployer });
  if (sim.result !== true) throw new Error("hand-off simulation: the SetCosigner body would fail; nothing was sent");

  log(`Sending the treasury hand-off: propose ${h.cosigner} as cosigner of account 1`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: await vault.write.execute(args, { account: deployer }) });
  if (receipt.status !== "success") throw new Error(`hand-off transaction ${receipt.transactionHash} reverted`);
  const [pendingAfter, after] = await Promise.all([vault.read.pendingCosigner([1n]), vault.read.getAccount([1n])]);
  if (getAddress(pendingAfter) !== h.cosigner) throw new Error(`after the hand-off pendingCosigner(1) is ${pendingAfter}, expected ${h.cosigner}`);
  if (after.nextLeaf !== 1) throw new Error(`after the hand-off account 1 nextLeaf is ${after.nextLeaf}, expected 1`);
  log(`Hand-off sent (${receipt.transactionHash}). pendingCosigner(1) = ${pendingAfter}, account 1 nextLeaf = 1`);
  return receipt;
}

const ZERO = "0x0000000000000000000000000000000000000000";

/**
 * Where the hand-off stands on-chain: "accepted" (the owner is cosigner of account 1),
 * "sent" (the owner is the pending cosigner and leaf 0 is spent), or "unsent".
 */
export async function handoffState(vault: Pick<VaultLike, "read">, cosigner: Address): Promise<"accepted" | "sent" | "unsent"> {
  const [acct, pending] = await Promise.all([vault.read.getAccount([1n]), vault.read.pendingCosigner([1n])]);
  if (getAddress(acct.cosigner) === getAddress(cosigner)) return "accepted";
  if (acct.nextLeaf === 1 && getAddress(pending) === getAddress(cosigner)) return "sent";
  return "unsent";
}

/**
 * The hand-off wallet should be the same wallet that gets the admin role. A different one
 * is often a typo or a swapped clipboard. On mainnet a difference stops the run unless
 * HANDOFF_OWNER_DIFFERS_OK=1; elsewhere it only warns. Returns the warning text, if any.
 */
export function checkHandoffVsNewAdmin(h: Handoff, newAdmin: Address | undefined, mainnet: boolean, override: boolean): string | null {
  if (!newAdmin || getAddress(newAdmin) === getAddress(h.cosigner)) return null;
  const msg =
    `the treasury hand-off goes to ${h.cosigner}, but NEW_ADMIN is ${newAdmin}. Both are normally the owner wallet. ` +
    `Check both full addresses with the owner.`;
  if (mainnet && !override) throw new Error(`${msg} Nothing was sent. Set HANDOFF_OWNER_DIFFERS_OK=1 only if they are meant to differ.`);
  return `WARNING: ${msg}`;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type FactoryLike = { read: any; write: any };

/**
 * Proposes `newAdmin` as factory admin unless that is already done. Idempotent: does
 * nothing when it is already admin or already pending. Returns what the chain says after.
 */
export async function proposeAdmin(
  publicClient: any,
  factory: FactoryLike,
  deployer: Address,
  newAdmin: Address,
  log: (s: string) => void = console.log,
): Promise<{ state: "admin" | "pending"; receipt: any | null }> {
  const [admin, pending] = (await Promise.all([factory.read.admin(), factory.read.pendingAdmin()])) as [Address, Address];
  if (getAddress(admin) === getAddress(newAdmin)) {
    log(`Factory admin is already ${newAdmin}; nothing to send.`);
    return { state: "admin", receipt: null };
  }
  if (getAddress(pending) === getAddress(newAdmin)) {
    log(`Factory admin transfer to ${newAdmin} is already proposed; it must call acceptAdmin().`);
    return { state: "pending", receipt: null };
  }
  if (getAddress(admin) !== getAddress(deployer)) {
    throw new Error(`the factory admin is ${admin}, not the deployer ${deployer}; NEW_ADMIN cannot be proposed from here`);
  }
  const receipt = await publicClient.waitForTransactionReceipt({ hash: await factory.write.transferAdmin([newAdmin], { account: deployer }) });
  if (receipt.status !== "success") throw new Error(`transferAdmin transaction ${receipt.transactionHash} reverted`);
  // Read at the receipt's block: a load-balanced RPC can answer from a node one block behind.
  if (getAddress(await factory.read.pendingAdmin({ blockNumber: receipt.blockNumber })) !== getAddress(newAdmin)) throw new Error("after transferAdmin, pendingAdmin is not NEW_ADMIN");
  log(`Factory admin transfer proposed to ${newAdmin} (${receipt.transactionHash}); it must call acceptAdmin()`);
  return { state: "pending", receipt };
}

/** Opens launches unless they are already open. */
export async function openLaunchesOnce(publicClient: any, factory: FactoryLike, deployer: Address, log: (s: string) => void = console.log) {
  if (await factory.read.launchesOpen()) {
    log("Launches are already open; nothing to send.");
    return null;
  }
  const receipt = await publicClient.waitForTransactionReceipt({ hash: await factory.write.openLaunches({ account: deployer }) });
  if (receipt.status !== "success") throw new Error(`openLaunches transaction ${receipt.transactionHash} reverted`);
  log("Launches opened to everyone");
  return receipt;
}

/**
 * Next steps for the owner, printed at the end of a run that handled the hand-off. Built
 * from what the chain says, so step 2 appears only when an admin transfer is pending.
 */
export async function handoffNextSteps(
  vault: Pick<VaultLike, "read">,
  factory: FactoryLike,
  h: Handoff,
  handoffTx: Hex | null,
): Promise<string[]> {
  const owner = getAddress(h.cosigner);
  const [state, pendingCos, admin, pendingAdmin] = await Promise.all([
    handoffState(vault, owner),
    vault.read.pendingCosigner([1n]) as Promise<Address>,
    factory.read.admin() as Promise<Address>,
    factory.read.pendingAdmin() as Promise<Address>,
  ]);
  const lines = ["", `Treasury hand-off for the owner wallet ${owner}`];
  lines.push(`  hand-off transaction: ${handoffTx ?? "(sent in an earlier run, or not sent by this run)"}`);
  lines.push(`  pendingCosigner(1) = ${pendingCos}; on-chain state: ${state}`);
  if (state === "accepted") {
    lines.push("  The owner wallet is already the cosigner of account 1. Nothing to do for the treasury.");
  } else if (state === "sent") {
    lines.push(
      "  1. Right after this deploy: open the site, connect the owner wallet, open Admin and press \"Accept treasury control\"",
      "     (acceptCosigner(1)). It works for any wallet that was proposed, admin or not. Importing the treasury key file",
      "     on the Vault page with that wallet connected also offers it.",
    );
  } else {
    lines.push("  NOT SENT: account 1 is still controlled by the deployer as cosigner. The owner must take it with the recovery code.");
  }
  const n = state === "sent" ? "2. Then" : "-";
  if (getAddress(pendingAdmin) !== ZERO) {
    lines.push(
      getAddress(pendingAdmin) === owner
        ? `  ${n} press "Accept admin role" on the Admin page with the owner wallet (acceptAdmin()).`
        : `  ${n} the admin role is proposed to ${pendingAdmin}; that wallet must press "Accept admin role" on the Admin page.`,
    );
  } else if (getAddress(admin) === owner) {
    lines.push("  The owner wallet is already factory admin.");
  } else {
    lines.push(`  Factory admin stays ${admin}; no admin transfer is pending (NEW_ADMIN was not set or not sent).`);
  }
  if (state === "unsent") {
    lines.push(
      "  Until the recovery finishes the deployer wallet stays cosigner of account 1. It cannot sign for the account, but it",
      "  can create collections for account 1 while it is also factory admin. Start the recovery on the Security tab of the Vault page soon.",
    );
  } else if (state === "sent") {
    lines.push(
      "  Until step 1 the deployer wallet is still the cosigner of account 1. It cannot sign for the account (that needs",
      "  the treasury key), but it can create collections for account 1 while it is also factory admin, and the owner",
      "  cannot cancel a recovery of account 1 (cancelling needs the cosigner). Keep the recovery code offline until then.",
    );
  }
  lines.push("");
  return lines;
}
