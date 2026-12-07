/**
 * Encrypted storage for the 32-byte main master secret.
 *
 * - The secret never leaves the browser unencrypted: localStorage and the backup file
 *   hold AES-256-GCM ciphertext under a key stretched from the password with
 *   PBKDF2-SHA256 (600 000 iterations).
 * - The recovery secret is NOT stored here. It is shown once at account creation and
 *   must be written down offline, so a compromised browser cannot start a recovery.
 */

export interface KeyFile {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iter: number;
  salt: string;
  iv: string;
  ct: string;
  chainId: number;
  vault: string;
  accountId?: string;
  createdAt: number;
  /** Highest one-time key index used per LMS key id (hex of I), copied in when downloaded. */
  leaves?: Record<string, number>;
  /** Digest each key's leaf 0 signed (proof of possession), copied in when downloaded. */
  pops?: Record<string, string>;
}

const ITERATIONS = 600_000;
/** PBKDF2 rounds a key file may ask for. Outside this range Unlock could hang for minutes. */
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000;
/** One-time keys per LMS tree (H10). Same as LEAVES in session.ts. */
const KEY_LEAVES = 1024;
const AAD = new TextEncoder().encode("qwaddle-key-v1");

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function fromHex(h: string): Uint8Array {
  const s = h.replace(/^0x/, "").replace(/\s+/g, "");
  if (!/^([0-9a-fA-F]{2})*$/.test(s)) throw new Error("invalid hex");
  return Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
}

export function newSecret(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

async function deriveKey(password: string, salt: Uint8Array, iter: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptSecret(
  secret: Uint8Array,
  password: string,
  meta: { chainId: number; vault: string },
): Promise<KeyFile> {
  if (password.length < 10) throw new Error("Password must be at least 10 characters");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: AAD }, key, secret as BufferSource),
  );
  return {
    v: 1,
    kdf: "PBKDF2-SHA256",
    iter: ITERATIONS,
    salt: toHex(salt),
    iv: toHex(iv),
    ct: toHex(ct),
    chainId: meta.chainId,
    vault: meta.vault.toLowerCase(),
    createdAt: Date.now(),
  };
}

export async function decryptSecret(file: KeyFile, password: string): Promise<Uint8Array> {
  if (!itersOk(file.iter)) throw new Error("This key file has unsupported key-derivation settings.");
  const key = await deriveKey(password, fromHex(file.salt), file.iter);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromHex(file.iv) as BufferSource, additionalData: AAD },
      key,
      fromHex(file.ct) as BufferSource,
    );
    return new Uint8Array(pt);
  } catch {
    throw new Error("Wrong password or damaged key file");
  }
}

const slot = (chainId: number, vault: string) => `qwaddle:key:${chainId}:${vault.toLowerCase()}`;

const itersOk = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= MIN_ITERATIONS && n <= MAX_ITERATIONS;
const hexBytes = (v: unknown, min: number, max: number) =>
  typeof v === "string" && /^([0-9a-fA-F]{2})+$/.test(v) && v.length / 2 >= min && v.length / 2 <= max;

/**
 * Why `f` is not a usable key file, or null when it is. Checks every field the app reads,
 * so a damaged or edited file is refused before it is saved or decrypted.
 */
export function keyFileProblem(f: unknown): string | null {
  if (!f || typeof f !== "object" || Array.isArray(f)) return "Not a Qwaddle key file.";
  const k = f as Record<string, unknown>;
  if (k.v !== 1 || k.kdf !== "PBKDF2-SHA256") return "Not a Qwaddle key file.";
  if (!itersOk(k.iter)) return "This key file has unsupported key-derivation settings.";
  if (!hexBytes(k.salt, 16, 64) || !hexBytes(k.iv, 12, 12) || !hexBytes(k.ct, 17, 4096)) {
    return "Not a Qwaddle key file (the encrypted key is damaged).";
  }
  if (typeof k.chainId !== "number" || !Number.isSafeInteger(k.chainId) || k.chainId <= 0) return "Not a Qwaddle key file (no network).";
  if (typeof k.vault !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(k.vault)) return "Not a Qwaddle key file (no vault address).";
  if (k.accountId !== undefined && !(typeof k.accountId === "string" && /^[1-9][0-9]{0,30}$/.test(k.accountId))) {
    return "Not a Qwaddle key file (the account number is not valid).";
  }
  for (const rec of [k.leaves, k.pops]) {
    if (rec !== undefined && (rec === null || typeof rec !== "object" || Array.isArray(rec))) return "Not a Qwaddle key file.";
  }
  return null;
}

