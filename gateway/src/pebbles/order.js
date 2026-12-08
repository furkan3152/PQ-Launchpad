/**
 * Leaderboard order, shared by both stores and the claim list: more Pebbles first; on a tie,
 * the wallet whose last counted award is older (it got there first); then by address.
 */
export function compareTotals(a, b) {
  if (a.pebbles !== b.pebbles) return b.pebbles - a.pebbles;
  if (a.lastTs !== b.lastTs) return a.lastTs - b.lastTs;
  return a.wallet < b.wallet ? -1 : a.wallet > b.wallet ? 1 : 0;
}
