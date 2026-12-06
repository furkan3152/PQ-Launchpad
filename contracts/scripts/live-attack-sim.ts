/**
 * Read-only attack simulation against the live QwaddleVault (v3) deployment.
 *
 * Every attempt is an eth_call with an explicit `from` address. No private key is loaded
 * and nothing is broadcast. The attacker model: someone who can send transactions from the
 * real cosigner address of a target account (for example after breaking its ECDSA key) but
 * does not hold the account's LMS keys.
 *
 * Signatures tried against every target and every opType:
 *  - random 2508-byte blobs, all-zero blobs, truncated and over-long blobs;
 *  - a real LMS signature taken from another account's past execute() on chain;
 *  - signatures from a fresh LMS key over the exact digest the vault expects (right
 *    format, wrong key).
 * A throwaway account is injected with a state override (eth_call only) so that the script
 * holds a key the vault accepts. Its valid signatures are then re-targeted to real
 * accounts, sent after their deadline, or signed for the wrong vault, chain, epoch, op or
 * data. Positive controls show the harness tells success from failure: the throwaway
 * account's correctly signed op succeeds, the donor signature verifies once its account
 * state is rolled back, a proposed cosigner can accept, buy() at the listed price works.
 *
 *   cd contracts && npx tsx scripts/live-attack-sim.ts
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  createPublicClient,
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionData,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  parseAbi,
  parseAbiItem,
  type Address,
  type Hex,
} from "viem";
import {
  LmsPrivateKey,
  QWADDLE_LMOTS,
  QWADDLE_LMS,
  QWADDLE_SIG_LENGTH,
  lmsVerify,
  opDigest as offchainOpDigest,
} from "@qwaddle/pq-signer";

const RPC = process.env.RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const pc = createPublicClient({ transport: http(RPC, { timeout: 60_000, retryCount: 4 }) });
const chainId = BigInt(await pc.getChainId());
const dep = JSON.parse(readFileSync(new URL(`../../app/public/deployments/${chainId}.json`, import.meta.url), "utf8"));
const vault = dep.vault as Address;
const GENESIS = (process.env.GENESIS ?? "0xd2cAA438B0891506ee5165925bD40b84Cb9d53C1") as Address;
/** Another vault address for the wrong-vault case (the earlier testnet build). */
const OTHER_VAULT = "0xfe50c546331b55924966b32b98707bec89883591" as Address;

// ------------------------------------------------------------------------------- ABI

const vAbi = parseAbi([
  "struct PublicKey { bytes16 I; bytes32 T; }",
  "struct Account { address cosigner; uint32 nextLeaf; uint32 recoveryNextLeaf; uint32 keyEpoch; uint32 listingGen; PublicKey main; PublicKey recovery; uint256 balance; }",
  "struct PendingRecovery { address newCosigner; uint64 readyAt; PublicKey newMain; }",
  "struct Listing { address collection; uint256 tokenId; uint256 seller; uint256 price; uint32 gen; bool active; }",
  "struct NftRef { address collection; uint256 tokenId; }",
  "function accountCount() view returns (uint256)",
  "function listingCount() view returns (uint256)",
  "function getAccount(uint256) view returns (Account)",
  "function getRecovery(uint256) view returns (PendingRecovery)",
  "function getListing(uint256) view returns (Listing)",
  "function isListingValid(uint256) view returns (bool)",
  "function holdingsOf(uint256) view returns (NftRef[])",
  "function pendingCosigner(uint256) view returns (address)",
  "function execute(uint256 accountId, uint8 opType, bytes opData, uint64 deadline, bytes sig) returns (bool)",
  "function startRecovery(uint256 accountId, address newCosigner, bytes newMainPub, bytes newMainPop, uint64 deadline, bytes recoverySig)",
  "function acceptCosigner(uint256 accountId)",
  "function finalizeRecovery(uint256 accountId)",
  "function buy(uint256 listingId, uint256 toAccountId) payable",
  "function opDigest(uint256 accountId, uint32 keyEpoch, uint32 leaf, uint8 opType, uint64 deadline, bytes opData) view returns (bytes32)",
  "function keyPopDigest(uint256 accountId, uint8 opType, bytes pubKey) view returns (bytes32)",
  "function openAccount(bytes mainPub, bytes recoveryPub, bytes mainPop, bytes recoveryPop) returns (uint256)",
  "event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType)",
  "event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId)",
  "error BadConfig()", "error BadPublicKey()", "error KeyAlreadyUsed()", "error BadSignature()", "error BadLeaf()",
  "error NotCosigner()", "error NoAccount()", "error NotCollection()", "error NotHolder()", "error AlreadyListed()",
  "error ListingInactive()", "error WrongPrice()", "error CapExceeded()", "error InsufficientBalance()",
  "error TransferFailed()", "error UnknownOp()", "error NoRecovery()", "error RecoveryNotReady()",
  "error ZeroAddress()", "error Expired()", "error OutOfGas()", "error OnlyVault()",
  "error ReentrancyGuardReentrantCall()",
]);
const colAbi = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function transferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function mint(uint256 quantity, uint256 toAccountId) payable",
  "function price() view returns (uint256)",
  "function totalMinted() view returns (uint256)",
  "function seedOf(uint256) view returns (bytes32)",
  "error ERC721InsufficientApproval(address operator, uint256 tokenId)",
  "error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner)",
  "error ERC721NonexistentToken(uint256 tokenId)",
  "error ERC721InvalidSender(address sender)",
  "error MintClosed()", "error BadQuantity()", "error SoldOut()", "error WalletLimit()", "error WrongPayment()",
  "error NotCreator()", "error Sealed()", "error NotSealed()", "error NotRevealed()", "error NoDirectDeposit()",
]);
const errAbi = [...vAbi, ...colAbi];

