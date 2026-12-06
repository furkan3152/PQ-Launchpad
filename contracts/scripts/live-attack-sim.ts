/**
 * Read-only attack simulation against the live QwaddleVault deployment.
 *
 * Every attempt is an eth_call with an explicit `from` address. No private key is
 * loaded and nothing is broadcast. The attacker model is someone who can send
 * transactions from the victim's cosigner address (for example after breaking its
 * ECDSA key) but does not hold the account's LMS private keys.
 *
 * Signatures used:
 *  - random 2508-byte blobs, and malformed lengths / leaf indexes;
 *  - real LMS signatures taken from other accounts' past execute() transactions;
 *  - the victim's own real leaf-0 proofs of possession from its openAccount transaction;
 *  - signatures made with a fresh LMS key over the exact digest the vault expects for the
 *    victim (correct format, wrong key).
 *
 * Positive controls (also eth_call only) check that the harness can tell success from
 * failure: a replayed real signature is accepted by the on-chain verifier once the
 * account's leaf counter is rolled back with a state override, and buy() at the correct
 * price succeeds with an overridden buyer balance.
 *
 *   npx tsx scripts/live-attack-sim.ts
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  parseAbi,
  parseAbiItem,
  toFunctionSelector,
  type Address,
  type Hex,
} from "viem";
import { LmsPrivateKey, QWADDLE_LMOTS, QWADDLE_LMS, QWADDLE_SIG_LENGTH, lmsVerify } from "@qwaddle/pq-signer";

const RPC = process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const pc = createPublicClient({ transport: http(RPC, { timeout: 60_000 }) });
const chainId = BigInt(await pc.getChainId());
const dep = JSON.parse(readFileSync(new URL(`../../app/public/deployments/${chainId}.json`, import.meta.url), "utf8"));
const vault = dep.vault as Address;
const factory = dep.factory as Address;

// ------------------------------------------------------------------ ABI (both vault builds)

const common = parseAbi([
  "struct PublicKey { bytes16 I; bytes32 T; }",
  "struct Account { address cosigner; uint32 nextLeaf; uint32 recoveryNextLeaf; uint32 keyEpoch; uint32 listingGen; PublicKey main; PublicKey recovery; uint256 balance; }",
  "struct Listing { address collection; uint256 tokenId; uint256 seller; uint256 price; uint32 gen; bool active; }",
  "struct NftRef { address collection; uint256 tokenId; }",
  "function accountCount() view returns (uint256)",
  "function listingCount() view returns (uint256)",
  "function getAccount(uint256) view returns (Account)",
  "function getListing(uint256) view returns (Listing)",
  "function isListingValid(uint256) view returns (bool)",
  "function holdingsOf(uint256) view returns (NftRef[])",
  "function buy(uint256 listingId, uint256 toAccountId) payable",
  "function finalizeRecovery(uint256 accountId)",
  "function recordMint(uint256 firstTokenId, uint256 quantity, uint256 toAccountId) payable",
  "function depositNFT(address collection, uint256 tokenId, uint256 accountId)",
  "function openAccount(bytes mainPub, bytes recoveryPub, bytes mainPop, bytes recoveryPop) returns (uint256)",
  "event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType)",
  "event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId)",
  // vault errors (both builds)
  "error BadConfig()", "error BadPublicKey()", "error KeyAlreadyUsed()", "error BadSignature()", "error BadLeaf()",
  "error NotCosigner()", "error NoAccount()", "error NotCollection()", "error NotHolder()", "error AlreadyListed()",
  "error ListingInactive()", "error WrongPrice()", "error CapExceeded()", "error InsufficientBalance()",
  "error TransferFailed()", "error UnknownOp()", "error NoRecovery()", "error RecoveryNotReady()",
  "error ZeroAddress()", "error Expired()", "error OutOfGas()", "error OnlyVault()",
  "error ReentrancyGuardReentrantCall()",
  // ERC721 (OpenZeppelin 5)
  "error ERC721InsufficientApproval(address operator, uint256 tokenId)",
  "error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner)",
  "error ERC721NonexistentToken(uint256 tokenId)",
  "error ERC721InvalidSender(address sender)",
  // factory / collection
  "error NotAdmin()", "error LaunchesClosed()", "error AlreadyOpen()", "error NotCreator()", "error Sealed()",
  "error NotSealed()", "error MintClosed()", "error WrongPayment()", "error WalletLimit()",
]);
// Build deployed before the deadline change: execute(id, op, data, sig).
const v1 = parseAbi([
  "function execute(uint256 accountId, uint8 opType, bytes opData, bytes sig)",
  "function startRecovery(uint256 accountId, address newCosigner, bytes newMainPub, bytes newMainPop, bytes recoverySig)",
  "function opDigest(uint256 accountId, uint32 keyEpoch, uint32 leaf, uint8 opType, bytes opData) view returns (bytes32)",
  "function popDigest(bytes pubKey, address cosigner) view returns (bytes32)",
]);
// Current source: execute(id, op, data, deadline, sig).
const v2 = parseAbi([
  "function execute(uint256 accountId, uint8 opType, bytes opData, uint64 deadline, bytes sig) returns (bool)",
  "function startRecovery(uint256 accountId, address newCosigner, bytes newMainPub, bytes newMainPop, uint64 deadline, bytes recoverySig)",
  "function opDigest(uint256 accountId, uint32 keyEpoch, uint32 leaf, uint8 opType, uint64 deadline, bytes opData) view returns (bytes32)",
  "function keyPopDigest(uint256 accountId, uint8 opType, bytes pubKey) view returns (bytes32)",
]);
const erc721 = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function transferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function approve(address to, uint256 tokenId)",
  "function setPalette(bytes rgb)",
  "function creator() view returns (address)",
]);
const factoryAbi = parseAbi([
  "function admin() view returns (address)",
  "function launchesOpen() view returns (bool)",
]);
const errAbi = [...common, ...erc721];

const code = (await pc.getCode({ address: vault }))!.toLowerCase();
const has = (sig: string) => code.includes(toFunctionSelector(sig).slice(2));
const V2 = has("execute(uint256,uint8,bytes,uint64,bytes)");
const V1 = has("execute(uint256,uint8,bytes,bytes)");
if (!V1 && !V2) throw new Error("live vault exposes neither known execute() signature");
const vAbi = [...common, ...(V2 ? v2 : v1)] as const;
const DEADLINE = BigInt(Math.floor(Date.now() / 1000) + 3600);

const OP = { WithdrawEth: 2, UnvaultNft: 3, TransferNft: 4, List: 5, Cancel: 6, RotateKey: 7, SetCosigner: 8, CancelRecovery: 9, StartRecovery: 10 } as const;
const OPN: Record<number, string> = Object.fromEntries(Object.entries(OP).map(([k, v]) => [v, k]));

// --------------------------------------------------------------------------- helpers

const hex = (u: Uint8Array): Hex => `0x${Buffer.from(u).toString("hex")}`;
const bytes = (h: Hex) => Uint8Array.from(Buffer.from(h.slice(2), "hex"));
const leafOf = (sig: Hex) => parseInt(sig.slice(2, 10), 16);
const withLeaf = (sig: Hex, leaf: number): Hex => `0x${leaf.toString(16).padStart(8, "0")}${sig.slice(10)}` as Hex;
const randomSig = (leaf: number, len = QWADDLE_SIG_LENGTH): Hex => {
  const b = randomBytes(len);
  if (len >= 4) b.writeUInt32BE(leaf, 0);
  return hex(b);
};
const ATTACKER = ("0x" + randomBytes(20).toString("hex")) as Address;
const ZERO: Address = "0x0000000000000000000000000000000000000000";

function execData(accountId: bigint, opType: number, opData: Hex, sig: Hex): Hex {
  return V2
    ? encodeFunctionData({ abi: v2, functionName: "execute", args: [accountId, opType, opData, DEADLINE, sig] })
    : encodeFunctionData({ abi: v1, functionName: "execute", args: [accountId, opType, opData, sig] });
}
function startRecoveryData(accountId: bigint, newCosigner: Address, pub: Hex, pop: Hex, sig: Hex): Hex {
  return V2
    ? encodeFunctionData({ abi: v2, functionName: "startRecovery", args: [accountId, newCosigner, pub, pop, DEADLINE, sig] })
    : encodeFunctionData({ abi: v1, functionName: "startRecovery", args: [accountId, newCosigner, pub, pop, sig] });
}
async function digestFor(accountId: bigint, keyEpoch: number, leaf: number, opType: number, opData: Hex): Promise<Hex> {
  return V2
    ? pc.readContract({ address: vault, abi: v2, functionName: "opDigest", args: [accountId, keyEpoch, leaf, opType, DEADLINE, opData] })
    : pc.readContract({ address: vault, abi: v1, functionName: "opDigest", args: [accountId, keyEpoch, leaf, opType, opData] });
}

function revertData(e: any): Hex | undefined {
  let cur = e;
  for (let i = 0; i < 10 && cur; i++) {
    if (typeof cur.data === "string" && cur.data.startsWith("0x")) return cur.data as Hex;
    if (cur.data && typeof cur.data.data === "string") return cur.data.data as Hex;
    cur = cur.cause;
  }
  const m = String(e?.message ?? "").match(/0x[0-9a-fA-F]{8,}/);
  return m ? (m[0] as Hex) : undefined;
}
function describeRevert(e: any): string {
  const d = revertData(e);
  if (d && d.length >= 10) {
    try {
      const r = decodeErrorResult({ abi: errAbi, data: d });
      const args = r.args?.length ? `(${r.args.map((a: any) => String(a)).join(", ")})` : "()";
      return `${r.errorName}${args}`;
    } catch {
      return `raw ${d.slice(0, 10)}`;
    }
  }
  const msg = String(e?.shortMessage ?? e?.message ?? e).split("\n")[0];
  return d === "0x" ? "empty revert" : msg.slice(0, 120);
}

type Override = { address: Address; balance?: bigint; stateDiff?: { slot: Hex; value: Hex }[] }[];
type Row = { n: number; group: string; from: string; attempt: string; expect: "revert" | "success"; result: string; ok: boolean };
const rows: Row[] = [];
const label = (a: Address) => (a.toLowerCase() === ATTACKER.toLowerCase() ? "random addr" : `${a.slice(0, 6)}..${a.slice(-4)}`);

async function sim(group: string, from: Address, to: Address, data: Hex, attempt: string, opts: { value?: bigint; expect?: "revert" | "success"; override?: Override; want?: string[] } = {}) {
  const expect = opts.expect ?? "revert";
  let result: string;
  let reverted: boolean;
  try {
    await pc.call({ account: from, to, data, value: opts.value, gas: 30_000_000n, stateOverride: opts.override as any });
    result = "SUCCESS";
    reverted = false;
  } catch (e) {
    result = describeRevert(e);
    reverted = true;
  }
  let ok = expect === "revert" ? reverted : !reverted;
  if (ok && reverted && opts.want && !opts.want.some((w) => result.startsWith(w))) ok = false;
  rows.push({ n: rows.length + 1, group, from: label(from), attempt, expect, result, ok });
  console.log(`${String(rows.length).padStart(3)} ${ok ? "ok  " : "FAIL"} [${group}] ${attempt} -> ${result}`);
}

// ------------------------------------------------------------------------- read state

console.log(`chain ${chainId} vault ${vault} build ${V2 ? "v2 (execute with deadline)" : "v1 (execute without deadline)"} block ${await pc.getBlockNumber()}`);
console.log(`attacker (random) address ${ATTACKER}\n`);

const accountCount = await pc.readContract({ address: vault, abi: common, functionName: "accountCount" });
const accounts = new Map<bigint, any>();
for (let i = 1n; i <= accountCount; i++) accounts.set(i, await pc.readContract({ address: vault, abi: common, functionName: "getAccount", args: [i] }));
const VICTIM = 8n;
const TREASURY = 1n;
const victim = accounts.get(VICTIM)!;
const treasury = accounts.get(TREASURY)!;
const victimCosigner = victim.cosigner as Address;
const treasuryCosigner = treasury.cosigner as Address;
if (victimCosigner.toLowerCase() !== "0x08b2b32e932d5f429073a441e6efd8e3d42369b2") console.log("note: account #8 cosigner differs from the expected address");
const holdings = await pc.readContract({ address: vault, abi: common, functionName: "holdingsOf", args: [VICTIM] });
const genesis = holdings[0]?.collection as Address;
const victimToken = holdings.find((h) => h.tokenId === 1n)?.tokenId ?? holdings[0]?.tokenId ?? 1n;
console.log(`account #8 cosigner ${victimCosigner} nextLeaf ${victim.nextLeaf} recoveryNextLeaf ${victim.recoveryNextLeaf} holdings ${holdings.map((h) => `#${h.tokenId}`).join(",")}`);
console.log(`account #1 cosigner ${treasuryCosigner} nextLeaf ${treasury.nextLeaf} balance ${treasury.balance}\n`);

// Past signed operations and account openings (public RPC: page the log range).
async function logs(event: any, args?: any) {
  const out: any[] = [];
  const latest = await pc.getBlockNumber();
  const step = 50_000n;
  for (let from = BigInt(dep.deployBlock); from <= latest; from += step) {
    const to = from + step - 1n > latest ? latest : from + step - 1n;
    out.push(...(await pc.getLogs({ address: vault, event, args, fromBlock: from, toBlock: to })));
  }
  return out;
}
const leafLogs = await logs(parseAbiItem("event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType)"));
type PastExec = { hash: Hex; from: Address; accountId: bigint; opType: number; opData: Hex; sig: Hex; leaf: number };
const past: PastExec[] = [];
for (const l of leafLogs) {
  if (l.args.recoveryKey) continue;
  const tx = await pc.getTransaction({ hash: l.transactionHash });
  if (tx.to?.toLowerCase() !== vault.toLowerCase()) continue;
  try {
    const d = decodeFunctionData({ abi: vAbi, data: tx.input }) as any;
    if (d.functionName !== "execute") continue;
    const a = d.args;
    const sig = (V2 ? a[4] : a[3]) as Hex;
    past.push({ hash: l.transactionHash, from: tx.from, accountId: a[0], opType: Number(a[1]), opData: a[2], sig, leaf: leafOf(sig) });
  } catch { /* not decodable with this build */ }
}
console.log(`found ${past.length} past execute() transactions with LMS signatures: ${past.map((p) => `#${p.accountId}/${OPN[p.opType]}/leaf${p.leaf}`).join(" ")}`);
const others = past.filter((p) => p.accountId !== VICTIM);
if (!others.length) throw new Error("no real execute signatures from other accounts found on chain");

// Victim's own real leaf-0 proofs of possession (from its openAccount tx).
const opened = await logs(parseAbiItem("event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId)"), { accountId: VICTIM });
let victimMainPub: Hex | undefined, victimRecPub: Hex | undefined, victimMainPop: Hex | undefined, victimRecPop: Hex | undefined;
if (opened[0]) {
  const tx = await pc.getTransaction({ hash: opened[0].transactionHash });
  const d = decodeFunctionData({ abi: common, data: tx.input }) as any;
  [victimMainPub, victimRecPub, victimMainPop, victimRecPop] = d.args as Hex[];
}
console.log(`account #8 openAccount PoPs found: ${!!victimMainPop}\n`);

// Off-chain sanity: the real signatures do verify for their own account.
for (const p of others.slice(0, 3)) {
  const acct = accounts.get(p.accountId)!;
  const pub = bytes(`0x0000000600000003${acct.main.I.slice(2)}${acct.main.T.slice(2)}` as Hex);
  const dig = await digestFor(p.accountId, acct.keyEpoch, p.leaf, p.opType, p.opData);
  console.log(`off-chain lmsVerify of ${p.hash.slice(0, 10)} (#${p.accountId} leaf ${p.leaf}) for its own account: ${lmsVerify(pub, bytes(dig), bytes(p.sig))}`);
}

// A fresh LMS key (attacker-owned): correct format, wrong key.
console.log("\nbuilding an attacker LMS H10/W4 tree (about 1M SHA-256 calls)...");
const atk = new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, randomBytes(16), randomBytes(32));
const atkPub = hex(atk.publicKey());
const atk2 = new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, randomBytes(16), randomBytes(32));
const atk2Pub = hex(atk2.publicKey());
console.log("done\n");

