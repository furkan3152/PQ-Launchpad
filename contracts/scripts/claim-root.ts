/**
 * GTD (guaranteed) mint list: builds the Merkle root for QwaddleCollection.setClaims and one
 * proof per wallet for QwaddleCollection.claimMint. Offline; reads one file, writes one file,
 * sends nothing.
 *
 *   CLAIM_START=<unix> CLAIM_END=<unix> npx tsx scripts/claim-root.ts <addresses.json> [out.json=claims.json]
 *
 * CLAIM_START / CLAIM_END (optional, both or neither): the GTD window [start, end). With
 * them the script prints the exact setClaims(root, start, end) arguments to send. Use the
 * same values the deploy used (deploy.ts CLAIM_START / CLAIM_END), or read claimStart() and
 * claimEnd() from Genesis: resending different times moves the window. Mainnet plan
 * (Fri Dec 18 2026): CLAIM_START=1797600600 (13:30 UTC) CLAIM_END=1797604200 (14:30 UTC).
 * The list is the top 111 testnet Pebbles season-1 wallets plus every approved Genesis WL
 * wallet (no fixed size; it only has to stay far below the public supply).
 *
 * Input: a JSON array of wallet addresses (or {"addresses": [...]}). Every entry must be a
 * 20-byte hex address; a mixed-case address must carry a valid EIP-55 checksum (a typo is
 * refused, not silently accepted); the zero address is refused. Duplicates (any case) are
 * dropped once, with a count printed.
 *
 * Output: {"root", "count", "claims": {"<checksummed address>": ["0x..", ...]}}. The tree is
 * @openzeppelin/merkle-tree's StandardMerkleTree for ["address"], whose leaf is
 * keccak256(bytes.concat(keccak256(abi.encode(wallet)))), exactly what claimMint hashes.
 * Before writing, every proof is checked twice: with StandardMerkleTree.verify, and with an
 * independent re-implementation of the contract's check (OpenZeppelin MerkleProof: sorted
 * pairs) using viem's keccak256. The script refuses to write anything if one fails.
 *
 * Next steps (by the team, not this script): the house account's cosigner calls
 * setClaims(root, start, end) on Genesis BEFORE start (from start on the window is final and
 * cannot be changed or cancelled); the app serves each wallet its proof from the output file.
 * Inside the window a listed wallet mints with claimMint(proof, quantity, accountId), PAYING
 * the normal price (Genesis: 0.00048 ETH per NFT), up to maxPerWallet (2), from the public
 * supply (not the team reserve). Those mints count in mintedBy, so the same wallet cannot mint
 * more in the public phase. The public mint opens at `end` (GENESIS_START = CLAIM_END), so
 * nobody else can mint during the window. From `end` on, GTD mints and reserveMint stop and
 * every unminted team reserve token joins the public supply automatically.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { concat, encodeAbiParameters, getAddress, isAddress, keccak256, zeroAddress, type Hex } from "viem";

const [inPath, outPath = "claims.json"] = process.argv.slice(2);
if (!inPath) throw new Error("usage: [CLAIM_START=<unix> CLAIM_END=<unix>] npx tsx scripts/claim-root.ts <addresses.json> [out.json]");

const claimWindow = (() => {
  const s = process.env.CLAIM_START ?? "";
  const e = process.env.CLAIM_END ?? "";
  if (s === "" && e === "") return undefined;
  if (!/^\d+$/.test(s) || !/^\d+$/.test(e)) throw new Error("CLAIM_START and CLAIM_END must both be unix seconds");
  const start = BigInt(s);
  const end = BigInt(e);
  // The contract's rule (setClaims): now < start < end.
  if (end <= start) throw new Error(`CLAIM_END ${end} must be after CLAIM_START ${start}`);
  if (start <= BigInt(Math.floor(Date.now() / 1000))) throw new Error(`CLAIM_START ${start} is not in the future: setClaims would revert`);
  return { start, end };
})();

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
const iso = (t: bigint) => new Date(Number(t) * 1000).toISOString();
if (claimWindow) {
  console.log(`window: ${iso(claimWindow.start)} .. ${iso(claimWindow.end)} (GTD mints allowed while start <= now < end)`);
  console.log("send from the cosigner of account 1, before CLAIM_START, on the Genesis collection:");
  console.log(`  setClaims(${root}, ${claimWindow.start}, ${claimWindow.end})`);
  console.log(`  cast-style args: ${JSON.stringify([root, claimWindow.start.toString(), claimWindow.end.toString()])}`);
} else {
  console.log("no CLAIM_START/CLAIM_END given: setClaims(root, start, end) also needs the window times");
}
