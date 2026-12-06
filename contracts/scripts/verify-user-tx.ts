/**
 * Independently re-checks the post-quantum parts of real testnet transactions:
 * decodes the calldata, rebuilds the signed digest off-chain and runs the LMS verifier
 * from @qwaddle/pq-signer on it. Nothing is mocked: every byte comes from the chain.
 *
 *   npx tsx scripts/verify-user-tx.ts <txHash> [...]
 */
import { readFileSync } from "node:fs";
import { createPublicClient, decodeEventLog, decodeFunctionData, http, keccak256, type Hex } from "viem";
import { lmsVerify, opDigest, QWADDLE_SIG_LENGTH } from "@qwaddle/pq-signer";
import { vaultAbi } from "../../app/src/abi.generated.ts";

const pc = createPublicClient({ transport: http(process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com") });
const chainId = BigInt(await pc.getChainId());
const dep = JSON.parse(readFileSync(new URL(`../../app/public/deployments/${chainId}.json`, import.meta.url), "utf8"));
const vault = dep.vault as Hex;
const b = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
const leafOf = (sig: Hex) => parseInt(sig.slice(2, 10), 16);
const OPS = ["", "Open", "WithdrawEth", "UnvaultNft", "TransferNft", "List", "Cancel", "RotateKey", "SetCosigner", "CancelRecovery", "StartRecovery", "RotateRecovery"];

async function eventsOf(hash: Hex) {
  const r = await pc.getTransactionReceipt({ hash });
  return { r, ev: r.logs.filter((l) => l.address.toLowerCase() === vault.toLowerCase()).map((l) => { try { return decodeEventLog({ abi: vaultAbi, ...l }); } catch { return null; } }).filter(Boolean) as any[] };
}

async function checkExecute(hash: Hex, label = "") {
  const tx = await pc.getTransaction({ hash });
  const { functionName, args } = decodeFunctionData({ abi: vaultAbi, data: tx.input });
  if (functionName !== "execute") return console.log(label, hash, "is", functionName);
  const [accountId, opType, opData, deadline, sig] = args as [bigint, number, Hex, bigint, Hex];
  // Public RPCs keep little history, so read the account now and refuse if its key changed since.
  const acct: any = await pc.readContract({ address: vault, abi: vaultAbi, functionName: "getAccount", args: [accountId] });
  const rotated = await pc.getLogs({ address: vault, event: vaultAbi.find((x: any) => x.name === "KeyRotated" && x.type === "event") as any, args: { accountId } as any, fromBlock: tx.blockNumber! });
  if (rotated.length) return console.log(label, "key rotated since this tx; cannot check against the current key");
  const leaf = leafOf(sig);
  const digest = opDigest({ chainId, vault, accountId, keyEpoch: BigInt(acct.keyEpoch), leaf, opType, deadline, opData: b(opData) });
  const pub = b(`0x0000000600000003${acct.main.I.slice(2)}${acct.main.T.slice(2)}`); // LMS H10 / LMOTS W4 || I || T
  const ok = lmsVerify(pub, digest, b(sig));
  const tampered = b(sig); tampered[100] ^= 1;
  console.log(`${label}execute ${OPS[opType]} account #${accountId} leaf ${leaf}: sig ${(sig.length - 2) / 2} bytes (expected ${QWADDLE_SIG_LENGTH}), deadline ${deadline}, cosigner=sender ${acct.cosigner.toLowerCase() === tx.from.toLowerCase()}, LMS verify off-chain: ${ok}, 1-bit tampered sig verifies: ${lmsVerify(pub, digest, tampered)}`);
}

for (const hash of process.argv.slice(2) as Hex[]) {
  const tx = await pc.getTransaction({ hash });
  const { r, ev } = await eventsOf(hash);
  console.log(`\n== ${hash}\nfrom ${tx.from} to ${tx.to} status ${r.status} block ${r.blockNumber}`);
  for (const e of ev) console.log("  event", e.eventName, JSON.stringify(e.args, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  if (tx.to?.toLowerCase() !== vault.toLowerCase()) continue;
  const { functionName, args } = decodeFunctionData({ abi: vaultAbi, data: tx.input });
  if (functionName === "openAccount") {
    const [mainPub, recPub, mainPop, recPop] = args as Hex[];
    // Both proofs sign one digest that binds the main key, the recovery key and the sending wallet.
    const digest = await pc.readContract({ address: vault, abi: vaultAbi, functionName: "openPopDigest", args: [mainPub, recPub, tx.from] });
    const otherWallet = await pc.readContract({ address: vault, abi: vaultAbi, functionName: "openPopDigest", args: [mainPub, recPub, "0x000000000000000000000000000000000000dEaD"] });
    for (const [name, pub, pop] of [["main", mainPub, mainPop], ["recovery", recPub, recPop]] as const) {
      const ok = lmsVerify(b(pub), b(digest), b(pop));
      console.log(`  ${name} key: pub ${(pub.length - 2) / 2} bytes, LMS type ${parseInt(pub.slice(2, 10), 16)} / LMOTS type ${parseInt(pub.slice(10, 18), 16)}, PoP leaf ${leafOf(pop)} ${(pop.length - 2) / 2} bytes, LMS verify off-chain: ${ok}, same sig for another wallet verifies: ${lmsVerify(b(pub), b(otherWallet), b(pop))}`);
    }
  } else if (functionName === "execute") {
    await checkExecute(hash, "  ");
  } else if (functionName === "buy") {
    const [listingId] = args as [bigint];
    const logs = await pc.getLogs({ address: vault, event: vaultAbi.find((x: any) => x.name === "Listed" && x.type === "event") as any, args: { listingId } as any, fromBlock: BigInt(dep.deployBlock) });
    for (const l of logs) await checkExecute(l.transactionHash!, `  seller's listing tx ${l.transactionHash}\n    `);
  }
}