const OP: Record<string, number> = {
  Open: 1, WithdrawEth: 2, UnvaultNft: 3, TransferNft: 4, List: 5, Cancel: 6, RotateKey: 7,
  SetCosigner: 8, CancelRecovery: 9, StartRecovery: 10, RotateRecovery: 11,
};
const OPN: Record<number, string> = Object.fromEntries(Object.entries(OP).map(([k, v]) => [v, k]));
const opName = (n: number) => OPN[n] ?? `op${n}`;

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
const zeroSig = (leaf: number | null): Hex => {
  const b = Buffer.alloc(QWADDLE_SIG_LENGTH);
  if (leaf !== null) b.writeUInt32BE(leaf, 0);
  return hex(b);
};
const rndAddr = () => ("0x" + randomBytes(20).toString("hex")) as Address;
const STRANGER = rndAddr();
const word = (x: bigint): Hex => `0x${x.toString(16).padStart(64, "0")}`;
const enc = (types: string, values: any[]) => encodeAbiParameters(types.split(",").map((t) => ({ type: t.trim() })), values);
const mapSlot = (key: bigint | Address, base: bigint | Hex): bigint =>
  BigInt(keccak256(encodeAbiParameters(
    [{ type: typeof key === "string" ? "address" : "uint256" }, { type: typeof base === "string" ? "bytes32" : "uint256" }],
    [key as any, (typeof base === "string" ? base : base) as any],
  )));

// Vault storage: ReentrancyGuard is namespaced (ERC-7201), so the vault's own variables
// start at slot 0. Checked below against the view functions before any override is used.
const S = { accountCount: 0n, accounts: 3n, recoveries: 4n, pendingCosigner: 6n, ownerAccount: 7n, activeListing: 8n, listings: 9n, holdings: 10n, holdingIndex: 11n };
// OpenZeppelin 5 ERC721: _owners at slot 2, _balances at slot 3.
const ERC721_OWNERS = 2n, ERC721_BALANCES = 3n;

type Diff = { slot: Hex; value: Hex }[];
type Override = { address: Address; balance?: bigint; stateDiff?: Diff }[];

function accountDiff(id: bigint, a: { cosigner: Address; nextLeaf: number; recoveryNextLeaf: number; keyEpoch: number; listingGen: number; main: Hex; recovery: Hex; balance: bigint }): Diff {
  const b = mapSlot(id, S.accounts);
  const s0 = (BigInt(a.keyEpoch) << 224n) | (BigInt(a.recoveryNextLeaf) << 192n) | (BigInt(a.nextLeaf) << 160n) | BigInt(a.cosigner);
  // main/recovery are 56-byte public keys: type words (8) | I (16) | T (32). bytes16 sits in the low half of its slot.
  const I = (p: Hex) => BigInt("0x" + p.slice(2 + 16, 2 + 48));
  const T = (p: Hex) => BigInt("0x" + p.slice(2 + 48));
  return [s0, BigInt(a.listingGen), I(a.main), T(a.main), I(a.recovery), T(a.recovery), a.balance].map((v, i) => ({ slot: word(b + BigInt(i)), value: word(v) }));
}
const keyBytes = (k: { I: Hex; T: Hex }): Hex => `0x0000000600000003${k.I.slice(2)}${k.T.slice(2)}` as Hex;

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
      const args = r.args?.length ? `(${r.args.map((a: any) => String(a)).join(", ")})` : "";
      return `${r.errorName}${args}`;
    } catch {
      return `raw ${d.slice(0, 10)}`;
    }
  }
  const msg = String(e?.shortMessage ?? e?.message ?? e).split("\n")[0];
  return d === "0x" ? "empty revert" : msg.slice(0, 120);
}

type Row = { n: number; target: string; group: string; from: string; attempt: string; expect: string; result: string; ok: boolean };
const rows: Row[] = [];
const names = new Map<string, string>();
const label = (a: Address) => names.get(a.toLowerCase()) ?? `${a.slice(0, 6)}..${a.slice(-4)}`;

async function sim(
  target: string, group: string, from: Address, to: Address, data: Hex, attempt: string,
  opts: { value?: bigint; expect?: "revert" | "success"; override?: Override; want?: string[]; time?: bigint } = {},
) {
  const expect = opts.expect ?? "revert";
  let result: string;
  let reverted: boolean;
  try {
    const r = await pc.call({ account: from, to, data, value: opts.value, gas: 30_000_000n, stateOverride: opts.override as any, ...(opts.time ? { blockOverrides: { time: opts.time } } : {}) } as any);
    reverted = false;
    result = "SUCCESS";
    if (data.startsWith(encodeFunctionData({ abi: vAbi, functionName: "execute", args: [0n, 0, "0x", 0n, "0x"] }).slice(0, 10)) && r.data) {
      const ok = decodeFunctionResult({ abi: vAbi, functionName: "execute", data: r.data });
      result += ok ? " (op ran)" : " (leaf spent, body reverted: OpFailed)";
    }
  } catch (e) {
    result = describeRevert(e);
    reverted = true;
  }
  let ok = expect === "revert" ? reverted : !reverted;
  if (ok && reverted && opts.want && !opts.want.some((w) => result.startsWith(w))) ok = false;
  const exp = expect === "success" ? "success" : (opts.want ?? ["any revert"]).join("|");
  rows.push({ n: rows.length + 1, target, group, from: label(from), attempt, expect: exp, result, ok });
  console.log(`${String(rows.length).padStart(3)} ${ok ? "ok  " : "FAIL"} [${target}] [${group}] ${attempt} -> ${result}`);
}

const exec = (id: bigint, op: number, data: Hex, deadline: bigint, sig: Hex) =>
  encodeFunctionData({ abi: vAbi, functionName: "execute", args: [id, op, data, deadline, sig] });
const startRec = (id: bigint, nc: Address, pub: Hex, pop: Hex, deadline: bigint, sig: Hex) =>
  encodeFunctionData({ abi: vAbi, functionName: "startRecovery", args: [id, nc, pub, pop, deadline, sig] });
const digest = (id: bigint, epoch: number, leaf: number, op: number, deadline: bigint, data: Hex) =>
  pc.readContract({ address: vault, abi: vAbi, functionName: "opDigest", args: [id, epoch, leaf, op, deadline, data] });
const keyPop = (id: bigint, op: number, pub: Hex) => pc.readContract({ address: vault, abi: vAbi, functionName: "keyPopDigest", args: [id, op, pub] });

// --------------------------------------------------------------------------- read state

const head = await pc.getBlock();
const NOW = head.timestamp;
const DEADLINE = NOW + 3600n;
const EXPIRED = NOW - 60n;
console.log(`chain ${chainId} vault ${vault} block ${head.number} time ${NOW}`);
console.log(`stranger (random) address ${STRANGER}\n`);
names.set(STRANGER.toLowerCase(), "stranger");

