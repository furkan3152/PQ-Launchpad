/**
 * Reserve claim list: builds the Merkle root for QwaddleCollection.setClaimRoot and one proof
 * per wallet for QwaddleCollection.claimReserve. Offline; reads one file, writes one file,
 * sends nothing.
 *
 *   npx tsx scripts/claim-root.ts <addresses.json> [out.json=claims.json]
 *
 * Input: a JSON array of wallet addresses (or {"addresses": [...]}). Every entry must be a
 * 20-byte hex address; a mixed-case address must carry a valid EIP-55 checksum (a typo is
 * refused, not silently accepted); the zero address is refused. Duplicates (any case) are
 * dropped once, with a count printed.
 *
 * Output: {"root", "count", "claims": {"<checksummed address>": ["0x..", ...]}}. The tree is
 * @openzeppelin/merkle-tree's StandardMerkleTree for ["address"], whose leaf is
 * keccak256(bytes.concat(keccak256(abi.encode(wallet)))), exactly what claimReserve hashes.
 * Before writing, every proof is checked twice: with StandardMerkleTree.verify, and with an
 * independent re-implementation of the contract's check (OpenZeppelin MerkleProof: sorted
 * pairs) using viem's keccak256. The script refuses to write anything if one fails.
 *
 * Next steps (by the team, not this script): the house account's cosigner calls
 * setClaimRoot(root) on Genesis; the app serves each wallet its proof from the output file.
 * A wallet can claim once ever: changing the root later never lets a claimed wallet claim
 * again, and never takes back a claimed token.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { concat, encodeAbiParameters, getAddress, isAddress, keccak256, zeroAddress, type Hex } from "viem";

const [inPath, outPath = "claims.json"] = process.argv.slice(2);
if (!inPath) throw new Error("usage: npx tsx scripts/claim-root.ts <addresses.json> [out.json]");

const raw: unknown = JSON.parse(readFileSync(inPath, "utf8"));
const list = Array.isArray(raw) ? raw : (raw as { addresses?: unknown })?.addresses;
if (!Array.isArray(list)) throw new Error("input must be a JSON array of addresses, or {\"addresses\": [...]}");

const seen = new Set<string>();
const wallets: Hex[] = [];
let dupes = 0;
list.forEach((v, i) => {
  if (typeof v !== "string") throw new Error(`entry ${i}: not a string`);
  const s = v.trim();
  // strict: a mixed-case address must match its EIP-55 checksum.
  if (!/^0x[0-9a-fA-F]{40}$/.test(s) || !isAddress(s, { strict: true })) throw new Error(`entry ${i}: not a valid address (or bad checksum): ${s}`);
  const a = getAddress(s);
  if (a === zeroAddress) throw new Error(`entry ${i}: zero address`);
  if (seen.has(a)) {
    dupes++;
    return;
  }
  seen.add(a);
  wallets.push(a);
});
if (wallets.length === 0) throw new Error("no addresses");

const tree = StandardMerkleTree.of(wallets.map((a) => [a]), ["address"]);
const root = tree.root as Hex;

/** The contract's check: OpenZeppelin MerkleProof.verify (commutative keccak of sorted pairs). */
function contractVerify(proof: Hex[], wallet: Hex): boolean {
  let h = keccak256(keccak256(encodeAbiParameters([{ type: "address" }], [wallet])));
  for (const p of proof) h = keccak256(BigInt(h) < BigInt(p) ? concat([h, p]) : concat([p, h]));
  return h === root;
}

const claims: Record<string, Hex[]> = {};
for (const [i, [a]] of tree.entries()) {
  const wallet = a as Hex;
  const proof = tree.getProof(i) as Hex[];
  if (!StandardMerkleTree.verify(root, ["address"], [wallet], proof)) throw new Error(`proof check failed (merkle-tree) for ${wallet}`);
  if (!contractVerify(proof, wallet)) throw new Error(`proof check failed (contract formula) for ${wallet}`);
  claims[wallet] = proof;
}
// Every input wallet got a proof, and nothing else did.
if (Object.keys(claims).length !== wallets.length || wallets.some((w) => !claims[w])) throw new Error("claim set does not match the input");

writeFileSync(outPath, JSON.stringify({ root, count: wallets.length, claims }, null, 2) + "\n");
console.log(`wallets: ${wallets.length}${dupes ? ` (dropped ${dupes} duplicate${dupes > 1 ? "s" : ""})` : ""}`);
console.log(`root: ${root}`);
console.log(`all ${wallets.length} proofs verified; wrote ${outPath}`);
