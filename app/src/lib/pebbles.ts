/**
 * Pebbles: Qwaddle's points (penguins gift pebbles to each other). The gateway indexes vault
 * and factory events and awards Pebbles per wallet (the ECDSA cosigner of a PQ account); this
 * module is the browser side of its public API (GET/POST <VITE_PEBBLES_API>/pebbles/*).
 *
 * Everything here is optional to the app: the API can be down, and every caller shows a
 * skeleton / retry instead of failing. Nothing here is loaded before the Home hero paints
 * (the Pebbles UI is a lazy chunk, see components/PebblesLayer.tsx).
 */
import { useSyncExternalStore } from "react";

/** Base URL of the gateway that serves /pebbles/* (default: the production RPC gateway). */
export const PEBBLES_API = String(import.meta.env.VITE_PEBBLES_API || "https://rpc.qwaddle.app").replace(/\/+$/, "");

/** The chain the app runs on (the Pebbles `chain` parameter). */
export const APP_CHAIN = Number(import.meta.env.VITE_CHAIN_ID ?? 31337);
export const TESTNET_CHAIN = 46630;
export const IS_TESTNET = APP_CHAIN === TESTNET_CHAIN;
export const IS_MAINNET = APP_CHAIN === 4663;

/** Testnet season. The gateway's /pebbles/config is the source of truth; this is the fallback. */
export const SEASON = "testnet1";
export const SEASON_END_FALLBACK = 1797537600; // 2026-12-17 20:00 UTC
/** Wallets ranked 1..CLAIM_TOP at the testnet cutoff get a guaranteed (GTD) mint of 2 Genesis on mainnet. */
export const CLAIM_TOP = 111;

/** Season parameter for the leaderboard / wallet reads: the testnet season on testnet, all time elsewhere. */
export const seasonParam = IS_TESTNET ? SEASON : "";

// ------------------------------------------------------------------ types (gateway README "Public API")

export type PebbleKind = "account" | "mint" | "list" | "buy" | "sell" | "launch" | "creator_mint" | "burn" | "referral" | "referred" | "admin";

export interface PebblesRules {
  accountOpen: number;
  mintPerItem: number;
  mintItemsPerDay: number;
  listPerListing: number;
  listingsPerDay: number;
  buy: number;
  sell: number;
  /** Wei, as a decimal string. */
  tradeMinPriceWei: string;
  tradesPerPairPerDay: number;
  tradePebblesPerDay: number;
  launch: number;
  launchesCounted: number;
  creatorMintPerItem: number;
  creatorMintMaxPerCollection: number;
  burnForCredit: number;
  referrer: number;
  referralsPaidPerReferrer: number;
  referred: number;
  referralBindWindowSec: number;
  signatureMaxAgeSec: number;
  signatureMaxSkewSec: number;
}

export interface PebblesConfig {
  name: string;
  rules: PebblesRules;
  kinds: PebbleKind[];
  chains: { chainId: number; name: string }[];
  seasons: Record<string, { chainId: number; endTs: number; endIso: string }>;
  referralMessage: string;
  adminMessage: string;
}

export interface LeaderRow {
  rank: number;
  wallet: string;
  pebbles: number;
}

export interface Award {
  kind: PebbleKind;
  points: number;
  ref: string;
  ts: number;
  block?: number | null;
  note?: string | null;
}

export interface WalletPebbles {
  chainId: number;
  wallet: string;
  season: string;
  pebbles: number;
  rank: number | null;
  ranked: number;
  banned: boolean;
  breakdown: Partial<Record<PebbleKind, number>>;
  referralCode: string;
  referredBy: string | null;
  referralPaid: boolean;
  openedAt: number | null;
  canBindReferral: boolean;
  bindDeadline: number | null;
  recent: Award[];
}

/** Rules used when /pebbles/config cannot be read (same numbers as gateway/src/pebbles/rules.js). */
export const FALLBACK_RULES: PebblesRules = {
  accountOpen: 50,
  mintPerItem: 10,
  mintItemsPerDay: 30,
  listPerListing: 2,
  listingsPerDay: 10,
  buy: 15,
  sell: 15,
  tradeMinPriceWei: "100000000000000",
  tradesPerPairPerDay: 3,
  tradePebblesPerDay: 300,
  launch: 200,
  launchesCounted: 3,
  creatorMintPerItem: 2,
  creatorMintMaxPerCollection: 500,
  burnForCredit: 20,
  referrer: 100,
  referralsPaidPerReferrer: 25,
  referred: 25,
  referralBindWindowSec: 86400,
  signatureMaxAgeSec: 600,
  signatureMaxSkewSec: 120,
};

