/**
 * Stores pending mint seeds of a collection inside their 256-L2-block window (about a minute
 * when the chain is busy; a batch missed there gets the fallback traits). Calls reveal() for
 * every pending batch whenever revealedBatches < commitCount. Optional: any mint, transfer,
 * listing or sale stores them too.
 *
 *   COLLECTION=0x... npx tsx scripts/reveal-keeper.ts [intervalSeconds=300] [rounds=0 (forever)]
 *
 * Env: RPC_URL, KEYS_DIR (default ~/.qwaddle-testnet, uses deployer.json). reveal() is
 * public, so any funded wallet works; the key is never printed.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const DIR = process.env.KEYS_DIR ?? join(homedir(), ".qwaddle-testnet");
const col = process.env.COLLECTION as Hex;
if (!col) throw new Error("set COLLECTION");
const [intervalArg, roundsArg] = process.argv.slice(2);
const interval = Number(intervalArg ?? 300) * 1000;
const rounds = Number(roundsArg ?? 0);
const abi = parseAbi(["function reveal(uint256)", "function revealedBatches() view returns (uint256)", "function commitCount() view returns (uint256)"]);
const transport = http(RPC);
const pc = createPublicClient({ transport });
const account = privateKeyToAccount(JSON.parse(readFileSync(join(DIR, "deployer.json"), "utf8")).privateKey);
const wc = createWalletClient({ transport, account, chain: { id: await pc.getChainId() } as never });

for (let i = 0; rounds === 0 || i < rounds; i++) {
  try {
    const [done, total] = await Promise.all([
      pc.readContract({ address: col, abi, functionName: "revealedBatches" }),
      pc.readContract({ address: col, abi, functionName: "commitCount" }),
    ]);
    if (done < total) {
      const hash = await wc.writeContract({ address: col, abi, functionName: "reveal", args: [total - done] });
      const r = await pc.waitForTransactionReceipt({ hash });
      console.log(new Date().toISOString(), `revealed ${done}->${total}`, r.status, hash);
    } else console.log(new Date().toISOString(), `all ${total} batches stored`);
  } catch (e) {
    console.log(new Date().toISOString(), "error", (e as Error).message.split("\n")[0]);
  }
  await new Promise((r) => setTimeout(r, interval));
}
