/**
 * Pebbles test helpers: stores to run against, and a fake chain RPC.
 *
 * Every Pebbles test runs against the in-memory store, and also against Postgres when
 * PEBBLES_TEST_DATABASE_URL is set (its pebbles_* tables are DROPPED: never point it at a real
 * database). Run those with --test-concurrency=1 (npm run test:pg).
 */
import { encodeEventTopics, encodeAbiParameters } from "viem";
import { createMemoryStore } from "../src/pebbles/store-memory.js";
import { createPgStore } from "../src/pebbles/store-pg.js";
import { loadPebblesConfig } from "../src/pebbles/config.js";

export const PG_URL = process.env.PEBBLES_TEST_DATABASE_URL || "";

/** [{ name, make }]; make() returns a fresh, initialised, empty store. */
export const STORES = [
  { name: "memory", make: async () => createMemoryStore() },
  ...(PG_URL
    ? [
        {
          name: "postgres",
          make: async () => {
            const s = createPgStore({ databaseUrl: PG_URL, poolMax: 4 });
            await s._dropAll();
            await s.init();
            return s;
          },
        },
      ]
    : []),
];

export const VAULT = "0x00000000000000000000000000000000000000aa";
export const FACTORY = "0x00000000000000000000000000000000000000fa";
export const CHAIN = 46630;

export function pebblesCfg(env = {}) {
  return loadPebblesConfig({
    PEBBLES_CHAINS: JSON.stringify([{ chainId: CHAIN, name: "testnet", rpc: "http://fake-rpc.local/", vault: VAULT, factory: FACTORY, deployBlock: 100 }]),
    PEBBLES_TESTNET_CUTOFF: "1796932800",
    PEBBLES_CONFIRMATIONS: "20",
    PEBBLES_CHUNK_BLOCKS: "2000",
    PEBBLES_CHUNK_PAUSE_MS: "0",
    PEBBLES_CACHE_MS: "0",
    ...env,
  });
}

export const W = (n) => "0x" + n.toString(16).padStart(40, "0");
export const TX = (n) => "0x" + n.toString(16).padStart(64, "0");

/** An encoded log, as eth_getLogs returns it. */
export function encodeLog(abi, eventName, args, { address, block, logIndex, txHash }) {
  const item = abi.find((e) => e.name === eventName);
  const topics = encodeEventTopics({ abi, eventName, args });
  const plain = item.inputs.filter((i) => !i.indexed);
  const data = encodeAbiParameters(plain, plain.map((i) => args[i.name]));
  return { address, topics, data, blockNumber: "0x" + block.toString(16), logIndex: "0x" + logIndex.toString(16), transactionHash: txHash, removed: false };
}

/**
 * A fake chain RPC as a fetch replacement. `logs` is a mutable array of encoded logs; block
 * timestamps are 1_796_000_000 + block (seconds). `failNext` makes the next N calls fail.
 */
export function fakeChain({ head = 10_000, chainId = CHAIN, logs = [], tsOf = (b) => 1_796_000_000 + b } = {}) {
  const st = { head, logs, calls: [], failNext: 0, rangeLimit: Infinity };
  const fetchImpl = async (url, init) => {
    const req = JSON.parse(init.body);
    st.calls.push(req);
    const reply = (body) => new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, ...body }), { status: 200, headers: { "content-type": "application/json" } });
    if (st.failNext > 0) {
      st.failNext--;
      return new Response("busy", { status: 503 });
    }
    switch (req.method) {
      case "eth_chainId":
        return reply({ result: "0x" + chainId.toString(16) });
      case "eth_blockNumber":
        return reply({ result: "0x" + st.head.toString(16) });
      case "eth_getBlockByNumber": {
        const b = Number(req.params[0]);
        return reply({ result: b > st.head ? null : { number: req.params[0], timestamp: "0x" + tsOf(b).toString(16) } });
      }
      case "eth_getLogs": {
        const f = req.params[0];
        const from = Number(f.fromBlock);
        const to = Number(f.toBlock);
        if (to - from + 1 > st.rangeLimit) return reply({ error: { code: -32005, message: "query exceeds max block range" } });
        const addrs = (Array.isArray(f.address) ? f.address : [f.address]).map((a) => a.toLowerCase());
        const t0 = f.topics?.[0];
        const want = t0 === undefined || t0 === null ? null : Array.isArray(t0) ? t0 : [t0];
        const out = st.logs.filter((l) => {
          const b = Number(l.blockNumber);
          return b >= from && b <= to && addrs.includes(l.address.toLowerCase()) && (!want || want.includes(l.topics[0]));
        });
        return reply({ result: out });
      }
      default:
        return reply({ error: { code: -32601, message: "nope" } });
    }
  };
  return { fetchImpl, st };
}
