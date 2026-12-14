/**
 * Genesis mint price: the ETH amount for a USD target (default 0.70 USD, the Genesis
 * "platform fee" that is its on-chain mint price; 0.00048 ETH for the Dec 18 plan), from several
 * independent ETH/USD sources. Read-only; sends nothing.
 *
 *   NODE_USE_ENV_PROXY=1 NODE_NO_WARNINGS=1 npx tsx scripts/genesis-price.ts [usd=0.70]
 *
 * Sources: Coinbase spot, Kraken last trade, and the Alchemy Prices API when
 * ALCHEMY_PRICES_URL is set (its base URL without a key, e.g. the Robinhood Chain mainnet
 * Alchemy host + /prices/v1, where the environment's proxy adds the key; the key is never
 * read here). Needs at least two answers and refuses if any two differ by more than 2%. The
 * price uses the LOWEST source price (so the mint is at least the USD target by every
 * source), rounded UP to 5 significant digits. Prints GENESIS_PRICE_ETH=<value> for
 * scripts/deploy.ts.
 *
 * Env: ALCHEMY_PRICES_URL (optional, no default), MAX_SPREAD (default 0.02, 0 .. 0.1).
 * Only the Alchemy answer is checked for age; Coinbase and Kraken are live quotes.
 */
import { formatEther } from "viem";

const usd = process.argv[2] ?? "0.70";
if (!/^\d+(\.\d{1,6})?$/.test(usd) || Number(usd) <= 0) throw new Error(`bad USD amount: ${usd}`);
const maxSpread = Number(process.env.MAX_SPREAD || "0.02");
// A non-number would make every spread pass (x > NaN is false).
if (!Number.isFinite(maxSpread) || maxSpread < 0 || maxSpread > 0.1) throw new Error(`MAX_SPREAD must be a number from 0 to 0.1: ${process.env.MAX_SPREAD}`);
const alchemy = process.env.ALCHEMY_PRICES_URL?.replace(/\/+$/, "");

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const sources: Record<string, () => Promise<string>> = {
  ...(alchemy ? { alchemy: async () => {
    const j = await getJson(`${alchemy}/tokens/by-symbol?symbols=ETH`);
    const p = j.data?.[0]?.prices?.find((x: { currency: string }) => x.currency === "usd");
    if (!p) throw new Error(j.data?.[0]?.error ?? "no usd price");
    const age = Date.now() - Date.parse(p.lastUpdatedAt);
    if (!(age < 15 * 60_000)) throw new Error(`stale price (${p.lastUpdatedAt})`);
    return String(p.value);
  } } : {}),
  coinbase: async () => String((await getJson("https://api.coinbase.com/v2/prices/ETH-USD/spot")).data.amount),
  kraken: async () => {
    const j = await getJson("https://api.kraken.com/0/public/Ticker?pair=ETHUSD");
    if (j.error?.length) throw new Error(j.error.join(", "));
    const [pair] = Object.values(j.result) as { c: string[] }[];
    return pair!.c[0]!;
  },
};

/** Decimal string to integer micro-units (6 decimals), exact. */
function micro(v: string): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(v.trim());
  if (!m) throw new Error(`not a decimal: ${v}`);
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0").slice(0, 6));
}

const results = await Promise.all(
  Object.entries(sources).map(async ([name, f]) => {
    try {
      const v = await f();
      const p = micro(v);
      if (p <= 0n) throw new Error(`non-positive price ${v}`);
      return { name, price: p, raw: v };
    } catch (e) {
      console.log(`  ${name.padEnd(9)} FAILED: ${(e as Error).message.split("\n")[0]}`);
      return null;
    }
  }),
);
const ok = results.filter((r): r is NonNullable<typeof r> => r !== null);
for (const r of ok) console.log(`  ${r.name.padEnd(9)} ETH/USD ${r.raw}`);
if (ok.length < 2) {
  console.error(`REFUSED: only ${ok.length} source(s) answered; need at least 2.`);
  process.exit(1);
}
const prices = ok.map((r) => r.price);
const lo = prices.reduce((a, b) => (b < a ? b : a));
const hi = prices.reduce((a, b) => (b > a ? b : a));
const spread = Number(hi - lo) / Number(lo);
console.log(`  spread    ${(spread * 100).toFixed(3)}% (max ${(maxSpread * 100).toFixed(1)}%)`);
if (spread > maxSpread) {
  console.error("REFUSED: sources differ by more than the allowed spread.");
  process.exit(1);
}

// wei = ceil(usd * 1e18 / lowestPrice), then rounded up to 5 significant digits.
const usdMicro = micro(usd);
let wei = (usdMicro * 10n ** 18n + lo - 1n) / lo;
const digits = wei.toString().length;
if (digits > 5) {
  const unit = 10n ** BigInt(digits - 5);
  wei = ((wei + unit - 1n) / unit) * unit;
}
const atLow = Number(wei * lo) / 1e24;
const atHigh = Number(wei * hi) / 1e24;
console.log(`\n${usd} USD at the lowest source price = ${formatEther(wei)} ETH (${wei} wei)`);
console.log(`  worth ${atLow.toFixed(4)} .. ${atHigh.toFixed(4)} USD across sources, at ${new Date().toISOString()}`);
console.log(`\nGENESIS_PRICE_ETH=${formatEther(wei)}`);
