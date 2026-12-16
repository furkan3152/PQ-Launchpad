/**
 * Signed messages (EIP-191 personal_sign), checked with viem. Only EOA signatures are
 * accepted (a PQ account's cosigner is an ordinary wallet).
 *
 * Referral bind, signed by the wallet that is being referred:
 *   Qwaddle referral\nChain: <chainId>\nWallet: <0x address>\nReferrer: <8-char code>\nIssued: <ISO 8601 UTC>
 * Admin login, signed by a wallet in ADMIN_WALLETS:
 *   Qwaddle admin\nIssued: <ISO 8601 UTC>\nNonce: <16-128 chars of [A-Za-z0-9_-]>
 * Genesis WL application, legacy signed body (the app now sends the typed wallet unsigned):
 *   Qwaddle Genesis WL\nWallet: <0x address, lowercase>\nX: @<handle>\nIssued: <ISO 8601 UTC>
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { recoverMessageAddress } from "viem";
import { RULES } from "./rules.js";

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const SIG_RE = /^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/;
const REFERRAL_RE = /^Qwaddle referral\nChain: ([1-9]\d{0,11})\nWallet: (0x[0-9a-fA-F]{40})\nReferrer: ([0-9A-HJKMNP-TV-Z]{8})\nIssued: ([^\n]+)$/;
const ADMIN_RE = /^Qwaddle admin\nIssued: ([^\n]+)\nNonce: ([A-Za-z0-9_-]{16,128})$/;
const WL_RE = /^Qwaddle Genesis WL\nWallet: (0x[0-9a-f]{40})\nX: @([A-Za-z0-9_]{1,15})\nIssued: ([^\n]+)$/;

export function referralMessage({ chainId, wallet, code, issued }) {
  return `Qwaddle referral\nChain: ${chainId}\nWallet: ${wallet}\nReferrer: ${code}\nIssued: ${issued}`;
}

export function adminMessage({ issued, nonce }) {
  return `Qwaddle admin\nIssued: ${issued}\nNonce: ${nonce}`;
}

export function wlMessage({ wallet, handle, issued }) {
  return `Qwaddle Genesis WL\nWallet: ${wallet}\nX: @${handle}\nIssued: ${issued}`;
}

/** Seconds since epoch of an ISO time, or null if it is not exactly the accepted format. */
function isoSeconds(iso) {
  if (!ISO_RE.test(iso)) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** "fresh" | "stale" | "future" | "bad" */
export function freshness(iso, nowSec, rules = RULES) {
  const t = isoSeconds(iso);
  if (t === null) return "bad";
  if (t > nowSec + rules.signatureMaxSkewSec) return "future";
  if (nowSec - t > rules.signatureMaxAgeSec) return "stale";
  return "fresh";
}

/** Lowercased signer address, or null for a malformed signature. */
export async function signerOf(message, signature) {
  if (typeof signature !== "string" || !SIG_RE.test(signature)) return null;
  try {
    return (await recoverMessageAddress({ message, signature })).toLowerCase();
  } catch {
    return null;
  }
}

export function parseReferral(message) {
  const m = typeof message === "string" ? REFERRAL_RE.exec(message) : null;
  return m ? { chainId: Number(m[1]), wallet: m[2].toLowerCase(), code: m[3], issued: m[4] } : null;
}

export function parseAdmin(message) {
  const m = typeof message === "string" ? ADMIN_RE.exec(message) : null;
  return m ? { issued: m[1], nonce: m[2] } : null;
}

/** { wallet, handle, issued } of an exact WL message (wallet must be lowercase), else null. */
export function parseWl(message) {
  const m = typeof message === "string" && message.length <= 512 ? WL_RE.exec(message) : null;
  return m ? { wallet: m[1], handle: m[2], issued: m[3] } : null;
}

// ---- admin tokens: base64url(JSON {a, e}) "." base64url(HMAC-SHA256(secret, payload))

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const mac = (secret, payload) => createHmac("sha256", secret).update(payload).digest();

export function issueToken(secret, admin, nowSec, ttlSec) {
  const payload = b64(JSON.stringify({ a: admin, e: nowSec + ttlSec }));
  return { token: `${payload}.${b64(mac(secret, payload))}`, expiresAt: nowSec + ttlSec };
}

/** The admin address of a valid, unexpired token whose admin is still listed; else null. */
export function verifyToken(secret, token, nowSec, admins) {
  if (typeof token !== "string" || token.length > 512) return null;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const want = mac(secret, payload);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let body;
  try {
    body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!body || typeof body.a !== "string" || !Number.isFinite(body.e) || body.e <= nowSec) return null;
  return admins.has(body.a) ? body.a : null;
}
