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

/** The current key file for this chain and vault. A damaged or invalid stored file counts as none. */
export function loadKeyFile(chainId: number, vault: string): KeyFile | null {
  return parseStored(localStorage.getItem(slot(chainId, vault)));
}

/** Whether this browser holds a key file with an opened account for this chain and vault. */
export function hasKeyFile(chainId: number, vault: string): boolean {
  return !!loadKeyFile(chainId, vault)?.accountId;
}

const historySlot = (chainId: number, vault: string) => `qwaddle:key-history:${chainId}:${vault.toLowerCase()}`;
const HISTORY_MAX = 20;

/**
 * Saves the key file for its chain and vault. A different file already in that slot is
 * kept in a history list first, so a later save (a new account, a recovery) never
 * destroys the only copy of an older secret.
 */
export function saveKeyFile(file: KeyFile) {
  const key = slot(file.chainId, file.vault);
  const prev = parseStored(localStorage.getItem(key));
  if (prev && prev.ct !== file.ct) {
    const hist = keyFileHistory(file.chainId, file.vault).filter((f) => f.ct !== prev.ct);
    hist.unshift(prev);
    localStorage.setItem(historySlot(file.chainId, file.vault), JSON.stringify(hist.slice(0, HISTORY_MAX)));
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
  const hist = keyFileHistory(file.chainId, file.vault).filter((f) => f.ct !== file.ct);
  localStorage.setItem(historySlot(file.chainId, file.vault), JSON.stringify(hist));
}

/** Key files replaced in this browser, newest first. Invalid entries are skipped. */
export function keyFileHistory(chainId: number, vault: string): KeyFile[] {
  const raw = localStorage.getItem(historySlot(chainId, vault));
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? (list.filter((f) => keyFileProblem(f) === null) as KeyFile[]) : [];
  } catch {
    return [];
  }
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
    markLeafUsed(id, Math.min(used + NEW_DEVICE_GAP, KEY_LEAVES - 1));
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
// the signer, the leaf is recorded here; the next signature uses
// max(on-chain nextLeaf, highest recorded + 1). A failed or dropped transaction therefore
// burns its leaf instead of risking reuse. The record is keyed by the LMS identifier I.
//
// The record lives in this browser and in downloaded key files. A key this browser has
// no record for was used elsewhere (another device, cleared storage), where signatures
// may exist that have not reached the chain yet, so the first leaf used here skips
// NEW_DEVICE_GAP leaves past the on-chain counter. Pick, record and sign run under a
// Web Lock per key so two tabs cannot pick the same leaf.
//
// Web Locks do not reach other devices. When the on-chain counter shows that someone else
// signed since this browser last did (or this browser never signed), another device may
// be signing at the same moment and would pick the same on-chain counter. In that case the
// leaf comes from this browser's stripe: leaves L with L % LEAF_STRIDE equal to a number
// picked at random once per browser. Two devices then pick different leaves unless their
// stripes happen to match (1 in LEAF_STRIDE). While one device signs alone, the counter is
// its record + 1 and no leaf is skipped.

export const NEW_DEVICE_GAP = 16;
export const LEAF_STRIDE = 8;
const leafSlot = (keyIdHex: string) => `qwaddle:leaf:${keyIdHex.toLowerCase()}`;
const popSlot = (keyIdHex: string) => `qwaddle:pop:${keyIdHex.toLowerCase()}`;
const STRIPE_SLOT = "qwaddle:leaf-stripe";

/** This browser's leaf stripe, 0 .. LEAF_STRIDE - 1, picked at random once. */
export function leafStripe(): number {
  const raw = localStorage.getItem(STRIPE_SLOT);
  if (raw !== null && /^\d+$/.test(raw) && Number(raw) < LEAF_STRIDE) return Number(raw);
  const d = crypto.getRandomValues(new Uint8Array(1))[0] % LEAF_STRIDE;
  localStorage.setItem(STRIPE_SLOT, String(d));
  return d;
}

/** Smallest leaf >= `from` that is in `stripe`. */
export function leafInStripe(from: number, stripe: number, stride = LEAF_STRIDE): number {
  return from + ((((stripe - from) % stride) + stride) % stride);
}

/** Leaf choice without storage: `local` is this browser's highest used leaf, null when none. */
export function pickLeaf(local: number | null, onchainNext: number, stripe: number): number {
  if (local === null) return leafInStripe(onchainNext + NEW_DEVICE_GAP, stripe);
  // This browser signed last (or its latest signature has not landed): nobody else is active.
  if (onchainNext <= local + 1) return local + 1;
  // Someone else signed since: stay in this browser's stripe.
  return leafInStripe(onchainNext, stripe);
}

export function nextSafeLeaf(keyIdHex: string, onchainNext: number): number {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  return pickLeaf(raw === null ? null : Number(raw), onchainNext, leafStripe());
}

export function markLeafUsed(keyIdHex: string, leaf: number) {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  const used = raw === null ? -1 : Number(raw);
  if (leaf > used) localStorage.setItem(leafSlot(keyIdHex), String(leaf));
}

/** Records `leaf` (> 0) as used; throws if it or a later leaf was already recorded. */
export function claimLeaf(keyIdHex: string, leaf: number) {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  if (raw !== null && leaf <= Number(raw)) throw new Error(`one-time key #${leaf} was already used`);
  localStorage.setItem(leafSlot(keyIdHex), String(leaf));
}

/** Leaf 0 signs one proof only. Throws if it already signed a different digest. */
export function checkPopDigest(keyIdHex: string, digestHex: string) {
  const prev = localStorage.getItem(popSlot(keyIdHex));
  if (prev !== null && prev !== digestHex.toLowerCase()) {
    throw new Error("This key already signed a different proof (another wallet or recovery key). Use a new key.");
  }
  localStorage.setItem(popSlot(keyIdHex), digestHex.toLowerCase());
  markLeafUsed(keyIdHex, 0);
}

/** Runs `fn` while holding a lock on the key's leaf record, across tabs when the browser supports it. */
export async function withLeafLock<T>(keyIdHex: string, fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return fn();
  return locks.request(`qwaddle-leaf-${keyIdHex.toLowerCase()}`, fn) as Promise<T>;
}

/** Recovery secret shown to the user: 64 hex chars in groups of 4. */
export function formatRecoveryCode(secret: Uint8Array): string {
  return (toHex(secret).match(/.{4}/g) ?? []).join("-");
}