const accountCount = await pc.readContract({ address: vault, abi: vAbi, functionName: "accountCount" });
const accounts = new Map<bigint, any>();
for (let i = 1n; i <= accountCount; i++) accounts.set(i, await pc.readContract({ address: vault, abi: vAbi, functionName: "getAccount", args: [i] }));
for (const [id, a] of accounts) {
  names.set(String(a.cosigner).toLowerCase(), `cosigner #${id}`);
  console.log(`account #${id} cosigner ${a.cosigner} nextLeaf ${a.nextLeaf} recoveryNextLeaf ${a.recoveryNextLeaf} keyEpoch ${a.keyEpoch} balance ${a.balance}`);
}

// Storage layout check: the throwaway-account override must read back through getAccount.
if ((await pc.getStorageAt({ address: vault, slot: word(S.accountCount) })) !== word(accountCount)) throw new Error("accountCount slot mismatch");
{
  const a1 = accounts.get(1n)!;
  const diff = accountDiff(1n, { ...a1, nextLeaf: Number(a1.nextLeaf), recoveryNextLeaf: Number(a1.recoveryNextLeaf), keyEpoch: Number(a1.keyEpoch), listingGen: Number(a1.listingGen), main: keyBytes(a1.main), recovery: keyBytes(a1.recovery) });
  for (const d of diff) {
    const live = await pc.getStorageAt({ address: vault, slot: d.slot });
    if (BigInt(live ?? "0x0") !== BigInt(d.value)) throw new Error(`account storage layout mismatch at ${d.slot}`);
  }
  console.log("account storage layout matches getAccount(1)");
}

async function logs(event: any, args?: any) {
  const out: any[] = [];
  const latest = head.number!;
  const step = 50_000n;
  for (let f = BigInt(dep.deployBlock); f <= latest; f += step) {
    const t = f + step - 1n > latest ? latest : f + step - 1n;
    out.push(...(await pc.getLogs({ address: vault, event, args, fromBlock: f, toBlock: t })));
  }
  return out;
}
const openedLogs = await logs(parseAbiItem("event AccountOpened(uint256 indexed accountId, address indexed cosigner, bytes16 mainKeyId, bytes16 recoveryKeyId)"));
const openedTx = new Map<bigint, Hex>(openedLogs.map((l) => [l.args.accountId as bigint, l.transactionHash as Hex]));
const leafLogs = await logs(parseAbiItem("event LeafUsed(uint256 indexed accountId, bool recoveryKey, uint32 leaf, uint8 opType)"));
type PastExec = { hash: Hex; from: Address; accountId: bigint; opType: number; opData: Hex; deadline: bigint; sig: Hex; leaf: number; mainKey?: Hex; recKey?: Hex; epoch: number };
const past: PastExec[] = [];
// Track which main key and epoch each account had when it signed (open key, then rotations that ran).
const keyState = new Map<bigint, { main?: Hex; rec?: Hex; epoch: number }>();
const stateOf = async (id: bigint) => {
  let st = keyState.get(id);
  if (!st) {
    const tx = openedTx.get(id);
    if (tx) {
      const d = decodeFunctionData({ abi: vAbi, data: (await pc.getTransaction({ hash: tx })).input }) as any;
      st = { main: d.args[0], rec: d.args[1], epoch: 0 };
    } else {
      const a = accounts.get(id);
      st = a && Number(a.keyEpoch) === 0 ? { main: keyBytes(a.main), rec: keyBytes(a.recovery), epoch: 0 } : { epoch: 0 };
    }
    keyState.set(id, st);
  }
  return st;
};
const OP_FAILED_TOPIC = keccak256(new TextEncoder().encode("OpFailed(uint256,uint32,uint8,bytes)"));
for (const l of leafLogs) {
  if (l.args.recoveryKey) continue;
  const tx = await pc.getTransaction({ hash: l.transactionHash });
  if (tx.to?.toLowerCase() !== vault.toLowerCase()) continue;
  const d = decodeFunctionData({ abi: vAbi, data: tx.input }) as any;
  if (d.functionName !== "execute") continue;
  const [accountId, opType, opData, deadline, sig] = d.args;
  const st = await stateOf(accountId);
  past.push({ hash: l.transactionHash, from: tx.from, accountId, opType: Number(opType), opData, deadline, sig, leaf: leafOf(sig), mainKey: st.main, recKey: st.rec, epoch: st.epoch });
  const rc = await pc.getTransactionReceipt({ hash: l.transactionHash });
  const failed = rc.logs.some((x) => x.address.toLowerCase() === vault.toLowerCase() && x.topics[0] === OP_FAILED_TOPIC);
  if (!failed && (Number(opType) === OP.RotateKey || Number(opType) === OP.RotateRecovery)) {
    const [newPub] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes" }], opData) as [Hex, Hex];
    if (Number(opType) === OP.RotateKey) { st.main = newPub; st.epoch += 1; } else st.rec = newPub;
  }
}
console.log(`past execute() with LMS signatures on v3: ${past.map((p) => `#${p.accountId}/${opName(p.opType)}/leaf${p.leaf}`).join(" ") || "none"}`);

// ------------------------------------------------------------------------------- keys

console.log("\nbuilding throwaway LMS H10/W4 trees (about 1M SHA-256 calls each)...");
const t0 = Date.now();
const mk = () => new LmsPrivateKey(QWADDLE_LMS, QWADDLE_LMOTS, randomBytes(16), randomBytes(32));
const xMain = mk(); // main key of the injected throwaway account
const xRec = mk(); // its recovery key
const atk = mk(); // key an attacker would like to install (rotate / recovery target)
const atk2 = mk(); // "right format, wrong key" signer
const xMainPub = hex(xMain.publicKey()), xRecPub = hex(xRec.publicKey()), atkPub = hex(atk.publicKey());
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);

