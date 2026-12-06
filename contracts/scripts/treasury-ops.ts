/**
 * Operator actions for a deployed vault: admin handover and treasury withdrawals.
 *
 *   npx tsx scripts/treasury-ops.ts status
 *   npx tsx scripts/treasury-ops.ts transfer-admin <address>
 *   npx tsx scripts/treasury-ops.ts withdraw <address> [amountWei|all]
 *
 * Env: RPC_URL, KEYS_DIR (default ~/.qwaddle-testnet). KEYS_DIR holds deployer.json
 * (the admin and treasury cosigner EOA) and treasury.json (LMS master secrets). Every
 * treasury leaf that is signed is recorded in KEYS_DIR/treasury-leaves.json before the
 * transaction is sent, and a leaf is never signed twice. Treasury trees are derived per
 * vault address, so the record is kept per vault. Signed ops expire after 30 minutes.
 * Secrets are never printed.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPublicClient, createWalletClient, encodeAbiParameters, http, isAddress, parseEventLogs, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { KeyPurpose, OpType, buildTree, opDigest } from "@qwaddle/pq-signer";
import { factoryAbi, vaultAbi } from "../../app/src/abi.generated.ts";

const DIR = process.env.KEYS_DIR ?? join(homedir(), ".qwaddle-testnet");
const RPC = process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const read = (f: string) => JSON.parse(readFileSync(join(DIR, f), "utf8"));

const transport = http(RPC);
const pc = createPublicClient({ transport });
const chainId = BigInt(await pc.getChainId());
const dep = JSON.parse(readFileSync(new URL(`../../app/public/deployments/${chainId}.json`, import.meta.url), "utf8")) as {
  vault: Hex;
  factory: Hex;
};
const deployer = privateKeyToAccount(read("deployer.json").privateKey);
const wc = createWalletClient({ transport, account: deployer, chain: { id: Number(chainId) } as never });

const TREASURY = 1n;
const LEAVES_FILE = join(DIR, "treasury-leaves.json");

async function send(hash: Promise<Hex>) {
  const h = await hash;
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error(`tx reverted: ${h}`);
  console.log("tx", h);
}

async function status() {
  const [admin, pending, open, acct] = await Promise.all([
    pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "admin" }),
    pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "pendingAdmin" }),
    pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "launchesOpen" }),
    pc.readContract({ address: dep.vault, abi: vaultAbi, functionName: "getAccount", args: [TREASURY] }),
  ]);
  console.log({ chainId, vault: dep.vault, admin, pendingAdmin: pending, launchesOpen: open, treasury: { cosigner: acct.cosigner, nextLeaf: acct.nextLeaf, balanceWei: acct.balance.toString() } });
}

async function withdraw(to: Hex, amountArg: string) {
  const t = read("treasury.json");
  const key = buildTree(Uint8Array.from(Buffer.from(t.mainSecret.slice(2), "hex")), KeyPurpose.Main, chainId, dep.vault, 0n);
  if (toHex(key.publicKey()).toLowerCase() !== t.TREASURY_MAIN_PUB.toLowerCase()) throw new Error("treasury key mismatch");
  const acct = await pc.readContract({ address: dep.vault, abi: vaultAbi, functionName: "getAccount", args: [TREASURY] });
  if (acct.cosigner.toLowerCase() !== deployer.address.toLowerCase()) throw new Error("deployer is not the treasury cosigner");
  const amount = amountArg === "all" ? acct.balance : BigInt(amountArg);
  if (amount === 0n || amount > acct.balance) throw new Error(`bad amount; treasury holds ${acct.balance} wei`);

  const record: Record<string, number[]> = existsSync(LEAVES_FILE) ? JSON.parse(readFileSync(LEAVES_FILE, "utf8")) : {};
  const vaultKey = dep.vault.toLowerCase();
  const used = record[vaultKey] ?? [];
  const leaf = Math.max(acct.nextLeaf, used.length ? Math.max(...used) + 1 : 0);
  if (leaf >= 1024) throw new Error("treasury key exhausted; rotate it");
  record[vaultKey] = [...used, leaf];
  writeFileSync(LEAVES_FILE, JSON.stringify(record, null, 2), { mode: 0o600 });

  const opData = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, amount]);
  const now = (await pc.getBlock({ blockTag: "latest" })).timestamp;
  const deadline = now + 30n * 60n;
  const digest = opDigest({ chainId, vault: dep.vault, accountId: TREASURY, keyEpoch: BigInt(acct.keyEpoch), leaf, opType: OpType.WithdrawEth, deadline, opData: Buffer.from(opData.slice(2), "hex") });
  const sig = toHex(key.sign(leaf, digest));
  const hash = await wc.writeContract({ address: dep.vault, abi: vaultAbi, functionName: "execute", args: [TREASURY, OpType.WithdrawEth, opData, deadline, sig] });
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
  const failed = parseEventLogs({ abi: vaultAbi, eventName: "OpFailed", logs: r.logs });
  if (failed.length) throw new Error(`withdrawal failed inside the vault (leaf ${leaf} is spent): ${failed[0]!.args.reason}`);
  console.log("tx", hash);
  console.log(`withdrew ${amount} wei to ${to} with leaf ${leaf}`);
}

const [cmd, arg, arg2] = process.argv.slice(2);
if (cmd === "status") await status();
else if (cmd === "transfer-admin" && arg && isAddress(arg)) {
  await send(wc.writeContract({ address: dep.factory, abi: factoryAbi, functionName: "transferAdmin", args: [arg] }));
  await status();
} else if (cmd === "withdraw" && arg && isAddress(arg)) {
  await withdraw(arg, arg2 ?? "all");
  await status();
} else {
  console.error("usage: status | transfer-admin <address> | withdraw <address> [amountWei|all]");
  process.exit(1);
}
