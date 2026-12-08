/**
 * Pebbles rules: every number that decides who earns how much lives here, so tuning is one edit.
 *
 * Pebbles (penguins gift pebbles to each other) are Qwaddle's points. They are keyed by
 * (chainId, wallet), where the wallet is the PQ account's cosigner (the ECDSA wallet that
 * sends its transactions), lowercased. Every award is one ledger row; a total is a SUM.
 *
 * Days are UTC days of the block timestamp (floor(ts / 86400)).
 */
export const RULES = Object.freeze({
  /** Opening a PQ account: once per wallet per chain. */
  accountOpen: 50,
  /** Per item minted (any collection, any price). Reserve (team) mints never count. */
  mintPerItem: 10,
  /** Items per wallet per UTC day that earn mint Pebbles. */
  mintItemsPerDay: 30,
  /** Per listing created. */
  listPerListing: 2,
  /** Listings per wallet per UTC day that earn Pebbles. */
  listingsPerDay: 10,
  /** Buyer and seller each, per sale that passes the anti-wash checks below. */
  buy: 15,
  sell: 15,
  /** A sale earns nothing below this price (wei): 0.0001 ETH. */
  tradeMinPriceWei: 100_000_000_000_000n,
  /** Pebbles-earning trades per wallet pair (either direction) per UTC day. */
  tradesPerPairPerDay: 3,
  /** Trade Pebbles (buy + sell) per wallet per UTC day. */
  tradePebblesPerDay: 300,
  /** Launching a collection; only the first `launchesCounted` launches per wallet per chain. */
  launch: 200,
  launchesCounted: 3,
  /** To the creator wallet, per item of its collection minted by another wallet. */
  creatorMintPerItem: 2,
  /** Cap on those Pebbles per collection (Pebbles, not items: 500 Pebbles = 250 items). */
  creatorMintMaxPerCollection: 500,
  /** Burning a launch pass for a launch credit. */
  burnForCredit: 20,
  /** Referrer, once per referred wallet, after it opened a PQ account and minted or traded. */
  referrer: 100,
  /**
   * A referrer earns referral Pebbles for at most this many qualifying referred wallets per
   * chain (the first ones to qualify). Later referred wallets still get their own bonus.
   */
  referralsPaidPerReferrer: 25,
  /** The referred wallet, once, at the same moment. */
  referred: 25,
  /** A wallet can bind a referrer before opening its account or within this window after. */
  referralBindWindowSec: 24 * 3600,
  /** Signed messages (referral bind, admin login) must be at most this old... */
  signatureMaxAgeSec: 10 * 60,
  /** ...and at most this far in the future (clock skew). */
  signatureMaxSkewSec: 2 * 60,
});

/** Ledger kinds, for breakdowns. */
export const KINDS = Object.freeze(["account", "mint", "list", "buy", "sell", "launch", "creator_mint", "burn", "referral", "referred", "admin"]);

export const dayOf = (ts) => Math.floor(Number(ts) / 86400);

/** RULES as plain JSON for GET /pebbles/config (bigint as a decimal string). */
export function rulesJson() {
  const out = {};
  for (const [k, v] of Object.entries(RULES)) out[k] = typeof v === "bigint" ? v.toString() : v;
  return out;
}