// Throwaway account, only ever present inside eth_call state overrides.
const X = accountCount + 1000n;
const X_COSIGNER = rndAddr();
names.set(X_COSIGNER.toLowerCase(), `cosigner #X`);
const X_LEAF = 5;
const xOverride: Override = [{
  address: vault,
  stateDiff: accountDiff(X, { cosigner: X_COSIGNER, nextLeaf: X_LEAF, recoveryNextLeaf: 1, keyEpoch: 0, listingGen: 0, main: xMainPub, recovery: xRecPub, balance: 0n }),
}];
{
  const back = (await pc.call({ to: vault, data: encodeFunctionData({ abi: vAbi, functionName: "getAccount", args: [X] }), stateOverride: xOverride as any })).data!;
  const a = decodeFunctionResult({ abi: vAbi, functionName: "getAccount", data: back }) as any;
  if (a.cosigner.toLowerCase() !== X_COSIGNER.toLowerCase() || keyBytes(a.main).toLowerCase() !== xMainPub.toLowerCase() || a.nextLeaf !== X_LEAF) throw new Error("throwaway account override did not read back");
  console.log(`throwaway account #${X} injected with state override (cosigner ${X_COSIGNER}, nextLeaf ${X_LEAF})`);
}
// Off-chain digest must equal the vault's (used for the wrong-chain / wrong-vault cases).
{
  const on = await digest(X, 0, X_LEAF, OP.TransferNft, DEADLINE, "0x1234");
  const off = hex(offchainOpDigest({ chainId, vault, accountId: X, keyEpoch: 0n, leaf: X_LEAF, opType: OP.TransferNft, deadline: DEADLINE, opData: bytes("0x1234") }));
  if (on !== off) throw new Error("off-chain opDigest differs from the vault's");
}
const signX = async (op: number, data: Hex, o: { id?: bigint; leaf?: number; deadline?: bigint; epoch?: number; chain?: bigint; v?: Address; key?: LmsPrivateKey } = {}): Promise<Hex> => {
  const leaf = o.leaf ?? X_LEAF;
  const d = hex(offchainOpDigest({ chainId: o.chain ?? chainId, vault: o.v ?? vault, accountId: o.id ?? X, keyEpoch: BigInt(o.epoch ?? 0), leaf, opType: op, deadline: o.deadline ?? DEADLINE, opData: bytes(data) }));
  return hex((o.key ?? xMain).sign(leaf, bytes(d)));
};

// Donor: a real signature from another account's execute() on chain; fall back to the throwaway account.
type Donor = { from: string; accountId: bigint; opType: number; opData: Hex; deadline: bigint; sig: Hex; leaf: number };
const realDonors: Donor[] = past.map((p) => ({ ...p, from: `#${p.accountId} tx ${p.hash.slice(0, 10)}` }));
const xDonor: Donor = { from: `throwaway #X`, accountId: X, opType: OP.WithdrawEth, opData: enc("address,uint256", [X_COSIGNER, 0n]), deadline: DEADLINE, sig: "0x", leaf: X_LEAF };
xDonor.sig = await signX(xDonor.opType, xDonor.opData);

// Check the real donor signatures off-chain against the key their account had when signing.
for (const p of past) {
  if (!p.mainKey) continue;
  const dig = await digest(p.accountId, p.epoch, p.leaf, p.opType, p.deadline, p.opData);
  console.log(`off-chain lmsVerify of ${p.hash.slice(0, 10)} (#${p.accountId} ${opName(p.opType)} epoch ${p.epoch} leaf ${p.leaf}) with the key the account had then: ${lmsVerify(bytes(p.mainKey), bytes(dig), bytes(p.sig))}`);
}

// ---------------------------------------------------------------------- per-target suite

const allOps = [0, ...Object.values(OP), 12, 255];
async function opDataFor(id: bigint, op: number, a: any): Promise<Hex> {
  switch (op) {
    case OP.WithdrawEth: return enc("address,uint256", [STRANGER, a.balance > 0n ? a.balance : 1n]);
    case OP.UnvaultNft: return enc("address,uint256,address", [GENESIS, 1n, STRANGER]);
    case OP.TransferNft: return enc("address,uint256,uint256", [GENESIS, 1n, X]);
    case OP.List: return enc("address,uint256,uint256", [GENESIS, 1n, 1n]);
    case OP.Cancel: return enc("uint256", [1n]);
    case OP.RotateKey: return enc("bytes,bytes", [atkPub, hex(atk.sign(0, bytes(await keyPop(id, OP.RotateKey, atkPub))))]);
    case OP.RotateRecovery: return enc("bytes,bytes", [atkPub, hex(atk.sign(0, bytes(await keyPop(id, OP.RotateRecovery, atkPub))))]);
    case OP.SetCosigner: return enc("address", [STRANGER]);
    case OP.StartRecovery: return enc("address,bytes", [STRANGER, atkPub]);
    case OP.Open: return "0x";
    default: return "0x";
  }
}