function parseStored(raw: string | null): KeyFile | null {
  if (!raw) return null;
  try {
    const f = JSON.parse(raw) as unknown;
    return keyFileProblem(f) === null ? (f as KeyFile) : null;
  } catch {
    return null;
  }
}

/**
 * Whether `f` looks like an encrypted key file at all (v, salt, iv and ct present), even if
 * its other fields fail keyFileProblem. Such an entry may still hold the only copy of a
 * secret, so it is never dropped from storage; it is only refused for use.
 */
export function looksLikeKeyFile(f: unknown): f is { v: unknown; salt: string; iv: string; ct: string } {
  if (!f || typeof f !== "object" || Array.isArray(f)) return false;
  const k = f as Record<string, unknown>;
  return k.v !== undefined && typeof k.salt === "string" && typeof k.iv === "string" && typeof k.ct === "string";
}

/** The current key file for this chain and vault. A damaged or invalid stored file counts as none (it stays stored). */
export function loadKeyFile(chainId: number, vault: string): KeyFile | null {
  return parseStored(localStorage.getItem(slot(chainId, vault)));
}

/**
 * The current slot's content when it holds something that is not a usable key file, so
 * the UI can offer it for download instead of hiding it. Null when empty or valid.
 */
export function unusableCurrentKeyFile(chainId: number, vault: string): HistoryEntry | null {
  const raw = localStorage.getItem(slot(chainId, vault));
  if (raw === null || parseStored(raw)) return null;
  return entryOf(parseJson(raw) ?? { unparsed: raw });
}

/** Whether this browser holds a key file with an opened account for this chain and vault. */
export function hasKeyFile(chainId: number, vault: string): boolean {
  return !!loadKeyFile(chainId, vault)?.accountId;
}

const historySlot = (chainId: number, vault: string) => `qwaddle:key-history:${chainId}:${vault.toLowerCase()}`;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** One stored history entry: `file` when it is usable, else the raw entry and why it is not. */
export interface HistoryEntry {
  file: KeyFile | null;
  raw: unknown;
  problem: string | null;
}

function entryOf(raw: unknown): HistoryEntry {
  const problem = keyFileProblem(raw);
  return { file: problem === null ? (raw as KeyFile) : null, raw, problem };
}

/**
 * Every entry of the history list exactly as stored, newest first. Nothing is filtered
 * out: an entry that fails validation may still hold a secret.
 */
function readHistoryRaw(chainId: number, vault: string): unknown[] {
  const raw = localStorage.getItem(historySlot(chainId, vault));
  if (raw === null) return [];
  const list = parseJson(raw);
  return Array.isArray(list) ? list : [];
}

/**
 * Writes the history list. If the slot holds something that is not a list (damaged), it is
 * copied to a side slot first, so writing never destroys anything.
 */
