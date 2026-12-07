/**
 * Stores pending mint seeds of a collection inside their 256-L2-block window (about a minute
 * when the chain is busy; a batch missed there gets the fallback traits). Calls reveal() for
 * every pending batch whenever revealedBatches < commitCount. Optional: any mint, transfer,
 * listing or sale stores them too.
 *
 *   COLLECTION=0x... RPC_URL=... npx tsx scripts/reveal-keeper.ts [intervalSeconds=10] [rounds=0 (forever)]
 *
 * Keep the interval well under the window. A reveal mined in a batch's target block stores
 * nothing (it still succeeds), so each round checks that revealedBatches went up and the
 * next round sends again if it did not. Any batch that ended missed is logged once with a
 * "MISSED" line (grep for it in the logs or alerts).
 *
 * Key: its own small hot wallet, not the deployer. On a hosted worker set KEEPER_PRIVATE_KEY
 * as a secret environment variable; otherwise KEEPER_KEY_FILE is a JSON file
 * {"address","privateKey"} (default KEYS_DIR/keeper.json; KEYS_DIR defaults to
 * ~/.qwaddle-mainnet on chain 4663 and ~/.qwaddle-testnet elsewhere); create it with mode
 * 600 and fund it with a little ETH for gas only. Only on the testnet (46630), if that file
 * is missing, KEYS_DIR/deployer.json is used with a warning. Off the testnet the keeper
 * refuses a key whose address is the deployer's (KEYS_DIR/deployer.json, or DEPLOYER_ADDRESS
 * when set). reveal() is public, so any funded wallet works; the key is never printed.
 *
 * RPC_URL defaults to the testnet RPC. Without RPC_URL the keeper checks that COLLECTION
 * has code there and stops if not (a mainnet collection needs RPC_URL set). Set
 * EXPECT_CHAIN_ID (e.g. 4663) to make it stop when the RPC is on another chain.
 *
 * Running it as a long-lived process: it loops forever with rounds=0 and survives RPC
 * errors (each round catches and logs). Run it under a supervisor that restarts it, e.g.
 *   systemd:  Restart=always, Environment=COLLECTION=... RPC_URL=... KEEPER_KEY_FILE=...,
 *             ExecStart=/usr/bin/env npx tsx scripts/reveal-keeper.ts 10
 *   or pm2:   pm2 start "npx tsx scripts/reveal-keeper.ts 10" --name reveal-keeper
 * Set NODE_USE_ENV_PROXY=1 when the RPC is reached through an HTTP proxy. Watch the logs
 * for "error" and "MISSED", and keep an eye on the keeper's balance.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = process.env.RPC_URL || "https://rpc.testnet.chain.robinhood.com";
const col = process.env.COLLECTION as Hex;
if (!col) throw new Error("set COLLECTION");
const [intervalArg, roundsArg] = process.argv.slice(2);
const interval = Number(intervalArg ?? 10) * 1000;
const rounds = Number(roundsArg ?? 0);
const abi = parseAbi([
  "function reveal(uint256)",
  "function revealedBatches() view returns (uint256)",
  "function commitCount() view returns (uint256)",
  "function commitOf(uint256) view returns (uint256 firstId, uint256 targetBlock, bytes32 seed, bool missed)",
]);
const transport = http(RPC);
const pc = createPublicClient({ transport });
const chainId = await pc.getChainId();
if (process.env.EXPECT_CHAIN_ID && Number(process.env.EXPECT_CHAIN_ID) !== chainId) {
  throw new Error(`RPC is on chain ${chainId}, EXPECT_CHAIN_ID is ${process.env.EXPECT_CHAIN_ID}`);
}
if (!process.env.RPC_URL && !(await pc.getCode({ address: col }))) {
  throw new Error(`COLLECTION has no code on the default testnet RPC; set RPC_URL (and EXPECT_CHAIN_ID) for its chain`);
}
const DIR = process.env.KEYS_DIR || join(homedir(), chainId === 4663 ? ".qwaddle-mainnet" : ".qwaddle-testnet");

function loadKey(): Hex {
  // Hosted runs (e.g. a Render background worker) pass the key as a secret env var.
  const fromEnv = process.env.KEEPER_PRIVATE_KEY?.trim();
  if (fromEnv) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(fromEnv)) throw new Error("KEEPER_PRIVATE_KEY is not a 32-byte hex key");
    return fromEnv as Hex;
  }
  let keyFile = process.env.KEEPER_KEY_FILE ?? join(DIR, "keeper.json");
  if (!existsSync(keyFile)) {
    if (chainId !== 46630 || process.env.KEEPER_KEY_FILE) throw new Error(`keeper key file not found: ${keyFile}`);
    keyFile = join(DIR, "deployer.json");
    console.warn(`WARNING: no keeper key; using the deployer key ${keyFile} (testnet only)`);
  }
  return JSON.parse(readFileSync(keyFile, "utf8")).privateKey as Hex;
}
const account = privateKeyToAccount(loadKey());
if (chainId !== 46630) {
  // The keeper key sits on a long-running host; it must not be the deployer key.
  const deployers = new Set<string>();
  if (process.env.DEPLOYER_ADDRESS) deployers.add(process.env.DEPLOYER_ADDRESS.toLowerCase());
  const depFile = join(DIR, "deployer.json");
  if (existsSync(depFile)) {
    const d = JSON.parse(readFileSync(depFile, "utf8")) as { address?: string; privateKey?: Hex };
    if (d.address) deployers.add(d.address.toLowerCase());
    if (d.privateKey) deployers.add(privateKeyToAccount(d.privateKey).address.toLowerCase());
  }
  if (deployers.has(account.address.toLowerCase())) {
    throw new Error(`the keeper key is the deployer key (${account.address}); use its own small key on chain ${chainId}`);
  }
}
const wc = createWalletClient({ transport, account, chain: { id: chainId } as never });
console.log(new Date().toISOString(), `keeper ${account.address} on chain ${chainId}, collection ${col}, every ${interval / 1000}s`);

// Batches below this index were already checked for a missed window.
let checked = await pc.readContract({ address: col, abi, functionName: "revealedBatches" });
async function reportMissed(upTo: bigint) {
  for (; checked < upTo; checked++) {
    const [firstId, targetBlock, , missed] = await pc.readContract({ address: col, abi, functionName: "commitOf", args: [checked] });
    if (missed) {
      console.log(
        new Date().toISOString(),
        `MISSED: batch ${checked} (first token ${firstId}, target block ${targetBlock}) missed its window and uses the fallback traits`,
      );
    }
  }
}

for (let i = 0; rounds === 0 || i < rounds; i++) {
  try {
    const [done, total] = await Promise.all([
      pc.readContract({ address: col, abi, functionName: "revealedBatches" }),
      pc.readContract({ address: col, abi, functionName: "commitCount" }),
    ]);
    if (done < total) {
      const hash = await wc.writeContract({ address: col, abi, functionName: "reveal", args: [total - done] });
      const r = await pc.waitForTransactionReceipt({ hash });
      const after = await pc.readContract({ address: col, abi, functionName: "revealedBatches", blockNumber: r.blockNumber });
      console.log(new Date().toISOString(), `revealed ${done}->${after} of ${total}`, r.status, hash);
      await reportMissed(after);
    } else {
      await reportMissed(done);
      console.log(new Date().toISOString(), `all ${total} batches stored`);
    }
  } catch (e) {
    console.log(new Date().toISOString(), "error", (e as Error).message.split("\n")[0]);
  }
  await new Promise((r) => setTimeout(r, interval));
}