const SIG = ["BadSignature"];
const LEAF = ["BadLeaf"];
for (const [id, a] of accounts) {
  const T = `#${id}`;
  const C = a.cosigner as Address;
  const leaf = Number(a.nextLeaf);
  const epoch = Number(a.keyEpoch);
  console.log(`\n=== target ${T} (cosigner ${C}, nextLeaf ${leaf}) ===`);

  for (const op of allOps) {
    const data = await opDataFor(id, op, a);
    const n = opName(op);
    await sim(T, "A random sig", C, vault, exec(id, op, data, DEADLINE, randomSig(leaf)), `${n}: random 2508-byte sig, leaf ${leaf}`, { want: SIG });
    await sim(T, "B zero sig", C, vault, exec(id, op, data, DEADLINE, zeroSig(leaf)), `${n}: all-zero 2508-byte sig, leaf field ${leaf}`, { want: SIG });
    const dig = await digest(id, epoch, leaf, op, DEADLINE, data);
    await sim(T, "C wrong key", C, vault, exec(id, op, data, DEADLINE, hex(atk2.sign(leaf, bytes(dig)))), `${n}: fresh LMS key signs the exact ${T} digest`, { want: SIG });
    const donors = realDonors.filter((d) => d.accountId !== id);
    for (const d of donors.length ? donors : [xDonor]) {
      await sim(T, "D stolen sig retargeted", C, vault, exec(id, op, data, DEADLINE, d.leaf >= leaf ? d.sig : withLeaf(d.sig, leaf)), `${n}: real sig of ${d.from} (leaf ${d.leaf}${d.leaf >= leaf ? "" : `->${leaf}`}) with attacker opData`, { want: SIG });
    }
  }

  // Malformed / truncated signatures and leaf games (TransferNft opData).
  const tData = await opDataFor(id, OP.TransferNft, a);
  const mal: [string, Hex, string[]][] = [
    ["empty sig", "0x", SIG],
    ["3-byte sig", "0x000001", SIG],
    ["4-byte sig (leaf only)", withLeaf("0x00000000", leaf), SIG],
    ["100-byte sig", randomSig(leaf, 100), SIG],
    ["2507-byte sig (truncated by 1)", randomSig(leaf, QWADDLE_SIG_LENGTH - 1), SIG],
    ["2509-byte sig", randomSig(leaf, QWADDLE_SIG_LENGTH + 1), SIG],
    ["all-zero 2508 bytes (leaf 0)", zeroSig(null), leaf > 0 ? LEAF : SIG],
    ["truncated throwaway-valid sig (first 2000 bytes)", (xDonor.sig.slice(0, 2 + 4000) as Hex), SIG],
    ["leaf 1024 (out of range)", randomSig(1024), LEAF],
    ["leaf 0xffffffff", randomSig(0xffffffff), LEAF],
  ];
  if (leaf > 0) mal.push([`leaf ${leaf - 1} (already spent)`, randomSig(leaf - 1), LEAF]);
  for (const [what, sig, want] of mal) await sim(T, "E malformed sig", C, vault, exec(id, OP.TransferNft, tData, DEADLINE, sig), `TransferNft: ${what}`, { want });

  // Valid signatures of the throwaway account re-targeted to this account.
  for (const op of [OP.WithdrawEth, OP.TransferNft, OP.SetCosigner, OP.RotateKey]) {
    const data = await opDataFor(id, op, a);
    const s = await signX(op, data, { leaf: Math.max(leaf, X_LEAF) });
    await sim(T, "F valid sig, other account", C, vault, exec(id, op, data, DEADLINE, s), `${opName(op)}: throwaway #X key, valid for #X, sent for ${T}`, { want: SIG });
    const s2 = await signX(op, data, { id, leaf: Math.max(leaf, X_LEAF), epoch });
    await sim(T, "F valid sig, other account", C, vault, exec(id, op, data, DEADLINE, s2), `${opName(op)}: throwaway key signs ${T}'s own digest fields`, { want: SIG });
  }

  // Expired deadline and wrong deadline.
  await sim(T, "G deadline", C, vault, exec(id, OP.WithdrawEth, await opDataFor(id, OP.WithdrawEth, a), EXPIRED, randomSig(leaf)), "WithdrawEth: deadline 60s in the past", { want: ["Expired"] });
  await sim(T, "G deadline", C, vault, exec(id, OP.WithdrawEth, await opDataFor(id, OP.WithdrawEth, a), 0n, randomSig(leaf)), "WithdrawEth: deadline 0", { want: ["Expired"] });

  // Wrong sender with otherwise identical calls.
  await sim(T, "H wrong sender", STRANGER, vault, exec(id, OP.WithdrawEth, await opDataFor(id, OP.WithdrawEth, a), DEADLINE, randomSig(leaf)), "WithdrawEth from a stranger", { want: ["NotCosigner"] });
  for (const d of realDonors.filter((d) => d.accountId === id)) {
    await sim(T, "H same-account replay", C, vault, exec(id, d.opType, d.opData, d.deadline > NOW ? d.deadline : DEADLINE, d.sig), `replay ${d.from} ${opName(d.opType)} leaf ${d.leaf} verbatim from its cosigner`, { want: d.deadline > NOW ? LEAF : LEAF });
  }

  // startRecovery forgeries (anyone may call it; the recovery key is the only factor).
  const rLeaf = Number(a.recoveryNextLeaf);
  const atkPopRec = hex(atk.sign(0, bytes(await keyPop(id, OP.StartRecovery, atkPub))));
  const recDig = await digest(id, epoch, rLeaf, OP.StartRecovery, DEADLINE, enc("address,bytes", [STRANGER, atkPub]));
  const recTries: [string, Hex, string[]][] = [
    ["random recovery sig", randomSig(rLeaf), SIG],
    ["all-zero recovery sig", zeroSig(rLeaf), SIG],
    ["truncated recovery sig (2507 bytes)", randomSig(rLeaf, QWADDLE_SIG_LENGTH - 1), SIG],
    ["fresh LMS key signs the exact recovery digest", hex(atk2.sign(rLeaf, bytes(recDig))), SIG],
    [`throwaway #X recovery key, valid for #X, sent for ${T}`, hex(xRec.sign(Math.max(rLeaf, 1), bytes(await digest(X, 0, Math.max(rLeaf, 1), OP.StartRecovery, DEADLINE, enc("address,bytes", [STRANGER, atkPub]))))), SIG],
    ...realDonors.filter((d) => d.accountId !== id).map((d) => [`real main-key sig of ${d.from}`, d.leaf >= rLeaf ? d.sig : withLeaf(d.sig, rLeaf), SIG] as [string, Hex, string[]]),
  ];
  if (rLeaf > 0) recTries.push([`recovery leaf ${rLeaf - 1} (spent)`, randomSig(rLeaf - 1), LEAF]);
  for (const [what, sig, want] of recTries) {
    for (const from of [STRANGER, C]) {
      await sim(T, "I startRecovery forged", from, vault, startRec(id, STRANGER, atkPub, atkPopRec, DEADLINE, sig), `startRecovery -> stranger cosigner: ${what}`, { want });
    }
  }
  await sim(T, "I startRecovery forged", C, vault, startRec(id, STRANGER, atkPub, atkPopRec, EXPIRED, randomSig(rLeaf)), "startRecovery with an expired deadline", { want: ["Expired"] });
  await sim(T, "I startRecovery forged", C, vault, startRec(id, STRANGER, atkPub, randomSig(0), DEADLINE, hex(atk2.sign(rLeaf, bytes(recDig)))), "startRecovery with a forged new-key PoP", { want: SIG });
  await sim(T, "I startRecovery forged", STRANGER, vault, encodeFunctionData({ abi: vAbi, functionName: "finalizeRecovery", args: [id] }), "finalizeRecovery with nothing pending", { want: ["NoRecovery"] });
  {
    // A pending recovery that is ready: only its new cosigner may finalize it.
    const rb = mapSlot(id, S.recoveries);
    const NEWC = rndAddr();
    const ov: Override = [{ address: vault, stateDiff: [
      { slot: word(rb), value: word(((NOW - 10n) << 160n) | BigInt(NEWC)) },
      { slot: word(rb + 1n), value: word(BigInt("0x" + atkPub.slice(2 + 16, 2 + 48))) },
      { slot: word(rb + 2n), value: word(BigInt("0x" + atkPub.slice(2 + 48))) },
    ] }];
    const back = (await pc.call({ to: vault, data: encodeFunctionData({ abi: vAbi, functionName: "getRecovery", args: [id] }), stateOverride: ov as any })).data!;
    const r = decodeFunctionResult({ abi: vAbi, functionName: "getRecovery", data: back }) as any;
    if (r.newCosigner.toLowerCase() !== NEWC.toLowerCase()) throw new Error("recovery slot override did not read back");
    names.set(NEWC.toLowerCase(), "recovery's new cosigner");
    await sim(T, "I startRecovery forged", STRANGER, vault, encodeFunctionData({ abi: vAbi, functionName: "finalizeRecovery", args: [id] }), "finalizeRecovery of a ready (overridden) recovery from a stranger", { override: ov, want: ["NotCosigner"] });
    await sim(T, "I startRecovery forged", C, vault, encodeFunctionData({ abi: vAbi, functionName: "finalizeRecovery", args: [id] }), "finalizeRecovery of a ready (overridden) recovery from the old cosigner", { override: ov, want: ["NotCosigner"] });
    await sim(T, "P positive control", NEWC, vault, encodeFunctionData({ abi: vAbi, functionName: "finalizeRecovery", args: [id] }), "finalizeRecovery from the recovery's own new cosigner (override)", { override: ov, expect: "success" });
  }

  // acceptCosigner.
  const accept = encodeFunctionData({ abi: vAbi, functionName: "acceptCosigner", args: [id] });
  await sim(T, "J acceptCosigner", STRANGER, vault, accept, "acceptCosigner from a stranger, nothing proposed", { want: ["NotCosigner"] });
  await sim(T, "J acceptCosigner", C, vault, accept, "acceptCosigner from the current cosigner, nothing proposed", { want: ["NotCosigner"] });
  {
    const PROP = rndAddr();
    names.set(PROP.toLowerCase(), "proposed cosigner");
    const ov: Override = [{ address: vault, stateDiff: [{ slot: word(mapSlot(id, S.pendingCosigner)), value: word(BigInt(PROP)) }] }];
    const back = await pc.call({ to: vault, data: encodeFunctionData({ abi: vAbi, functionName: "pendingCosigner", args: [id] }), stateOverride: ov as any });
    if (BigInt(back.data!) !== BigInt(PROP)) throw new Error("pendingCosigner override did not read back");
    await sim(T, "J acceptCosigner", STRANGER, vault, accept, "acceptCosigner from a stranger while another address is proposed", { override: ov, want: ["NotCosigner"] });
    await sim(T, "J acceptCosigner", C, vault, accept, "acceptCosigner from the current cosigner while another address is proposed", { override: ov, want: ["NotCosigner"] });
    await sim(T, "P positive control", PROP, vault, accept, "acceptCosigner from the proposed address (override)", { override: ov, expect: "success" });
  }
}