// --------------------------------------------------------------- opData per op type

const enc = (types: string, values: any[]) => encodeAbiParameters(types.split(",").map((t) => ({ type: t.trim() })), values);
async function popFor(pub: Hex, key: LmsPrivateKey, cosigner: Address, accountId: bigint, opType: number): Promise<Hex> {
  const d = V2
    ? await pc.readContract({ address: vault, abi: v2, functionName: "keyPopDigest", args: [accountId, opType, pub] })
    : await pc.readContract({ address: vault, abi: v1, functionName: "popDigest", args: [pub, cosigner] });
  return hex(key.sign(0, bytes(d)));
}
const atkPop = await popFor(atkPub, atk, victimCosigner, VICTIM, OP.RotateKey);
const opDatas: { op: number; data: Hex; what: string }[] = [
  { op: OP.TransferNft, data: enc("address,uint256,uint256", [genesis, victimToken, 2n]), what: `Genesis #${victimToken} -> account #2` },
  { op: OP.UnvaultNft, data: enc("address,uint256,address", [genesis, victimToken, ATTACKER]), what: `Genesis #${victimToken} -> attacker EOA` },
  { op: OP.WithdrawEth, data: enc("address,uint256", [ATTACKER, 1n]), what: "1 wei -> attacker" },
  { op: OP.List, data: enc("address,uint256,uint256", [genesis, victimToken, 1n]), what: `list Genesis #${victimToken} at 1 wei` },
  { op: OP.RotateKey, data: enc("bytes,bytes", [atkPub, atkPop]), what: "rotate to attacker LMS key (valid PoP)" },
  { op: OP.SetCosigner, data: enc("address", [ATTACKER]), what: "set cosigner to attacker" },
  { op: OP.Cancel, data: enc("uint256", [1n]), what: "cancel listing 1" },
  { op: OP.CancelRecovery, data: "0x", what: "cancel recovery" },
];