/** Friendly names for ledger kinds. */
export const KIND_LABEL: Record<PebbleKind, string> = {
  account: "Vault opened",
  mint: "Mints",
  list: "Listings",
  buy: "Buys",
  sell: "Sales",
  launch: "Collections launched",
  creator_mint: "Your collection minted",
  burn: "Burns for launch credit",
  referral: "Friends you brought",
  referred: "Joined with a friend",
  admin: "Team adjustments",
};

/** One award, for the "recent" list. */
export const AWARD_LABEL: Record<PebbleKind, string> = {
  account: "Vault opened",
  mint: "Mint",
  list: "Listing",
  buy: "Buy",
  sell: "Sale",
  launch: "Collection launched",
  creator_mint: "Your collection was minted",
  burn: "Burn for a launch credit",
  referral: "A friend you brought qualified",
  referred: "Joined with a friend",
  admin: "Team adjustment",
};

// ------------------------------------------------------------------ http

/** An answer from the Pebbles API that is not 2xx: `status` and the gateway's `error` text. */
export class PebblesError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 12_000;

export async function request<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<{ body: T; res: Response }> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = {};
  if (init.body) headers["content-type"] = "application/json";
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  let res: Response;
  try {
    res = await fetch(`${PEBBLES_API}${path}`, { ...init, headers, signal: ctl.signal, credentials: "omit", cache: "no-store" });
  } catch {
    throw new PebblesError(0, "Pebbles are taking a nap: the points service cannot be reached right now.");
  } finally {
    window.clearTimeout(timer);
  }
  const ctype = res.headers.get("content-type") ?? "";
  const body = ctype.includes("application/json") ? await res.json().catch(() => null) : await res.text().catch(() => "");
  if (!res.ok) {
    const msg = (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" && (body as { error: string }).error) || `HTTP ${res.status}`;
    if (res.status === 503) throw new PebblesError(503, "Pebbles are taking a nap: the points service is starting or paused. Try again in a minute.");
    if (res.status === 429) throw new PebblesError(429, "Too many requests. Wait a few seconds and try again.");
    throw new PebblesError(res.status, msg);
  }
  return { body: body as T, res };
}

export const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

let configCache: Promise<PebblesConfig> | null = null;
/** GET /pebbles/config (cached for the page's life; a failure is not cached). */
export function getConfig(): Promise<PebblesConfig> {
  if (!configCache) {
    configCache = request<PebblesConfig>("/pebbles/config").then((r) => r.body);
    configCache.catch(() => (configCache = null));
  }
  return configCache;
}

export async function getLeaderboard(offset = 0, limit = 100, season = seasonParam): Promise<{ rows: LeaderRow[]; total: number }> {
  const { body, res } = await request<LeaderRow[]>(`/pebbles/leaderboard${qs({ chain: APP_CHAIN, season, limit, offset })}`);
  const total = Number(res.headers.get("x-total-count"));
  return { rows: Array.isArray(body) ? body : [], total: Number.isFinite(total) ? total : (Array.isArray(body) ? body.length : 0) };
}

const walletReads = new Map<string, { at: number; p: Promise<WalletPebbles> }>();
/** GET /pebbles/wallet/:address. Reads of the same wallet within 5 s share one request. */
export function getWallet(address: string, season = seasonParam): Promise<WalletPebbles> {
  const path = `/pebbles/wallet/${address.toLowerCase()}${qs({ chain: APP_CHAIN, season })}`;
  const hit = walletReads.get(path);
  if (hit && Date.now() - hit.at < 5000) return hit.p;
  const p = request<WalletPebbles>(path).then((r) => r.body);
  walletReads.set(path, { at: Date.now(), p });
  p.catch(() => walletReads.delete(path));
  return p;
}

// ------------------------------------------------------------------ referral

export const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const REF_KEY = "qwaddle:pebbles:ref";
const REF_TTL_MS = 7 * 24 * 3600 * 1000;
const REF_DISMISS_KEY = "qwaddle:pebbles:ref-dismissed";

/** A referral code from the address bar (?ref=CODE before or after the #), or null. */
export function refFromLocation(loc: Pick<Location, "search" | "hash"> = location): string | null {
  const fromSearch = new URLSearchParams(loc.search).get("ref");
  const q = loc.hash.indexOf("?");
  const fromHash = q >= 0 ? new URLSearchParams(loc.hash.slice(q + 1)).get("ref") : null;
  const raw = (fromHash ?? fromSearch ?? "").trim().toUpperCase();
  return CODE_RE.test(raw) ? raw : null;
}

