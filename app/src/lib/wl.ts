/**
 * Genesis WL (whitelist) campaign: the browser side of the gateway's /pebbles/wl/* API.
 *
 * Applicants type the wallet they will mint with (no wallet connection, no signature), do the X
 * tasks (follow the Qwaddle account, like and reply to the Genesis WL post, quote it with their
 * personal WL card from lib/wlcard.ts), then send the wallet, X handle and two post links. The team reviews
 * every application in the admin panel (Pebbles admin, "WL applications"). Approved wallets go into
 * the Genesis guaranteed (GTD) mint list (claims list label "wl") and may mint up to 2 Genesis in the
 * GTD window on mainnet (free mint with a 0.00048 ETH platform fee per NFT), with the same wallet.
 *
 * Without a signature, the gateway lets a pending application be re-sent only with the X handle it
 * already has (so nobody can take over another wallet's application). The gateway still accepts the
 * older signed body ({message, signature, ...}) from cached clients.
 */
import { isAddress, zeroAddress } from "viem";
import { request, qs, PEBBLES_API } from "./pebbles";

export { PEBBLES_API };

/** X account to follow and the Genesis WL post to like, reply to and quote (overridable by /pebbles/wl/config). */
export const WL_X_ACCOUNT = "QwaddlePad";
export const WL_TWEET_ID = "2131776913291063634";
/** Applications close (unix seconds): Thu Dec 17 2026, 20:00 UTC, with the testnet season. */
export const WL_CLOSE_FALLBACK = 1797537600;

/** X handle without "@": 1 to 15 of A-Z a-z 0-9 _. */
export const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
/** A post URL on x.com / twitter.com: https://x.com/<handle>/status/<id>[?…]. */
export const POST_URL_RE = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})(?:[/?#].*)?$/;

export type WlStatus = "pending" | "approved" | "rejected";

export interface WlConfig {
  open: boolean;
  opensAt: number | null;
  closesAt: number;
  account: string;
  tweetId: string;
  message: string;
}

export interface WlApplication {
  wallet: string;
  xHandle: string;
  status: WlStatus;
  createdAt: number;
  updatedAt: number;
}

export interface WlAdminRow extends WlApplication {
  shareUrl: string;
  replyUrl: string;
  note: string | null;
  reviewedBy: string | null;
  reviewedAt: number | null;
  /** First 12 hex chars of a salted hash of the applicant's IP (sybil review), or null. */
  ipHash: string | null;
  /** How many applications share this ipHash (1 = only this one). */
  sameIp: number;
  /** The wallet's testnet season Pebbles (context for review), or null when unknown. */
  pebbles: number | null;
  /** Whether the wallet is banned from Pebbles. */
  banned: boolean;
}

export interface WlAdminPage {
  total: number;
  counts: Record<WlStatus, number>;
  rows: WlAdminRow[];
}

/** Strips a leading "@" and spaces; returns null when it is not a valid handle. */
export function cleanHandle(v: string): string | null {
  const h = v.trim().replace(/^@/, "");
  return HANDLE_RE.test(h) ? h : null;
}

/** The handle and post id of an X post URL, or null. */
export function parsePostUrl(v: string): { handle: string; id: string } | null {
  const m = POST_URL_RE.exec(v.trim());
  return m ? { handle: m[1], id: m[2] } : null;
}

/** The typed wallet, lowercased, when it is a valid non-zero address (checksum checked when mixed case); else null. */
export function cleanWallet(v: string): `0x${string}` | null {
  const w = v.trim();
  return isAddress(w) && w.toLowerCase() !== zeroAddress ? (w.toLowerCase() as `0x${string}`) : null;
}

// ------------------------------------------------------------------ X intents (open in a new tab)

export const followUrl = (account = WL_X_ACCOUNT) => `https://x.com/intent/follow?screen_name=${encodeURIComponent(account)}`;
export const likeUrl = (tweetId = WL_TWEET_ID) => `https://x.com/intent/like?tweet_id=${encodeURIComponent(tweetId)}`;
export const repostUrl = (tweetId = WL_TWEET_ID) => `https://x.com/intent/retweet?tweet_id=${encodeURIComponent(tweetId)}`;
export const replyUrl = (tweetId = WL_TWEET_ID) => `https://x.com/intent/tweet?in_reply_to=${encodeURIComponent(tweetId)}`;
export const postUrl = (account = WL_X_ACCOUNT, tweetId = WL_TWEET_ID) => `https://x.com/${account}/status/${tweetId}`;
export const shareIntent = (text: string, url: string) => `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

// ------------------------------------------------------------------ public API

let configCache: Promise<WlConfig> | null = null;
/** GET /pebbles/wl/config (cached for the page's life; a failure is not cached). */
export function getWlConfig(): Promise<WlConfig> {
  if (!configCache) {
    configCache = request<WlConfig>("/pebbles/wl/config").then((r) => r.body);
    configCache.catch(() => (configCache = null));
  }
  return configCache;
}

/** GET /pebbles/wl/application/:wallet; null when the wallet has not applied. */
export async function getWlApplication(wallet: string): Promise<WlApplication | null> {
  try {
    return (await request<WlApplication>(`/pebbles/wl/application/${wallet.toLowerCase()}`)).body;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** POST /pebbles/wl/apply. Re-applying while pending (same X handle) updates the links. */
export async function applyWl(body: { wallet: string; xHandle: string; shareUrl: string; replyUrl: string }): Promise<{ ok: true; application: WlApplication }> {
  return (await request<{ ok: true; application: WlApplication }>("/pebbles/wl/apply", { method: "POST", body: JSON.stringify(body) })).body;
}

// ------------------------------------------------------------------ admin API (token from the Pebbles admin login)

export function wlAdminApi(token: string) {
  const get = <T>(path: string) => request<T>(`/pebbles/admin/${path}`, { token }).then((r) => r.body);
  const post = <T>(path: string, body: unknown) => request<T>(`/pebbles/admin/${path}`, { method: "POST", body: JSON.stringify(body), token }).then((r) => r.body);
  return {
    list: (o: { status?: WlStatus | "all"; q?: string; limit?: number; offset?: number }) =>
      get<WlAdminPage>(`wl${qs({ status: o.status && o.status !== "all" ? o.status : undefined, q: o.q, limit: o.limit ?? 100, offset: o.offset ?? 0 })}`),
    review: (wallets: string[], status: WlStatus, note?: string) => post<{ ok: true; updated: number }>("wl/review", { wallets, status, ...(note ? { note } : {}) }),
    /** Writes every approved wallet to the claims list "wl" (testnet season chain), replacing it. */
    syncList: () => post<{ ok: true; label: "wl"; chainId: number; count: number }>("wl/sync-list", {}),
    exportCsv: async () => (await request<string>("/pebbles/admin/wl/export.csv", { token })).body,
  };
}