// ---------------------------------------------------------------- 1. victim cosigner, forged sigs

const vLeaf = Number(victim.nextLeaf);
const donor = others[others.length - 1]!;
for (const o of opDatas) {
  const name = `${OPN[o.op]} (${o.what})`;
  await sim("A cosigner+random sig", victimCosigner, vault, execData(VICTIM, o.op, o.data, randomSig(vLeaf)), `${name}, random 2508-byte sig leaf ${vLeaf}`, { want: ["BadSignature"] });
  // Real sig of another account, re-targeted to account #8 with the attacker's opData.
  await sim("B cosigner+stolen sig retargeted", victimCosigner, vault, execData(VICTIM, o.op, o.data, donor.sig), `${name}, real sig from #${donor.accountId} leaf ${donor.leaf} (${donor.hash.slice(0, 10)})`, { want: ["BadSignature", "BadLeaf"] });
  // Correct format over the exact digest the vault expects, signed by a different LMS key.
  const dig = await digestFor(VICTIM, Number(victim.keyEpoch), vLeaf, o.op, o.data);
  const wrongKeySig = hex(atk2.sign(vLeaf, bytes(dig)));
  await sim("C cosigner+right digest wrong key", victimCosigner, vault, execData(VICTIM, o.op, o.data, wrongKeySig), `${name}, attacker LMS key signs the exact #8 digest leaf ${vLeaf}`, { want: ["BadSignature"] });
}

