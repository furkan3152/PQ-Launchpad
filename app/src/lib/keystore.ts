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

export function saveKeyFile(file: KeyFile) {
  localStorage.setItem(slot(file.chainId, file.vault), JSON.stringify(file));
}

export function parseKeyFile(text: string): KeyFile {
  const f = JSON.parse(text) as KeyFile;
  if (f.v !== 1 || f.kdf !== "PBKDF2-SHA256" || !f.ct || !f.salt || !f.iv) throw new Error("Not a Qwaddle key file");
  return f;
}

export function downloadKeyFile(file: KeyFile) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `qwaddle-key-${file.chainId}-${file.accountId ?? "new"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ leaf watermark
//
// A one-time leaf must never sign two different messages. Before any signature leaves
// the signer, the leaf is recorded here; the next signature uses
// max(on-chain nextLeaf, highest recorded + 1). A failed or dropped transaction therefore
// burns its leaf instead of risking reuse. The watermark is keyed by the LMS identifier
// I, which is unique per key.

const leafSlot = (keyIdHex: string) => `qwaddle:leaf:${keyIdHex.toLowerCase()}`;

export function nextSafeLeaf(keyIdHex: string, onchainNext: number): number {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  const used = raw === null ? -1 : Number(raw);
  return Math.max(onchainNext, used + 1);
}

export function markLeafUsed(keyIdHex: string, leaf: number) {
  const raw = localStorage.getItem(leafSlot(keyIdHex));
  const used = raw === null ? -1 : Number(raw);
  if (leaf > used) localStorage.setItem(leafSlot(keyIdHex), String(leaf));
}

/** Recovery secret shown to the user: 64 hex chars in groups of 4. */
export function formatRecoveryCode(secret: Uint8Array): string {
  return (toHex(secret).match(/.{4}/g) ?? []).join("-");
}
