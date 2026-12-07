/**
 * Read-only pre-flight checks of Robinhood Chain mainnet (4663) RPC endpoints. Sends no
 * transaction and needs no key.
 *
 *   NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1 npx tsx scripts/mainnet-check.ts [rpcUrl ...]
 *
 * Default endpoint: the public RPC https://rpc.mainnet.chain.robinhood.com. Pass other
 * endpoints as arguments, or set ALCHEMY_RPC_URL to a keyless provider base URL (the
 * environment's proxy adds the key) to check it as well. Checks per endpoint, all pinned to
 * one block: eth_chainId = 4663; ArbSys (0x64) arbBlockNumber() matches the block and
 * arbBlockHash(n-1) answers and equals the block's parent hash, while arbBlockHash(n) and
 * arbBlockHash(n-257) revert (the collection's reveal window relies on exactly this);
 * Multicall3 has code; the Cancun opcodes the contracts are compiled for (PUSH0, TLOAD,
 * MCOPY) execute; gas price; and the latest block is fresh. Exits 1 if any check fails.
 */
import { createPublicClient, encodeFunctionData, http, parseAbi, type Hex, type PublicClient } from "viem";

const PUBLIC = "https://rpc.mainnet.chain.robinhood.com";
const urls = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [...(process.env.ALCHEMY_RPC_URL ? [process.env.ALCHEMY_RPC_URL] : []), PUBLIC];
const ARBSYS = "0x0000000000000000000000000000000000000064" as const;
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const arbSys = parseAbi(["function arbBlockNumber() view returns (uint256)", "function arbBlockHash(uint256) view returns (bytes32)"]);
const MAX_AGE_S = Number(process.env.MAX_BLOCK_AGE ?? 60);

/** Never print an endpoint's path: it may hold a key. */
const label = (u: string) => new URL(u).host;

let failed = 0;
function check(name: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`  [${ok ? "ok" : "FAIL"}] ${name}: ${detail}`);
}

async function reverts(pc: PublicClient, data: Hex, blockNumber: bigint) {
  try {
    const r = await pc.call({ to: ARBSYS, data, blockNumber });
    return { reverted: false, detail: `returned ${r.data}` };
  } catch (e) {
    return { reverted: true, detail: `reverted (${(e as Error).message.split("\n")[0]!.slice(0, 80)})` };
  }
}

const heads: Record<string, bigint> = {};
for (const url of urls) {
  console.log(`\n${label(url)}`);
  const pc = createPublicClient({ transport: http(url, { timeout: 20_000, retryCount: 1 }) }) as PublicClient;
  try {
    const chainId = await pc.getChainId();
    check("eth_chainId", chainId === 4663, `${chainId} (0x${chainId.toString(16)})`);

    const block = await pc.getBlock({ blockTag: "latest" });
    const n = block.number!;
    heads[label(url)] = n;
    const age = Math.floor(Date.now() / 1000) - Number(block.timestamp);
    check("latest block fresh", age <= MAX_AGE_S, `block ${n}, ${age}s old (max ${MAX_AGE_S}s)`);

    const arbN = await pc.readContract({ address: ARBSYS, abi: arbSys, functionName: "arbBlockNumber", blockNumber: n });
    check("ArbSys.arbBlockNumber()", arbN === n || arbN === n + 1n, `${arbN} at block ${n}`);
    // Inside eth_call the executing block is arbN; the window is [arbN-256, arbN-1].
    const prev = await pc.readContract({ address: ARBSYS, abi: arbSys, functionName: "arbBlockHash", args: [arbN - 1n], blockNumber: n });
    const prevBlock = await pc.getBlock({ blockNumber: arbN - 1n });
    check("ArbSys.arbBlockHash(n-1)", prev === prevBlock.hash, `${prev}${prev === prevBlock.hash ? " = eth_getBlock hash" : ` != ${prevBlock.hash}`}`);
    const oldest = await pc.readContract({ address: ARBSYS, abi: arbSys, functionName: "arbBlockHash", args: [arbN - 256n], blockNumber: n }).catch(() => null);
    check("ArbSys.arbBlockHash(n-256)", oldest !== null && oldest !== `0x${"0".repeat(64)}`, `${oldest ?? "reverted"}`);
    const cur = await reverts(pc, encodeFunctionData({ abi: arbSys, functionName: "arbBlockHash", args: [arbN] }), n);
    check("ArbSys.arbBlockHash(n) reverts", cur.reverted, cur.detail);
    const old = await reverts(pc, encodeFunctionData({ abi: arbSys, functionName: "arbBlockHash", args: [arbN - 257n] }), n);
    check("ArbSys.arbBlockHash(n-257) reverts", old.reverted, old.detail);

    const mc = await pc.getCode({ address: MULTICALL3 });
    check("Multicall3 code", !!mc && mc.length > 2, `${mc ? (mc.length - 2) / 2 : 0} bytes`);

    // Init code: PUSH0 TLOAD POP; PUSH1 1 PUSH0 PUSH0 MCOPY; STOP. Reverts if any opcode is missing.
    try {
      await pc.call({ data: "0x5f5c506001 5f5f5e00".replace(/ /g, "") as Hex, blockNumber: n });
      check("Cancun opcodes (PUSH0/TLOAD/MCOPY)", true, "executed");
    } catch (e) {
      check("Cancun opcodes (PUSH0/TLOAD/MCOPY)", false, (e as Error).message.split("\n")[0]!);
    }

    const gp = await pc.getGasPrice();
    check("eth_gasPrice", gp > 0n, `${Number(gp) / 1e9} gwei; baseFee ${block.baseFeePerGas !== null && block.baseFeePerGas !== undefined ? Number(block.baseFeePerGas) / 1e9 : "?"} gwei`);
  } catch (e) {
    check("endpoint", false, (e as Error).message.split("\n")[0]!);
  }
}

const hs = Object.values(heads);
if (hs.length > 1) {
  const spread = hs.reduce((a, b) => (b > a ? b : a)) - hs.reduce((a, b) => (b < a ? b : a));
  console.log(`\nHeads: ${Object.entries(heads).map(([k, v]) => `${k}=${v}`).join(", ")} (spread ${spread} blocks)`);
}
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