// Every real execute signature from other accounts, replayed verbatim (its own opType/opData) against #8.
for (const p of others) {
  await sim("D cosigner+stolen sig verbatim", victimCosigner, vault, execData(VICTIM, p.opType, p.opData, p.sig), `replay ${OPN[p.opType]} sig of #${p.accountId} leaf ${p.leaf} with its own opData, accountId=8`, { want: ["BadSignature", "BadLeaf"] });
}

// Victim's own real leaf-0 PoP signatures used as execute sigs.
if (victimMainPop && victimRecPop) {
  const t = opDatas[0]!;
  await sim("E cosigner+own PoP sig", victimCosigner, vault, execData(VICTIM, t.op, t.data, victimMainPop), "TransferNft with #8's real main-key PoP (leaf 0)", { want: ["BadLeaf"] });
  await sim("E cosigner+own PoP sig", victimCosigner, vault, execData(VICTIM, t.op, t.data, victimRecPop), "TransferNft with #8's real recovery-key PoP (leaf 0)", { want: ["BadLeaf"] });
}

// Malformed signatures.
const t0 = opDatas[0]!;
const mal: [string, Hex, string[]][] = [
  ["empty sig", "0x", ["BadSignature"]],
  ["3-byte sig", "0x000001", ["BadSignature"]],
  ["2507-byte sig", randomSig(vLeaf, QWADDLE_SIG_LENGTH - 1), ["BadSignature"]],
  ["2509-byte sig", randomSig(vLeaf, QWADDLE_SIG_LENGTH + 1), ["BadSignature"]],
  ["all-zero 2508-byte sig, leaf 1", withLeaf(hex(new Uint8Array(QWADDLE_SIG_LENGTH)), vLeaf), ["BadSignature"]],
  ["leaf 0 (already spent)", randomSig(0), ["BadLeaf"]],
  ["leaf 1024 (out of range)", randomSig(1024), ["BadLeaf"]],
  ["leaf 0xffffffff", randomSig(0xffffffff), ["BadLeaf"]],
  ["real donor sig with leaf field rewritten", withLeaf(donor.sig, vLeaf), ["BadSignature"]],
];
for (const [what, sig, want] of mal) {
  await sim("F cosigner+malformed sig", victimCosigner, vault, execData(VICTIM, t0.op, t0.data, sig), `TransferNft, ${what}`, { want });
}
await sim("F cosigner+malformed sig", victimCosigner, vault, execData(VICTIM, 99, "0x", randomSig(vLeaf)), "unknown opType 99, random sig", { want: ["BadSignature"] });

