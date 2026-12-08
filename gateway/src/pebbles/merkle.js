/**
 * Claim list: the top N wallets of a season plus event winners, as an OpenZeppelin
 * StandardMerkleTree over ["address"] (leaf = keccak256(keccak256(abi.encode(address)))),
 * verifiable on-chain with MerkleProof.verify.
 */
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress } from "viem";

/**
 * totals: leaderboard rows in order ({ wallet, pebbles, banned }); winners: [{ label, addresses }];
 * top: how many leaderboard wallets to take; skip: wallets never taken from the leaderboard
 * (wallets on an excludeLabels list). Banned wallets are left out everywhere. Event
 * winners are taken first and skipped when walking the leaderboard, so the list holds
 * exactly `top` leaderboard wallets plus every (unbanned) winner, with no duplicates.
 */
export function buildClaimList({ totals, winners, top, banned, skip = new Set() }) {
  const isBanned = (w) => banned.has(w);
  const chosen = new Map(); // wallet -> source
  const excluded = [];
  for (const list of winners) {
    for (const raw of list.addresses) {
      const w = raw.toLowerCase();
      if (isBanned(w)) excluded.push({ wallet: w, source: `event:${list.label}`, reason: "banned" });
      else if (!chosen.has(w)) chosen.set(w, `event:${list.label}`);
    }
  }
  const fromBoard = [];
  for (const t of totals) {
    if (fromBoard.length >= top) break;
    if (t.pebbles <= 0 || t.banned || isBanned(t.wallet) || chosen.has(t.wallet)) continue;
    if (skip.has(t.wallet)) {
      excluded.push({ wallet: t.wallet, source: "pebbles", reason: "on an excluded list" });
      continue;
    }
    fromBoard.push({ wallet: t.wallet, pebbles: t.pebbles });
    chosen.set(t.wallet, "pebbles");
  }
  const addresses = [...chosen.keys()];
  return { addresses, fromBoard, winnersCount: addresses.length - fromBoard.length, excluded };
}

export function merkle(addresses) {
  if (!addresses.length) throw new Error("empty claim list");
  const tree = StandardMerkleTree.of(
    addresses.map((a) => [getAddress(a)]),
    ["address"],
  );
  const proofs = {};
  for (const [i, v] of tree.entries()) proofs[v[0].toLowerCase()] = tree.getProof(i);
  return { root: tree.root, proofs, dump: tree.dump() };
}

/** Proofs of every address (lowercased) of a stored dump. */
export function proofsFromDump(dump) {
  const tree = StandardMerkleTree.load(dump);
  const proofs = {};
  for (const [i, v] of tree.entries()) proofs[v[0].toLowerCase()] = tree.getProof(i);
  return { root: tree.root, proofs };
}