function writeHistoryRaw(chainId: number, vault: string, list: unknown[]) {
  const k = historySlot(chainId, vault);
  const old = localStorage.getItem(k);
  if (old !== null && !Array.isArray(parseJson(old))) localStorage.setItem(`${k}:damaged:${Date.now()}`, old);
  localStorage.setItem(k, JSON.stringify(list));
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Pure: the history after `prev` (the slot's old content, parsed, or `{ unparsed }` text)
 * is archived. Nothing already in `hist` is removed; `prev` is skipped only when it is the
 * very file being saved (same ciphertext) or an identical entry is already there.
 */
export function archiveInto(hist: unknown[], prev: unknown, savingCt: string): unknown[] {
  if (prev === undefined || prev === null) return hist;
  if (looksLikeKeyFile(prev) && prev.ct === savingCt) return hist;
  if (hist.some((h) => sameJson(h, prev))) return hist;
  return [prev, ...hist];
}

/**
 * Pure: the history after `file` was restored from it. Only entries for the same secret
 * (same ciphertext) whose metadata `file` fully covers are dropped: the restored file
 * itself, or the unfinished copy of it without an account number.
 */
export function withoutRestored(hist: unknown[], file: KeyFile): unknown[] {
  return hist.filter((h) => {
    if (!looksLikeKeyFile(h) || h.ct !== file.ct || keyFileProblem(h) !== null) return true;
    const acc = (h as KeyFile).accountId;
    return !(acc === undefined || acc === file.accountId);
  });
}

/**
 * Saves the key file for its chain and vault. Whatever was in that slot before (even a
 * file that fails validation, or text that is not JSON) is kept in the history list
 * first, so a later save (a new account, a recovery) never destroys an older secret.
 * The history is never trimmed.
 */
export function saveKeyFile(file: KeyFile) {
  const key = slot(file.chainId, file.vault);
  const prevRaw = localStorage.getItem(key);
  if (prevRaw !== null) {
    const parsed = parseJson(prevRaw);
    const prev = parsed === undefined ? { unparsed: prevRaw } : parsed;
    const hist = readHistoryRaw(file.chainId, file.vault);
    const next = archiveInto(hist, prev, file.ct);
    if (next !== hist) writeHistoryRaw(file.chainId, file.vault, next);
  }
  localStorage.setItem(key, JSON.stringify(file));
  // Ask the browser not to evict this origin's storage under pressure.
  void navigator.storage?.persist?.().catch(() => undefined);
}

/**
 * Makes an earlier key file (from keyFileHistory) the current one again. The file it
 * replaces moves into the history, so nothing is lost either way.
 */
export function restoreKeyFile(file: KeyFile) {
  saveKeyFile(file);
  const hist = readHistoryRaw(file.chainId, file.vault);
  const next = withoutRestored(hist, file);
  if (next.length !== hist.length) writeHistoryRaw(file.chainId, file.vault, next);
}

/** Usable key files replaced in this browser, newest first (for unlocking and checks). */
export function keyFileHistory(chainId: number, vault: string): KeyFile[] {
  return keyFileHistoryEntries(chainId, vault)
    .map((e) => e.file)
    .filter((f): f is KeyFile => !!f);
}

/** Every history entry, usable or not, newest first (for the Earlier key files list). */
export function keyFileHistoryEntries(chainId: number, vault: string): HistoryEntry[] {
  return readHistoryRaw(chainId, vault).map(entryOf);
}

/** Downloads a stored entry exactly as stored (for entries the app cannot use itself). */
export function downloadRawEntry(raw: unknown, name: string) {
  const text = raw && typeof raw === "object" && "unparsed" in raw && typeof raw.unparsed === "string" ? raw.unparsed : JSON.stringify(raw, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------- unfinished setups
//
// A key file without an account number is left by a setup that did not finish. Before a
// new recovery code is shown, each one must be settled: checked (its key opened nothing and
// no transaction of the wallet is pending) or discarded by the user. Settling only records
// the file's ciphertext here; the file itself stays stored.

const settledSlot = (chainId: number, vault: string) => `qwaddle:key-settled:${chainId}:${vault.toLowerCase()}`;

function settledSet(chainId: number, vault: string): Set<string> {
  const list = parseJson(localStorage.getItem(settledSlot(chainId, vault)) ?? "[]");
  return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
}

/** Marks an unfinished key file as checked or discarded, so it no longer blocks a new setup. */
export function settleUnfinished(chainId: number, vault: string, ct: string) {
  const s = settledSet(chainId, vault);
  s.add(ct);
  localStorage.setItem(settledSlot(chainId, vault), JSON.stringify([...s]));
}

/** Pure: unfinished files (no account number) that are not settled yet, without duplicates. */
export function pendingUnfinished(files: (KeyFile | null)[], settled: Set<string>): KeyFile[] {
  const seen = new Set<string>();
  const out: KeyFile[] = [];
  for (const f of files) {
    if (!f || f.accountId || settled.has(f.ct) || seen.has(f.ct)) continue;
    seen.add(f.ct);
    out.push(f);
  }
  return out;
}

/** Unfinished setups in this browser that still need a decision before a new code is shown. */
export function unsettledUnfinished(chainId: number, vault: string): KeyFile[] {
  return pendingUnfinished([loadKeyFile(chainId, vault), ...keyFileHistory(chainId, vault)], settledSet(chainId, vault));
}

/**
 * Parses and checks an imported key file. It changes nothing in this browser: the leaf
 * records the file carries are applied only once it is unlocked (applyKeyFileRecords).
 */
export function parseKeyFile(text: string): KeyFile {
  let f: unknown;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error("This is not a Qwaddle key file (it is damaged or not JSON).");
  }
  const problem = keyFileProblem(f);
  if (problem) throw new Error(problem);
  return f as KeyFile;
}

/**
 * Merges the leaf record and proof digest a key file carries for one key into this
 * browser's records, with a margin (another device may have signed after the file was
 * saved). Call it after the password decrypted the file and its key matched the chain,
 * with that key's id only, so records for unrelated keys never land here.
 */
export function applyKeyFileRecords(file: KeyFile, keyIdHex: string) {
  const id = keyIdHex.toLowerCase();
  const used = file.leaves?.[id];
  if (typeof used === "number" && Number.isInteger(used) && used >= 0 && used < KEY_LEAVES) {
    // The margin never reaches the last leaf: a record below 1023 must not make the key look exhausted.
    markLeafUsed(id, Math.max(used, Math.min(used + NEW_DEVICE_GAP, KEY_LEAVES - 2)));
  }
  const digest = file.pops?.[id];
  if (typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest) && localStorage.getItem(popSlot(id)) === null) {
    localStorage.setItem(popSlot(id), digest);
  }
}

/**
 * Downloads the key file with this browser's leaf records in it. A freshly generated key
 * (the treasury setup) passes `records: false`: the records of this browser's other keys
 * do not belong in its file; only the file's own records (its leaf-0 hand-off) are kept.
 */
export function downloadKeyFile(file: KeyFile, opts: { records?: boolean; name?: string } = {}) {
  const leaves: Record<string, number> = {};
  const pops: Record<string, string> = {};
  for (let i = 0; opts.records !== false && i < localStorage.length; i++) {
    const k = localStorage.key(i) ?? "";
    if (k.startsWith("qwaddle:leaf:")) leaves[k.slice(13)] = Number(localStorage.getItem(k));
    else if (k.startsWith("qwaddle:pop:")) pops[k.slice(12)] = localStorage.getItem(k) ?? "";
  }
  // records: false keeps only the records the file already carries (the treasury setup
  // puts its leaf-0 hand-off there).
  const out: KeyFile = opts.records === false ? { ...file, leaves: { ...file.leaves }, pops: { ...file.pops } } : { ...file, leaves, pops };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = opts.name ?? `qwaddle-key-${file.chainId}-${file.accountId ?? "new"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ leaf watermark
//
// A one-time leaf must never sign two different messages. Before any signature leaves
// the signer, the leaf is recorded here (claimLeaf), so a failed or dropped transaction
// burns its leaf instead of risking reuse. Records are keyed by the LMS identifier I.
//
// Within one browser, pick, record and sign run under a Web Lock per key (an in-page
// queue where Web Locks are missing), and every claim is announced on a BroadcastChannel so
// other tabs see it at once.
//
// Nothing coordinates two devices. Rules, with L = the last leaf this browser itself signed
// (claimed; it may or may not have landed) and C = the on-chain counter (nextLeaf):
//
// 1. In order: when C <= L + 1, this device's last claim either landed (C == L + 1) or did not
//    land and nobody signed past it (C <= L). The device signs L + 1. A claimed leaf is never
//    signed again by this browser, even when its transaction never landed, so each failure
//    costs exactly one leaf and the next attempt continues past it.
// 2. Draw: in every other case (C > L + 1: another device signed past us; no own record on
//    this browser: a new device or a recovery; or an imported key-file record above L) the
//    leaf is drawn with crypto randomness from
//      [floor + LEAF_GAP, floor + LEAF_GAP + LEAF_WINDOW - 1],  floor = max(C, record + 1),
//    i.e. 128 leaves starting 32 above the floor. A draw costs LEAF_GAP + LEAF_WINDOW / 2 = 96
//    leaves on average, and only when another device signed past us or on a new device; once
//    drawn, the device is in order again (rule 1).
//
// Why a cancelled claim is safe. A signature leaves this browser only inside the execute()
// transaction the user confirmed in the wallet: there is no gas estimate with the real
// signature (fixed limits, see opGas.ts) and no other request carries it. A claim the user
// cancels in the wallet, or that fails before the wallet sends it, was never published. If
// another device later signs that leaf (in order, or by a draw), the world sees one
// signature for it. So device B drawing X and cancelling, then device A reaching X in order,
// is fine. What must not happen is two signatures for one leaf that are both sent, and that
// needs two devices with a transaction in flight at the same moment, or a transaction that
// is mined but reverts before the vault spends its leaf (it publishes the signature). The app
// keeps the latter rare (every check that can fail runs without a signature first; contract
// recipients are refused) and, when it happens anyway, retires the leaf at once with a no-op
// signed at the next leaf (session.ts). The first case:
//
// Why the two do not meet. A device in order signs L + 1 with C <= L + 1, i.e. the counter
// itself, or the leaf after its own unlanded (unpublished) claims. A drawing device reading the
// same counter signs >= C + 32. They can meet only when the in-order device has 32 or more
// unlanded claims above the counter (or continues after its own unlanded draw) and both send
// at the same time. Two drawing devices at the same floor, both sending within the same few
// seconds, pick the same leaf with probability 1 / LEAF_WINDOW = 1/128 per such event; it
// needs two devices of one account sending at the same moment while neither was the last
// signer, and the 1/128 applies on top of that (the check script measures it).
//
// End of the tree: the top LEAF_RESERVE leaves (1008..1023) are kept for the key rotation,
// which retires the tree. Ordinary signatures never use them and never draw closer than
// LEAF_GAP to the floor: a device that must draw for an ordinary operation is refused once
// floor + LEAF_GAP passes 1007 and is asked to rotate. The rotation (and the recovery key,
// which has no rotation of its own) may use every leaf up to 1023: its gapped window is
// clipped at 1023, and when even that does not fit it draws from the leaves above both the
// floor and the counter that are also in the reserve (1008..1023, or (floor, 1023] once the
// floor is inside the reserve), so it stays possible as long as any leaf above the counter is
// left. Such a draw is never the counter, nor C + 1 or any leaf an ordinary op of the device
// in order can take while the counter is below the reserve: only a rotation that device makes
// at the same moment can meet it. Near the end the window is small, so two devices rotating at
// the same moment meet more often; the app has been suggesting a rotation since 900 used.

export const NEW_DEVICE_GAP = 16;
export const LEAF_GAP = 32;
export const LEAF_WINDOW = 128;
export const LEAF_RESERVE = 16;
/** Used signatures from which the app suggests rotating the key. */
export const LEAF_WARN_USED = 900;
const leafSlot = (keyIdHex: string) => `qwaddle:leaf:${keyIdHex.toLowerCase()}`;
/** Last leaf this browser itself signed (records imported from key files do not count). */
const ownSlot = (keyIdHex: string) => `qwaddle:leaf-own:${keyIdHex.toLowerCase()}`;
const popSlot = (keyIdHex: string) => `qwaddle:pop:${keyIdHex.toLowerCase()}`;

/** Uniform integer in [0, n) from crypto.getRandomValues (rejection sampling, no modulo bias). */
export function randomBelow(n: number): number {
  if (!(n >= 1)) return 0;
  const lim = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < lim) return buf[0] % n;
  }
}

/** Lowest leaf that is still unused as far as this browser knows. */
export function leafFloor(local: number | null, onchainNext: number): number {
  return Math.max(onchainNext, local === null ? 0 : local + 1);
}

export type LeafPickOpts = {
  /** The signature retires the tree (key rotation) or the key has no rotation (recovery key): the reserve may be used. */
  useReserve?: boolean;
  rand?: (n: number) => number;
};

/**
 * Leaf choice without storage. `local` is the highest leaf recorded as used here (any
 * source), `own` the last leaf this browser signed itself; null when none. Returns LEAVES
 * (1024) when no leaf is safe to use (see the rules above). `rand(n)` returns an integer in [0, n).
 */
export function pickLeaf(local: number | null, own: number | null, onchainNext: number, opts: LeafPickOpts = {}): number {
  const rand = opts.rand ?? randomBelow;
  const limit = KEY_LEAVES - 1 - (opts.useReserve ? 0 : LEAF_RESERVE);
  const floor = leafFloor(local, onchainNext);
  // In order: this browser signed last, or its own last claims did not land and nobody
  // signed past them. `floor === own + 1` excludes imported records above `own`.
  if (own !== null && onchainNext <= own + 1 && floor === own + 1) return floor <= limit ? floor : KEY_LEAVES;
  // A draw stays LEAF_GAP above the floor, so it is never the counter or a leaf the device in
  // order is about to take. The window is clipped at the limit.
  const lo = floor + LEAF_GAP;
  const hi = Math.min(lo + LEAF_WINDOW - 1, limit);
  if (lo <= hi) return lo + rand(hi - lo + 1);
  // Ordinary signatures: rotate instead. Rotation and recovery: a leaf above the floor (and
  // above the counter) up to the end, so the key can always be retired while leaves remain.
  // The draw stays in the reserve (1008..1023): the device in order signs C + 1 next, and
  // ordinary ops never go past 1007, so only a rotation that device makes at the same moment
  // could meet this draw.
  if (!opts.useReserve) return KEY_LEAVES;
  const lo2 = Math.max(floor, onchainNext + 1, KEY_LEAVES - LEAF_RESERVE);
  if (lo2 > limit) return KEY_LEAVES;
  return lo2 + rand(limit - lo2 + 1);
}

/** Leaves left as far as this browser knows (for meters; does not pick anything). */
export function leavesLeft(keyIdHex: string, onchainNext: number): number {
  return Math.max(0, KEY_LEAVES - leafFloor(readLeaf(leafSlot(keyIdHex)), onchainNext));
}

function readLeaf(k: string): number | null {
  const raw = localStorage.getItem(k);
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
}

/**
 * Picks the leaf for the next signature. Call it under withLeafLock, right before signing.
 * Returns LEAVES (1024) when no leaf is safe to use: for an ordinary signature that means
 * only the rotation reserve is left, and the key must be rotated.
 */
export function nextSafeLeaf(keyIdHex: string, onchainNext: number, opts: { useReserve?: boolean } = {}): number {
  const id = keyIdHex.toLowerCase();
  const local = maxOf(readLeaf(leafSlot(id)), heard.get(id) ?? null);
  return pickLeaf(local, readLeaf(ownSlot(id)), onchainNext, opts);
}

const maxOf = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

export function markLeafUsed(keyIdHex: string, leaf: number) {
  const used = readLeaf(leafSlot(keyIdHex)) ?? -1;
  if (leaf > used) localStorage.setItem(leafSlot(keyIdHex), String(leaf));
}

/** Records `leaf` (> 0) as used by this browser; throws if it or a later leaf was already recorded. */
export function claimLeaf(keyIdHex: string, leaf: number) {
  const id = keyIdHex.toLowerCase();
  const used = maxOf(readLeaf(leafSlot(id)), heard.get(id) ?? null);
  if (used !== null && leaf <= used) throw new Error(`one-time key #${leaf} was already used`);
  localStorage.setItem(leafSlot(id), String(leaf));
  localStorage.setItem(ownSlot(id), String(leaf));
  announce(id, leaf);
}

/** Leaf 0 signs one proof only. Throws if it already signed a different digest. */
export function checkPopDigest(keyIdHex: string, digestHex: string) {
  const prev = localStorage.getItem(popSlot(keyIdHex));
  if (prev !== null && prev !== digestHex.toLowerCase()) {
    throw new Error("This key already signed a different proof (another wallet or recovery key). Use a new key.");
  }
  localStorage.setItem(popSlot(keyIdHex), digestHex.toLowerCase());
  markLeafUsed(keyIdHex, 0);
  if (readLeaf(ownSlot(keyIdHex)) === null) localStorage.setItem(ownSlot(keyIdHex), "0");
  announce(keyIdHex.toLowerCase(), 0);
}

// Claims announced by other tabs of this browser (also written to localStorage, which they share).
const heard = new Map<string, number>();
let channel: BroadcastChannel | null | undefined;
function leafChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("qwaddle-leaf") : null;
  channel?.addEventListener("message", (ev: MessageEvent) => {
    const m = ev.data as { id?: unknown; leaf?: unknown };
    if (typeof m?.id === "string" && typeof m.leaf === "number" && Number.isInteger(m.leaf)) {
      heard.set(m.id, Math.max(heard.get(m.id) ?? -1, m.leaf));
    }
  });
  return channel;
}
function announce(id: string, leaf: number) {
  try {
    leafChannel()?.postMessage({ id, leaf });
  } catch {
    /* no channel: localStorage alone carries the record */
  }
}

const pageQueue = new Map<string, Promise<unknown>>();

/** Runs `fn` while holding a lock on the key's leaf record: a Web Lock across tabs, else an in-page queue. */
export async function withLeafLock<T>(keyIdHex: string, fn: () => Promise<T>): Promise<T> {
  leafChannel(); // start listening before the first pick
  const name = `qwaddle-leaf-${keyIdHex.toLowerCase()}`;
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (locks) return locks.request(name, fn) as Promise<T>;
  const prev = pageQueue.get(name) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  pageQueue.set(name, run);
  return run;
}

/** Recovery secret shown to the user: 64 hex chars in groups of 4. */
export function formatRecoveryCode(secret: Uint8Array): string {
  return (toHex(secret).match(/.{4}/g) ?? []).join("-");
}