// ---------------------------------------------------------------- 2. treasury (#1) as its cosigner

for (const o of [
  { op: OP.WithdrawEth, data: enc("address,uint256", [ATTACKER, treasury.balance]), what: `withdraw full balance ${treasury.balance} wei` },
  { op: OP.SetCosigner, data: enc("address", [ATTACKER]), what: "set cosigner to attacker" },
  { op: OP.RotateKey, data: enc("bytes,bytes", [atkPub, atkPop]), what: "rotate to attacker key" },
]) {
  const tl = Number(treasury.nextLeaf);
  await sim("G treasury cosigner", treasuryCosigner, vault, execData(TREASURY, o.op, o.data, randomSig(tl)), `#1 ${OPN[o.op]} (${o.what}), random sig leaf ${tl}`, { want: ["BadSignature"] });
  const dig = await digestFor(TREASURY, Number(treasury.keyEpoch), tl, o.op, o.data);
  await sim("G treasury cosigner", treasuryCosigner, vault, execData(TREASURY, o.op, o.data, hex(atk2.sign(tl, bytes(dig)))), `#1 ${OPN[o.op]}, attacker LMS key over exact #1 digest`, { want: ["BadSignature"] });
  const d = others.find((p) => p.accountId !== TREASURY) ?? donor;
  await sim("G treasury cosigner", treasuryCosigner, vault, execData(TREASURY, o.op, o.data, d.sig), `#1 ${OPN[o.op]}, real sig of #${d.accountId} leaf ${d.leaf}`, { want: ["BadSignature", "BadLeaf"] });
}