// ---------------------------------------------------------------- throwaway account (#X)

console.log(`\n=== throwaway account #X (${X}), valid key held by this script ===`);
const xd = enc("address,uint256", [X_COSIGNER, 0n]);
const xo = { override: xOverride };
await sim("#X", "P positive control", X_COSIGNER, vault, exec(X, OP.WithdrawEth, xd, DEADLINE, await signX(OP.WithdrawEth, xd)), "WithdrawEth 0 wei, correctly signed, from #X cosigner", { ...xo, expect: "success" });
await sim("#X", "P positive control", X_COSIGNER, vault, exec(X, OP.Cancel, enc("uint256", [1n]), DEADLINE, await signX(OP.Cancel, enc("uint256", [1n]))), "Cancel listing 1 (not #X's), correctly signed: leaf spent, body fails", { ...xo, expect: "success" });
for (const op of Object.values(OP)) {
  const data = await opDataFor(X, op, { balance: 0n });
  const good = await signX(op, data);
  const n = opName(op);
  await sim("#X", "K expired", X_COSIGNER, vault, exec(X, op, data, EXPIRED, await signX(op, data, { deadline: EXPIRED })), `${n}: valid sig over an expired deadline`, { ...xo, want: ["Expired"] });
  await sim("#X", "K deadline swap", X_COSIGNER, vault, exec(X, op, data, DEADLINE + 1n, good), `${n}: valid sig, deadline changed by 1s`, { ...xo, want: SIG });
  await sim("#X", "L wrong chain", X_COSIGNER, vault, exec(X, op, data, DEADLINE, await signX(op, data, { chain: 1n })), `${n}: valid key, digest for chain 1`, { ...xo, want: SIG });
  await sim("#X", "L wrong vault", X_COSIGNER, vault, exec(X, op, data, DEADLINE, await signX(op, data, { v: OTHER_VAULT })), `${n}: valid key, digest for vault ${OTHER_VAULT.slice(0, 8)}`, { ...xo, want: SIG });
  await sim("#X", "L wrong epoch", X_COSIGNER, vault, exec(X, op, data, DEADLINE, await signX(op, data, { epoch: 1 })), `${n}: valid key, digest for keyEpoch 1`, { ...xo, want: SIG });
  await sim("#X", "L wrong op", X_COSIGNER, vault, exec(X, op === OP.List ? OP.Cancel : OP.List, data, DEADLINE, good), `${n} sig submitted as ${op === OP.List ? "Cancel" : "List"}`, { ...xo, want: SIG });
  await sim("#X", "L wrong data", X_COSIGNER, vault, exec(X, op, (data + "00") as Hex, DEADLINE, good), `${n}: valid sig, opData with one extra byte`, { ...xo, want: SIG });
  await sim("#X", "L recovery key as main", X_COSIGNER, vault, exec(X, op, data, DEADLINE, await signX(op, data, { key: xRec })), `${n}: signed by #X's recovery key instead of main`, { ...xo, want: SIG });
  await sim("#X", "M wrong sender", STRANGER, vault, exec(X, op, data, DEADLINE, good), `${n}: valid sig sent by a stranger`, { ...xo, want: ["NotCosigner"] });
}
{
  const s = await signX(OP.WithdrawEth, xd);
  const flipped = bytes(s); flipped[300] ^= 1;
  await sim("#X", "L bit flip", X_COSIGNER, vault, exec(X, OP.WithdrawEth, xd, DEADLINE, hex(flipped)), "WithdrawEth: valid sig with one bit flipped", { ...xo, want: SIG });
  await sim("#X", "L leaf rewrite", X_COSIGNER, vault, exec(X, OP.WithdrawEth, xd, DEADLINE, withLeaf(s, X_LEAF + 1)), "WithdrawEth: valid sig with its leaf field moved to the next leaf", { ...xo, want: SIG });
  await sim("#X", "L spent leaf", X_COSIGNER, vault, exec(X, OP.WithdrawEth, xd, DEADLINE, await signX(OP.WithdrawEth, xd, { leaf: X_LEAF - 1 })), "WithdrawEth: valid sig on a spent leaf", { ...xo, want: LEAF });
  // Recovery on #X.
  const pop = hex(atk.sign(0, bytes(await keyPop(X, OP.StartRecovery, atkPub))));
  const rd = enc("address,bytes", [STRANGER, atkPub]);
  const rsig = async (o: { deadline?: bigint; chain?: bigint; v?: Address; key?: LmsPrivateKey; nc?: Address } = {}) =>
    hex((o.key ?? xRec).sign(1, bytes(hex(offchainOpDigest({ chainId: o.chain ?? chainId, vault: o.v ?? vault, accountId: X, keyEpoch: 0n, leaf: 1, opType: OP.StartRecovery, deadline: o.deadline ?? DEADLINE, opData: bytes(o.nc ? enc("address,bytes", [o.nc, atkPub]) : rd) })))));
  await sim("#X", "P positive control", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, DEADLINE, await rsig()), "startRecovery with #X's real recovery key (anyone may send it)", { ...xo, expect: "success" });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, EXPIRED, await rsig({ deadline: EXPIRED })), "startRecovery: valid recovery sig, expired deadline", { ...xo, want: ["Expired"] });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, rndAddr(), atkPub, pop, DEADLINE, await rsig()), "startRecovery: valid sig, newCosigner swapped", { ...xo, want: SIG });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, DEADLINE, await rsig({ chain: 1n })), "startRecovery: digest for chain 1", { ...xo, want: SIG });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, DEADLINE, await rsig({ v: OTHER_VAULT })), "startRecovery: digest for another vault", { ...xo, want: SIG });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, DEADLINE, await rsig({ key: xMain })), "startRecovery signed by the main key", { ...xo, want: SIG });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, hex(atk.sign(0, bytes(await keyPop(X, OP.RotateKey, atkPub)))), DEADLINE, await rsig()), "startRecovery: new-key PoP made for RotateKey", { ...xo, want: SIG });
  await sim("#X", "N recovery variants", STRANGER, vault, startRec(X, STRANGER, atkPub, pop, DEADLINE, (await rsig()).slice(0, -2) as Hex), "startRecovery: valid sig truncated by 1 byte", { ...xo, want: SIG });
}

