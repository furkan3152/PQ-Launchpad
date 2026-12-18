// ------------------------------------------------------------------ Genesis mint cancelled (Dec 18 2026)

/**
 * The mainnet Genesis mint was cancelled on Fri Dec 18 2026: mints into the collection revert on
 * chain, every buyer was refunded in full, holders keep their NFTs. While this is true the official
 * mainnet Genesis reads as closed everywhere (mintState "ended", no GTD claim, no mint buttons or
 * countdowns); its items, minted count and marketplace stay. Other collections are unaffected.
 */
export const GENESIS_MINT_CANCELLED = true;
/** The mainnet Genesis collection the flag applies to. */
export const MAINNET_GENESIS = "0xa889977804b36f5a5953f35bad9c351aec3b737f";

export function isCancelledGenesis(c: { address: string; official?: boolean }): boolean {
  return GENESIS_MINT_CANCELLED && c.address.toLowerCase() === MAINNET_GENESIS;
}