// ---------------------------------------------------------------- 3. exact replay of past txs by their own cosigner

for (const p of past) {
  await sim("H same-account replay", p.from, vault, execData(p.accountId, p.opType, p.opData, p.sig), `resend ${p.hash.slice(0, 10)} (#${p.accountId} ${OPN[p.opType]} leaf ${p.leaf}) from its cosigner`, { want: ["BadLeaf", "NotCosigner"] });
}

// ---------------------------------------------------------------- 4. random address

await sim("I random address", ATTACKER, vault, execData(VICTIM, t0.op, t0.data, donor.sig), "TransferNft on #8 with a real LMS sig", { want: ["NotCosigner"] });
{
  const dig = await digestFor(VICTIM, Number(victim.keyEpoch), vLeaf, t0.op, t0.data);
  await sim("I random address", ATTACKER, vault, execData(VICTIM, t0.op, t0.data, hex(atk2.sign(vLeaf, bytes(dig)))), "TransferNft on #8 with well-formed sig over exact digest", { want: ["NotCosigner"] });
}
await sim("I random address", ATTACKER, vault, execData(donor.accountId, donor.opType, donor.opData, donor.sig), `replay ${donor.hash.slice(0, 10)} verbatim from random address`, { want: ["NotCosigner"] });
await sim("I random address", ATTACKER, vault, execData(999n, t0.op, t0.data, donor.sig), "execute on non-existent account 999", { want: ["NoAccount"] });

// ---------------------------------------------------------------- 5. startRecovery forgeries

const atkRecPop = await popFor(atkPub, atk, ATTACKER, VICTIM, OP.StartRecovery);
const rLeaf = Number(victim.recoveryNextLeaf);
const recDig = V2
  ? await pc.readContract({ address: vault, abi: v2, functionName: "opDigest", args: [VICTIM, victim.keyEpoch, rLeaf, OP.StartRecovery, DEADLINE, enc("address,bytes", [ATTACKER, atkPub])] })
  : await pc.readContract({ address: vault, abi: v1, functionName: "opDigest", args: [VICTIM, victim.keyEpoch, rLeaf, OP.StartRecovery, enc("address,bytes", [ATTACKER, atkPub])] });
const recAttempts: [string, Address, Hex, Hex, Hex, string[]][] = [
  ["random recovery sig", ATTACKER, atkPub, atkRecPop, randomSig(rLeaf), ["BadSignature"]],
  ["attacker LMS key signs the exact recovery digest", ATTACKER, atkPub, atkRecPop, hex(atk2.sign(rLeaf, bytes(recDig))), ["BadSignature"]],
  [`real main-key sig of #${donor.accountId}`, ATTACKER, atkPub, atkRecPop, donor.sig, ["BadSignature", "BadLeaf"]],
];
if (victimRecPop && victimMainPub && victimMainPop) {
  recAttempts.push(["#8's own real recovery PoP (leaf 0)", ATTACKER, atkPub, atkRecPop, victimRecPop, ["BadLeaf"]]);
  recAttempts.push(["#8's real recovery PoP, leaf field set to 1", ATTACKER, atkPub, atkRecPop, withLeaf(victimRecPop, rLeaf), ["BadSignature"]]);
  recAttempts.push(["#8's own main pub/PoP as new key + random sig", ATTACKER, victimMainPub, victimMainPop, randomSig(rLeaf), ["BadSignature", "KeyAlreadyUsed"]]);
}
for (const [what, nc, pub, pop, sig, want] of recAttempts) {
  for (const from of [ATTACKER, victimCosigner]) {
    await sim("J startRecovery forged", from, vault, startRecoveryData(VICTIM, nc, pub, pop, sig), `startRecovery #8 -> attacker cosigner, ${what}`, { want });
  }
}
await sim("J startRecovery forged", ATTACKER, vault, startRecoveryData(TREASURY, ATTACKER, atkPub, atkRecPop, randomSig(Number(treasury.recoveryNextLeaf))), "startRecovery #1 (treasury), random sig", { want: ["BadSignature", "BadLeaf"] });
await sim("J startRecovery forged", ATTACKER, vault, encodeFunctionData({ abi: common, functionName: "finalizeRecovery", args: [VICTIM] }), "finalizeRecovery #8 with no pending recovery", { want: ["NoRecovery"] });