// ------------------------------------------- donor signature is genuine (rollback control)

for (const p of past) {
  if (!p.mainKey || !p.recKey) continue;
  const a = accounts.get(p.accountId)!;
  const ov: Override = [{ address: vault, stateDiff: accountDiff(p.accountId, { cosigner: p.from, nextLeaf: p.leaf, recoveryNextLeaf: Number(a.recoveryNextLeaf), keyEpoch: p.epoch, listingGen: Number(a.listingGen), main: p.mainKey, recovery: p.recKey, balance: a.balance }) }];
  // If the donor's deadline has passed, run the call at a block time just before it.
  const time = p.deadline > NOW ? undefined : p.deadline - 30n;
  await sim(`#${p.accountId}`, "P positive control", p.from, vault, exec(p.accountId, p.opType, p.opData, p.deadline, p.sig), `donor ${p.hash.slice(0, 10)} replayed with #${p.accountId} rolled back to epoch ${p.epoch} / leaf ${p.leaf}${time ? " at a block time before its deadline" : ""}: LMS check passes`, { override: ov, expect: "success", time });
  const t = bytes(p.sig); t[200] ^= 1;
  await sim(`#${p.accountId}`, "P positive control", p.from, vault, exec(p.accountId, p.opType, p.opData, p.deadline, hex(t)), "same rollback, one bit of the donor sig flipped", { override: ov, want: SIG, time });
}

// ------------------------------------------------------------- marketplace and collection

