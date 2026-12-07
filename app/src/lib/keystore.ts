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

export function loadKeyFile(chainId: number, vault: string): KeyFile | null {
  const raw = localStorage.getItem(slot(chainId, vault));
  return raw ? (JSON.parse(raw) as KeyFile) : null;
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
  const old = localStorage.getItem(key);
  if (old) {
    const prev = JSON.parse(old) as KeyFile;
    if (prev.ct !== file.ct) {
      const hist = keyFileHistory(file.chainId, file.vault).filter((f) => f.ct !== prev.ct);
      hist.unshift(prev);
      localStorage.setItem(historySlot(file.chainId, file.vault), JSON.stringify(hist.slice(0, HISTORY_MAX)));
    }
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

/** Key files replaced in this browser, newest first. */
export function keyFileHistory(chainId: number, vault: string): KeyFile[] {
  const raw = localStorage.getItem(historySlot(chainId, vault));
  return raw ? (JSON.parse(raw) as KeyFile[]) : [];
}

/**
 * Parses an imported key file. Its leaf records are merged into this browser's records
 * with a margin (another device may have signed after the file was saved).
 */
export function parseKeyFile(text: string): KeyFile {
  const f = JSON.parse(text) as KeyFile;
  if (f.v !== 1 || f.kdf !== "PBKDF2-SHA256" || !f.ct || !f.salt || !f.iv) throw new Error("Not a Qwaddle key file");
  for (const [id, used] of Object.entries(f.leaves ?? {})) {
    if (/^[0-9a-f]{32}$/.test(id) && Number.isInteger(used)) markLeafUsed(id, used + NEW_DEVICE_GAP);
  }
  for (const [id, digest] of Object.entries(f.pops ?? {})) {
    if (/^[0-9a-f]{32}$/.test(id) && /^[0-9a-f]{64}$/.test(digest) && localStorage.getItem(popSlot(id)) === null) {
      localStorage.setItem(popSlot(id), digest);
    }
  }
  return f;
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

export const NEW_DEVICE_GAP = 16;
const leafSlot = (keyIdHex: string) => `qwaddle:leaf:${keyIdHex.toLowerCase()}`;
const popSlot = (keyIdHex: string) => `qwaddle:pop:${keyIdHex.toLowerCase()}`;

export function nextSafeLeaf(keyIdHex: string, onchainNext: number): number {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  if (raw === null) return onchainNext + NEW_DEVICE_GAP;
  return Math.max(onchainNext, Number(raw) + 1);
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