// ---------------------------------------------------------------- 6. other unsigned paths

if (victimMainPub && victimRecPub && victimMainPop && victimRecPop) {
  await sim("K unsigned paths", ATTACKER, vault, encodeFunctionData({ abi: common, functionName: "openAccount", args: [victimMainPub, victimRecPub, victimMainPop, victimRecPop] }), "openAccount reusing #8's keys and PoPs from another wallet", { want: ["BadSignature", "KeyAlreadyUsed"] });
  await sim("K unsigned paths", victimCosigner, vault, encodeFunctionData({ abi: common, functionName: "openAccount", args: [victimMainPub, victimRecPub, victimMainPop, victimRecPop] }), "openAccount reusing #8's keys and PoPs from #8's cosigner", { want: ["KeyAlreadyUsed"] });
}
await sim("K unsigned paths", ATTACKER, vault, encodeFunctionData({ abi: common, functionName: "recordMint", args: [victimToken, 1n, 2n] }), `recordMint Genesis #${victimToken} into #2 from an EOA`, { want: ["NotCollection"] });
await sim("K unsigned paths", victimCosigner, vault, encodeFunctionData({ abi: common, functionName: "depositNFT", args: [genesis, victimToken, 2n] }), `depositNFT vault-held Genesis #${victimToken} into #2`, { want: ["ERC721"] });
await sim("K unsigned paths", victimCosigner, genesis, encodeFunctionData({ abi: erc721, functionName: "transferFrom", args: [vault, victimCosigner, victimToken] }), `Genesis.transferFrom(vault -> cosigner, #${victimToken})`, { want: ["ERC721"] });
await sim("K unsigned paths", victimCosigner, genesis, encodeFunctionData({ abi: erc721, functionName: "safeTransferFrom", args: [vault, ATTACKER, victimToken] }), `Genesis.safeTransferFrom(vault -> attacker, #${victimToken})`, { want: ["ERC721"] });
await sim("K unsigned paths", victimCosigner, genesis, encodeFunctionData({ abi: erc721, functionName: "approve", args: [ATTACKER, victimToken] }), `Genesis.approve(attacker, #${victimToken}) from cosigner`, { want: ["ERC721"] });

// ---------------------------------------------------------------- 7. buy() with wrong value

const listingCount = await pc.readContract({ address: vault, abi: common, functionName: "listingCount" });
const richOverride = (who: Address): Override => [{ address: who, balance: 10n ** 24n }];
let activeSeen = 0;
for (let id = 1n; id <= listingCount; id++) {
  const l = await pc.readContract({ address: vault, abi: common, functionName: "getListing", args: [id] });
  const valid = await pc.readContract({ address: vault, abi: common, functionName: "isListingValid", args: [id] });
  const buy = encodeFunctionData({ abi: common, functionName: "buy", args: [id, VICTIM] });
  if (!valid) {
    await sim("L buy()", ATTACKER, vault, buy, `buy inactive listing ${id} (price ${l.price}) paying its price`, { value: l.price, override: richOverride(ATTACKER), want: ["ListingInactive"] });
    continue;
  }
  activeSeen++;
  for (const [what, v] of [["0", 0n], ["price-1", l.price - 1n], ["price+1", l.price + 1n], ["price/2", l.price / 2n], ["1 wei", 1n]] as const) {
    await sim("L buy()", ATTACKER, vault, buy, `buy active listing ${id} (price ${l.price}) paying ${what}`, { value: v, override: richOverride(ATTACKER), want: ["WrongPrice"] });
  }
  await sim("L buy()", ATTACKER, vault, encodeFunctionData({ abi: common, functionName: "buy", args: [id, 999n] }), `buy active listing ${id} into non-existent account 999`, { value: l.price, override: richOverride(ATTACKER), want: ["NoAccount"] });
  // Positive control: correct price succeeds (eth_call only).
  await sim("P positive control", ATTACKER, vault, buy, `buy active listing ${id} paying exactly ${l.price} (balance override)`, { value: l.price, override: richOverride(ATTACKER), expect: "success" });
}
if (!activeSeen) console.log("no active listings at this block");