console.log("\n=== marketplace / collection ===");
const price = await pc.readContract({ address: GENESIS, abi: colAbi, functionName: "price" });
const minted = await pc.readContract({ address: GENESIS, abi: colAbi, functionName: "totalMinted" });
const rich = (who: Address): Override => [{ address: who, balance: 10n ** 24n }];
const listingCount = await pc.readContract({ address: vault, abi: vAbi, functionName: "listingCount" });
const buyCases = async (lid: bigint, lprice: bigint, ov: Override, tag: string) => {
  const buy = encodeFunctionData({ abi: vAbi, functionName: "buy", args: [lid, 2n <= accountCount ? 2n : 1n] });
  for (const [what, v] of [["0", 0n], ["price-1", lprice - 1n], ["price+1", lprice + 1n], ["price/2", lprice / 2n], ["1 wei", 1n], ["2x price", lprice * 2n]] as const) {
    await sim("market", "Q buy wrong value", STRANGER, vault, buy, `buy ${tag} listing ${lid} (price ${lprice}) paying ${what}`, { value: v, override: ov, want: ["WrongPrice"] });
  }
  await sim("market", "P positive control", STRANGER, vault, buy, `buy ${tag} listing ${lid} paying exactly ${lprice}`, { value: lprice, override: ov, expect: "success" });
};
let realActive = 0;
for (let lid = 1n; lid <= listingCount; lid++) {
  const l = await pc.readContract({ address: vault, abi: vAbi, functionName: "getListing", args: [lid] });
  if (!(await pc.readContract({ address: vault, abi: vAbi, functionName: "isListingValid", args: [lid] }))) continue;
  realActive++;
  await buyCases(lid, l.price, rich(STRANGER), "live");
}
await sim("market", "Q buy wrong value", STRANGER, vault, encodeFunctionData({ abi: vAbi, functionName: "buy", args: [listingCount + 1n, 1n] }), `buy non-existent listing ${listingCount + 1n} paying 1 ETH`, { value: 10n ** 18n, override: rich(STRANGER), want: ["ListingInactive"] });
if (!realActive) {
  // No live listing: inject one (eth_call only). Seller #1 holds Genesis token T_ID in the override.
  const seller = 1n, lid = listingCount + 1n, T_ID = 777n, LP = price * 3n;
  const sa = accounts.get(seller)!;
  const lb = mapSlot(lid, S.listings);
  const hb = mapSlot(seller, S.holdings); // array length slot
  const he = BigInt(keccak256(word(hb)));
  const ov: Override = [{ address: vault, stateDiff: [
    { slot: word(lb), value: word(BigInt(GENESIS)) },
    { slot: word(lb + 1n), value: word(T_ID) },
    { slot: word(lb + 2n), value: word(seller) },
    { slot: word(lb + 3n), value: word(LP) },
    { slot: word(lb + 4n), value: word((1n << 32n) | BigInt(sa.listingGen)) },
    { slot: word(mapSlot(T_ID, word(mapSlot(GENESIS, S.activeListing)))), value: word(lid) },
    { slot: word(mapSlot(T_ID, word(mapSlot(GENESIS, S.ownerAccount)))), value: word(seller) },
    { slot: word(hb), value: word(1n) },
    { slot: word(he), value: word(BigInt(GENESIS)) },
    { slot: word(he + 1n), value: word(T_ID) },
    { slot: word(mapSlot(T_ID, word(mapSlot(GENESIS, S.holdingIndex)))), value: word(1n) },
  ] }, { address: STRANGER, balance: 10n ** 24n }];
  const ok = await pc.call({ to: vault, data: encodeFunctionData({ abi: vAbi, functionName: "isListingValid", args: [lid] }), stateOverride: ov as any });
  if (BigInt(ok.data!) !== 1n) throw new Error("injected listing is not valid");
  console.log(`no live listing: injected listing ${lid} (Genesis #${T_ID} by #${seller}, ${LP} wei) with a state override`);
  await buyCases(lid, LP, ov, "injected");
}
// mint() with a wrong value (public entry point that takes ETH).
for (const [what, v] of [["0", 0n], ["price-1", price - 1n], ["price+1", price + 1n]] as const) {
  await sim("market", "Q mint wrong value", STRANGER, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "mint", args: [1n, 1n] }), `Genesis.mint(1) paying ${what}`, { value: v, override: rich(STRANGER), want: ["WrongPayment"] });
}
await sim("market", "P positive control", STRANGER, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "mint", args: [1n, 1n] }), `Genesis.mint(1) paying exactly ${price}`, { value: price, override: rich(STRANGER), expect: "success" });

// Direct transferFrom into the vault (would leave a token credited to no account).
{
  const tid = minted + 50n; // not minted yet: give it to the stranger in the override
  const ov: Override = [{ address: GENESIS, stateDiff: [
    { slot: word(mapSlot(tid, ERC721_OWNERS)), value: word(BigInt(STRANGER)) },
    { slot: word(mapSlot(STRANGER, ERC721_BALANCES)), value: word(1n) },
  ] }];
  const own = await pc.call({ to: GENESIS, data: encodeFunctionData({ abi: colAbi, functionName: "ownerOf", args: [tid] }), stateOverride: ov as any });
  if (BigInt(own.data!) !== BigInt(STRANGER)) throw new Error("ERC721 owner override did not read back");
  await sim("market", "R direct deposit", STRANGER, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "transferFrom", args: [STRANGER, vault, tid] }), `Genesis.transferFrom(owner -> vault, #${tid}) by its owner (override)`, { override: ov, want: ["NoDirectDeposit"] });
  await sim("market", "R direct deposit", STRANGER, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "safeTransferFrom", args: [STRANGER, vault, tid] }), `Genesis.safeTransferFrom(owner -> vault, #${tid}) by its owner (override)`, { override: ov, want: ["NoDirectDeposit"] });
  for (const [id, a] of accounts) {
    await sim("market", "R direct deposit", a.cosigner, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "transferFrom", args: [STRANGER, vault, tid] }), `Genesis.transferFrom(stranger -> vault) sent by cosigner #${id}`, { override: ov, want: ["NoDirectDeposit"] });
  }
  await sim("market", "P positive control", STRANGER, GENESIS, encodeFunctionData({ abi: colAbi, functionName: "transferFrom", args: [STRANGER, rndAddr(), tid] }), `Genesis.transferFrom(owner -> other EOA, #${tid}) (override)`, { override: ov, expect: "success" });
}

// --------------------------------------------------------------------------- report

const fails = rows.filter((r) => !r.ok);
const attacks = rows.filter((r) => r.expect !== "success");
const controls = rows.filter((r) => r.expect === "success");
console.log("\n| # | target | group | from | attempt | expected | result | ok |\n|---|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.n} | ${r.target} | ${r.group} | ${r.from} | ${r.attempt} | ${r.expect} | ${r.result} | ${r.ok ? "yes" : "NO"} |`);
const byReason = new Map<string, number>();
for (const r of attacks) byReason.set(r.result.replace(/\(.*$/, ""), (byReason.get(r.result.replace(/\(.*$/, "")) ?? 0) + 1);
console.log(`\nattack attempts: ${attacks.length}, reverted for the expected reason: ${attacks.filter((r) => r.ok).length}`);
console.log(`revert reasons: ${[...byReason].map(([k, v]) => `${k} x${v}`).join(", ")}`);
console.log(`positive controls: ${controls.length}, passed: ${controls.filter((r) => r.ok).length}`);
console.log(`${rows.length} simulations, ${fails.length} unexpected outcomes. Nothing was broadcast.`);
if (fails.length) process.exitCode = 1;