/** Remembers a referral code for 7 days. */
export function storeRef(code: string, now = Date.now()) {
  try {
    localStorage.setItem(REF_KEY, JSON.stringify({ code, at: now }));
    localStorage.removeItem(REF_DISMISS_KEY);
  } catch {
    /* storage off: the prompt just does not show later */
  }
}

/** The remembered referral code, if it is less than 7 days old. */
export function storedRef(now = Date.now()): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(REF_KEY) ?? "null") as { code?: unknown; at?: unknown } | null;
    if (!v || typeof v.code !== "string" || typeof v.at !== "number" || !CODE_RE.test(v.code)) return null;
    if (now - v.at > REF_TTL_MS) {
      localStorage.removeItem(REF_KEY);
      return null;
    }
    return v.code;
  } catch {
    return null;
  }
}

export function clearRef() {
  try {
    localStorage.removeItem(REF_KEY);
  } catch {
    /* ignore */
  }
}

/** The referral prompt was dismissed for this code (per wallet). */
export function refDismissed(wallet: string, code: string): boolean {
  try {
    return localStorage.getItem(REF_DISMISS_KEY) === `${wallet.toLowerCase()}:${code}`;
  } catch {
    return false;
  }
}
export function dismissRef(wallet: string, code: string) {
  try {
    localStorage.setItem(REF_DISMISS_KEY, `${wallet.toLowerCase()}:${code}`);
  } catch {
    /* ignore */
  }
}

/**
 * Takes ?ref=CODE from the address bar into storage and removes it from the URL, so the
 * code is not shared on when the visitor copies the link. Call once at startup.
 */
export function captureRef() {
  const code = refFromLocation();
  if (!code) return;
  storeRef(code);
  try {
    const url = new URL(location.href);
    url.searchParams.delete("ref");
    const q = url.hash.indexOf("?");
    if (q >= 0) {
      const params = new URLSearchParams(url.hash.slice(q + 1));
      params.delete("ref");
      const rest = params.toString();
      url.hash = url.hash.slice(0, q) + (rest ? `?${rest}` : "");
    }
    history.replaceState(history.state, "", url.toString());
  } catch {
    /* keep the URL as it is */
  }
}

/**
 * The exact text the gateway accepts for a referral bind (gateway/src/pebbles/sig.js):
 * "Qwaddle referral\nChain: <id>\nWallet: <0x>\nReferrer: <code>\nIssued: <ISO 8601 UTC>".
 */
export function referralMessage(chainId: number, wallet: string, code: string, issued = new Date().toISOString()): string {
  return `Qwaddle referral\nChain: ${chainId}\nWallet: ${wallet}\nReferrer: ${code}\nIssued: ${issued}`;
}

export async function bindReferral(message: string, signature: string): Promise<{ ok: true; referredBy: string; paid: boolean }> {
  return (await request<{ ok: true; referredBy: string; paid: boolean }>("/pebbles/referral", { method: "POST", body: JSON.stringify({ message, signature }) })).body;
}

/** Friendly text for a failed referral bind. */
export function referralErrorText(e: unknown): string {
  if (!(e instanceof PebblesError)) return e instanceof Error ? e.message : String(e);
  const m = e.message.toLowerCase();
  if (e.status === 0 || e.status === 503 || e.status === 429) return e.message;
  if (m.includes("already set")) return "Your wallet is already linked to a referrer. Only one link is possible.";
  if (m.includes("window")) return "The 24 hour window after opening your vault has passed, so a referrer can no longer be linked.";
  if (m.includes("itself")) return "That is your own referral code. Share it with friends instead.";
  if (m.includes("cycle")) return "That wallet was referred by you, so it cannot be your referrer.";
  if (m.includes("unknown referral code")) return "That referral code was not found. Ask your friend for their link again.";
  if (m.includes("no pq account")) return "Your friend has not opened a vault on this network yet, so their code is not active.";
  if (m.includes("issued time")) return "The signature took too long or your clock is off. Try again.";
  if (e.status === 401) return "The signature did not match this wallet. Try again from the connected wallet.";
  return `Could not link the referrer: ${e.message}`;
}

/** Referral link of a code on this site: https://<site>/#/?ref=CODE */
export const referralLink = (code: string) => `${location.origin}/#/?ref=${code}`;