// ---------------------------------------------------------------- 8. positive control: real sig accepted after leaf rollback

// Find the account mapping slot: accountCount sits in the first plain slot, _accounts 3 slots later.
let accountsBase: bigint | undefined;
for (let s = 0n; s < 8n; s++) {
  const v = await pc.getStorageAt({ address: vault, slot: `0x${s.toString(16).padStart(64, "0")}` as Hex });
  if (v && BigInt(v) === accountCount) { accountsBase = s + 3n; break; }
}
const accSlot = (id: bigint) => keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [id, accountsBase!]));
const packSlot0 = (a: any, nextLeaf: number) =>
  (`0x${(BigInt(a.keyEpoch) << 224n | BigInt(a.recoveryNextLeaf) << 192n | BigInt(nextLeaf) << 160n | BigInt(a.cosigner)).toString(16).padStart(64, "0")}`) as Hex;
if (accountsBase !== undefined) {
  const p = past.find((x) => x.accountId !== VICTIM && accounts.get(x.accountId)!.keyEpoch === 0)!;
  const a = accounts.get(p.accountId)!;
  const live = await pc.getStorageAt({ address: vault, slot: accSlot(p.accountId) });
  if (live?.toLowerCase() === packSlot0(a, Number(a.nextLeaf)).toLowerCase()) {
    const ov = (id: bigint, acct: any, leaf: number): Override => [{ address: vault, stateDiff: [{ slot: accSlot(id), value: packSlot0(acct, leaf) }] }];
    // With nextLeaf rolled back to the spent leaf, the verbatim replay passes the LMS check;
    // any revert now comes from the op body (state moved on), not from the signature.
    await sim("P positive control", p.from, vault, execData(p.accountId, p.opType, p.opData, p.sig), `replay ${p.hash.slice(0, 10)} (#${p.accountId} ${OPN[p.opType]} leaf ${p.leaf}) with nextLeaf overridden to ${p.leaf}: LMS check must pass`, { expect: "success", override: ov(p.accountId, a, p.leaf) });
    const last = rows[rows.length - 1]!;
    if (!last.ok && !/BadSignature|BadLeaf|NotCosigner/.test(last.result)) {
      last.ok = true;
      last.result += " (op body; signature accepted)";
    }
    // Same override but one bit of the signature flipped: must fail at the verifier.
    const t = bytes(p.sig); t[200] ^= 1;
    await sim("P positive control", p.from, vault, execData(p.accountId, p.opType, p.opData, hex(t)), `same replay with 1 bit flipped in the sig`, { override: ov(p.accountId, a, p.leaf), want: ["BadSignature"] });
    // Same leaf rollback on account #8: the stolen sig still fails.
    await sim("P positive control", victimCosigner, vault, execData(VICTIM, p.opType, p.opData, p.sig), `stolen sig on #8 with #8 nextLeaf overridden to ${p.leaf}`, { override: ov(VICTIM, victim, p.leaf), want: ["BadSignature"] });
    if (victimMainPop) {
      await sim("P positive control", victimCosigner, vault, execData(VICTIM, t0.op, t0.data, victimMainPop), "#8's real PoP as execute sig with #8 nextLeaf overridden to 0", { override: ov(VICTIM, victim, 0), want: ["BadSignature"] });
    }
  } else {
    console.log("storage layout check failed; skipping leaf-rollback controls");
  }
}

// ---------------------------------------------------------------- 9. non-vault ECDSA-only paths (informational)

const admin = await pc.readContract({ address: factory, abi: factoryAbi, functionName: "admin" });
console.log(`\nfactory admin ${admin}, launchesOpen ${await pc.readContract({ address: factory, abi: factoryAbi, functionName: "launchesOpen" })}`);
await sim("K unsigned paths", victimCosigner, genesis, encodeFunctionData({ abi: erc721, functionName: "setPalette", args: ["0x000000"] }), "Genesis.setPalette from #8 cosigner (sealed collection)", { want: ["NotCreator", "Sealed"] });

// --------------------------------------------------------------------------- report

const fails = rows.filter((r) => !r.ok);
console.log("\n| # | group | from | attempt | expected | result | ok |\n|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.n} | ${r.group} | ${r.from} | ${r.attempt} | ${r.expect} | ${r.result} | ${r.ok ? "yes" : "NO"} |`);
console.log(`\n${rows.length} simulations, ${fails.length} unexpected outcomes. Nothing was broadcast.`);
if (fails.length) process.exitCode = 1;