// ------------------------------------------------------------------ admin

/** The exact admin login text (gateway/src/pebbles/sig.js). */
export function adminMessage(issued = new Date().toISOString(), nonce = randomNonce()): string {
  return `Qwaddle admin\nIssued: ${issued}\nNonce: ${nonce}`;
}

function randomNonce(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export interface AdminWalletRow {
  rank: number | null;
  wallet: string;
  pebbles: number;
  banned: boolean;
  lastTs: number | null;
  breakdown: Partial<Record<PebbleKind, number>>;
}

export interface ClaimSnapshot {
  id: number;
  chainId: number;
  name: string;
  root: `0x${string}`;
  count: number;
  finalized: boolean;
  params: { season: string; top: number; labels: string[]; fromBoard: number; winners: number; excluded: { wallet: string; source: string; reason: string }[] };
  addresses: string[];
  fromBoard: { wallet: string; pebbles: number }[];
  proofs: Record<string, `0x${string}`[]>;
}

/** Admin API bound to a token kept in memory only (never stored). */
export function adminApi(token: string) {
  const get = <T>(path: string) => request<T>(`/pebbles/admin/${path}`, { token }).then((r) => r.body);
  const post = <T>(path: string, body: unknown) => request<T>(`/pebbles/admin/${path}`, { method: "POST", body: JSON.stringify(body), token }).then((r) => r.body);
  return {
    me: () => get<{ admin: string }>("me"),
    wallets: (o: { chain: number; q?: string; season?: string; banned?: "include" | "exclude" | "only"; limit?: number; offset?: number }) =>
      get<{ total: number; rows: AdminWalletRow[] }>(`wallets${qs({ chain: o.chain, season: o.season ?? "", q: o.q, banned: o.banned, limit: o.limit ?? 100, offset: o.offset ?? 0 })}`),
    bans: () => get<{ wallet: string; reason: string; admin: string; at: number }[]>("bans"),
    ban: (wallet: string, reason: string) => post<{ ok: true }>("ban", { wallet, reason }),
    unban: (wallet: string) => post<{ ok: true }>("unban", { wallet }),
    adjust: (chain: number, wallet: string, points: number, reason: string, inSeason: boolean) =>
      post<{ ok: true }>("adjust", { chain, wallet, points, reason, ...(inSeason ? { inSeason: true } : {}) }),
    lists: (chain: number) => get<{ label: string; addresses: string[] }[]>(`lists${qs({ chain })}`),
    setList: (chain: number, label: string, addresses: string[]) => post<{ ok: true; count: number }>("lists", { chain, label, addresses }),
    claimlist: (body: { season?: string; top?: number; labels?: string[]; name?: string }) => post<ClaimSnapshot>("claimlist", body),
    finalize: (id: number) => post<{ id: number; finalized: boolean }>(`snapshots/${id}/finalize`, {}),
    exportCsv: async (chain: number, season: string) => {
      const { body } = await request<string>(`/pebbles/admin/export.csv${qs({ chain, season })}`, { token });
      return body;
    },
  };
}

export async function adminLogin(message: string, signature: string): Promise<{ admin: string; token: string; expiresAt: number }> {
  return (await request<{ admin: string; token: string; expiresAt: number }>("/pebbles/admin/login", { method: "POST", body: JSON.stringify({ message, signature }) })).body;
}

// ------------------------------------------------------------------ my total (shared by the header chip, toasts and the page)

interface MineState {
  wallet: string | null;
  total: number | null;
}
let mine: MineState = { wallet: null, total: null };
const mineListeners = new Set<() => void>();

/** Records the connected wallet's all-time total (from the poller or the Pebbles page). */
export function setMine(wallet: string | null, total: number | null) {
  const w = wallet?.toLowerCase() ?? null;
  if (mine.wallet === w && mine.total === total) return;
  mine = { wallet: w, total };
  mineListeners.forEach((f) => f());
}

/** The connected wallet's total as last read, or null while unknown. */
export function useMyPebbles(wallet: string | null | undefined): number | null {
  const s = useSyncExternalStore(
    (f) => {
      mineListeners.add(f);
      return () => mineListeners.delete(f);
    },
    () => mine,
  );
  return wallet && s.wallet === wallet.toLowerCase() ? s.total : null;
}

/** 1,234 */
export const fmtPebbles = (n: number) => n.toLocaleString("en-US");

/** CSV text to a downloaded file. */
export function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
