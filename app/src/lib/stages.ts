/**
 * Genesis mint stages (OpenSea-style schedule): a Team stage, where the team mints its reserve
 * free into the house account, a guaranteed (GTD) stage for the testnet winners and WL (when
 * the collection has a GTD window on chain: claimStart / claimEnd), then the Public stage.
 *
 * - The Team stage time is a published schedule from the deployment file
 *   (deployments/<chainId>.json: "genesisStages": { "teamAt": <unix seconds> }). It is not
 *   enforced on chain: reserveMint has no time gate.
 * - The GTD stage is paid at the normal mint price (on Genesis a small platform fee), comes
 *   from the public supply (not the reserve) and shares the per-wallet limit with the public.
 * - The Public stage always starts at the collection's on-chain startTime (immutable), never
 *   at a configured time, so the countdown and the mint button follow what the contract allows.
 *
 * All times are unix seconds. Text is shown in UTC so it reads the same for every visitor.
 */
import type { Collection } from "./market";
import { hasWindow, mintState, publicLeft, publicMinted, publicSupply, released } from "./market";
import type { GenesisStages } from "./chain";
import { isCancelledGenesis } from "./genesisCancel";

export type { GenesisStages };

// ------------------------------------------------------------------ clock

/**
 * Seconds the local clock is off from chain time, learned from a block timestamp. Only a
 * large difference (a wrong system clock) is corrected; the few seconds a block or a page
 * load takes are not.
 */
let skew = 0;
const SKEW_MIN = 60;
const skewListeners = new Set<() => void>();

/** Records a recent block timestamp seen at local time `localMs` (defaults to now). */
export function noteChainTime(blockTs: number, localMs = Date.now()) {
  if (!Number.isFinite(blockTs) || blockTs <= 0) return;
  const d = blockTs - localMs / 1000;
  const next = Math.abs(d) >= SKEW_MIN ? Math.round(d) : 0;
  if (next === skew) return;
  skew = next;
  // Timers already scheduled against the old clock re-plan themselves.
  skewListeners.forEach((f) => f());
}

/** Calls `f` whenever the clock correction changes; returns the unsubscribe. */
export function onClockChange(f: () => void): () => void {
  skewListeners.add(f);
  return () => {
    skewListeners.delete(f);
  };
}

/**
 * Dev builds only: localStorage "qwaddle:debug:now" = a unix second (or an ISO date) moves
 * the app clock so time-driven states can be checked; the clock then runs on from there.
 * Read once at load. `import.meta.env.DEV` is false in production builds, so this is 0 there
 * and the branch is removed from the bundle.
 */
const debugOffset: number = import.meta.env.DEV ? readDebugOffset() : 0;

function readDebugOffset(): number {
  try {
    const raw = localStorage.getItem("qwaddle:debug:now");
    if (!raw) return 0;
    const at = /^\d+$/.test(raw.trim()) ? Number(raw) : Date.parse(raw) / 1000;
    return Number.isFinite(at) ? Math.round(at - Date.now() / 1000) : 0;
  } catch {
    return 0;
  }
}

/** Current time in unix seconds, corrected for a wrong system clock when one was seen. */
export function nowSec(): number {
  return Math.floor(Date.now() / 1000) + skew + debugOffset;
}

/** Milliseconds from now until the corrected clock reaches unix second `at` (may be negative). */
export function msUntil(at: number): number {
  return (at - skew - debugOffset) * 1000 - Date.now();
}

// ------------------------------------------------------------------ stages

export type StageKey = "team" | "winners" | "public";
export type StageStatus = "upcoming" | "live" | "ended" | "soldout";

export interface Stage {
  key: StageKey;
  name: string;
  /** "111 · minted to the treasury", "2 per wallet · 0.0014 ETH" (the price text comes from the caller). */
  sub: string;
  status: StageStatus;
  startsAt: number;
  /** When the stage stops being the current one, or null. */
  endsAt: number | null;
  /** Shown instead of a countdown once the stage has started ("12 / 111 minted"). */
  detail: string | null;
  /** Exact UTC time of the stage, always shown ("Dec 11, 13:30–14:30 UTC"). */
  when: string;
  /** The current stage, or the next one when none is running. */
  active: boolean;
}

/** GTD list facts for the stage view: `list` = wallets on the claims file (null until it is published). */
export interface FreeMintInfo {
  list: number | null;
}

const fmt = (n: bigint | number) => Number(n).toLocaleString("en-US");

/** The team stage time for a collection: only the official (Genesis) one, only before the public start. */
export function teamStageAt(col: Collection, stages: GenesisStages | undefined): number | null {
  if (!col.official || !stages || col.reserve === 0n) return null;
  // A team time at or after the public start is a misconfiguration: show only the public stage.
  if (col.startTime !== 0n && stages.teamAt >= Number(col.startTime)) return null;
  return stages.teamAt;
}

/** The GTD window [start, end) of a collection, or null when it has none (older contracts). */
export function claimWindow(col: Collection): { start: number; end: number } | null {
  if (!hasWindow(col) || col.claimStart === null || col.claimEnd === null) return null;
  return { start: Number(col.claimStart), end: Number(col.claimEnd) };
}

/** Size of the GTD list: the claims file when published, else the published plan (deployment file). */
function listSize(info: FreeMintInfo | undefined, stages: GenesisStages | undefined): number | null {
  if (info?.list != null) return info.list;
  return stages?.freeMint ?? null;
}

/**
 * The stage rows at time `now`. `priceText` formats the mint price ("0.01 ETH", "Free", or
 * "Free mint + 0.00048 ETH platform fee" on Genesis). Collections with a GTD window on chain
 * get the three-phase view (Team, GTD · Testnet winners & WL, Public); older ones keep the
 * earlier view (Team, Winners, Public).
 */
export function mintStages(col: Collection, stages: GenesisStages | undefined, now: number, priceText: string, info?: FreeMintInfo): Stage[] {
  const win = claimWindow(col);
  const out = win ? windowStages(col, stages, now, priceText, win, info) : legacyStages(col, stages, now, priceText, info);
  const cur = out.find((s) => s.status === "live") ?? out.find((s) => s.status === "upcoming");
  if (cur) cur.active = true;
  return out;
}

function publicStage(col: Collection, now: number, priceText: string, sub: string, detail: string | null): Stage {
  const start = Number(col.startTime);
  const ms = mintState(col, BigInt(now));
  const status: StageStatus = ms === "soldout" ? "soldout" : ms === "ended" ? "ended" : ms === "live" ? "live" : "upcoming";
  return {
    key: "public",
    name: "Public",
    sub: `${sub}${sub ? " · " : ""}${perWallet(col)} · ${priceText}`,
    status,
    startsAt: start,
    endsAt: col.endTime !== 0n ? Number(col.endTime) : null,
    detail: status === "upcoming" ? null : detail,
    when: col.endTime !== 0n ? fmtUtcRange(start, Number(col.endTime)) : `From ${fmtUtc(start)}`,
    active: false,
  };
}

const perWallet = (col: Collection) => (col.maxPerWallet === 0n ? "no wallet limit" : `${fmt(col.maxPerWallet)} per wallet`);

/**
 * Three phases, all read from chain except the team time (deployment file):
 *  1. Team: the team mints the whole reserve free into the house account with reserveMint.
 *  2. GTD · Testnet winners & WL: wallets on the list mint up to maxPerWallet each, at the
 *     mint price, inside [claimStart, claimEnd), from the public supply.
 *  3. Public: from startTime. Until claimEnd its supply is maxSupply - reserve plus whatever of
 *     the reserve is still unminted then; from claimEnd on the exact number is on chain.
 */
function windowStages(col: Collection, stages: GenesisStages | undefined, now: number, priceText: string, win: { start: number; end: number }, info?: FreeMintInfo): Stage[] {
  const out: Stage[] = [];
  const list = listSize(info, stages);
  const isReleased = released(col, now);
  const noList = /^0x0*$/.test(col.claimRoot ?? "0x0");
  const teamAt = teamStageAt(col, stages);
  if (teamAt !== null) {
    const done = col.reserveMinted >= col.reserve;
    const status: StageStatus = now < teamAt ? "upcoming" : done || isReleased ? "ended" : "live";
    out.push({
      key: "team",
      name: "Team",
      sub: `${fmt(col.reserve)} · minted to the treasury`,
      status,
      startsAt: teamAt,
      endsAt: null,
      detail: status === "upcoming" ? null : `${fmt(col.reserveMinted)} / ${fmt(col.reserve)} minted`,
      when: fmtUtc(teamAt),
      active: false,
    });
  }
  const wStatus: StageStatus = now < win.start ? "upcoming" : now >= win.end ? "ended" : publicLeft(col, now) === 0n ? "soldout" : "live";
  // Nobody but the list can mint from the public supply before the public start, so while the
  // window runs (and the public start is not earlier) the public-supply count is the GTD count.
  const gtdOnly = Number(col.startTime) >= win.end;
  out.push({
    key: "winners",
    name: "GTD · Testnet winners & WL",
    sub: `Guaranteed · ${perWallet(col)} · ${priceText}`,
    status: wStatus,
    startsAt: win.start,
    endsAt: win.end,
    detail: wStatus === "upcoming" ? null : noList ? "No list on chain" : wStatus === "live" && gtdOnly ? `${fmt(publicMinted(col))} minted` : null,
    when: fmtUtcRange(win.start, win.end),
    active: false,
  });
  // Public supply: "3,222 + unminted team reserve" until the window ends, then exact.
  const base = col.maxSupply > col.reserve ? col.maxSupply - col.reserve : 0n;
  const supply = publicSupply(col, now);
  out.push(
    publicStage(col, now, priceText, isReleased ? fmt(supply) : `${fmt(base)} + unminted team reserve`, `${fmt(publicMinted(col))} / ${fmt(isReleased ? supply : base)} minted`),
  );
  return out;
}

/** Collections without a free-mint window (testnet v6, older deployments, partner drops). */
function legacyStages(col: Collection, stages: GenesisStages | undefined, now: number, priceText: string, info?: FreeMintInfo): Stage[] {
  const out: Stage[] = [];
  const start = Number(col.startTime);
  const teamAt = teamStageAt(col, stages);
  if (teamAt !== null) {
    const done = col.reserveMinted >= col.reserve;
    const status: StageStatus = now < teamAt ? "upcoming" : done || now >= start ? "ended" : "live";
    out.push({
      key: "team",
      name: "Team",
      // With a claim list, part of the reserve goes to the winners: the team share is the rest.
      sub: `${fmt(teamShare(col, info))} free · team reserve`,
      status,
      startsAt: teamAt,
      endsAt: start,
      detail: status === "upcoming" ? null : done ? `${fmt(col.reserve)} minted` : `${fmt(col.reserveMinted)} / ${fmt(col.reserve)} minted`,
      when: fmtUtc(teamAt),
      active: false,
    });
  }
  // Winners: wallets on the claim list (claimRoot set) claim one free reserve token each,
  // from the public start (claimReserve uses the same sale window as mint on these contracts).
  if (hasClaims(col)) {
    const allTaken = col.reserveMinted >= col.reserve;
    const closed = col.endTime !== 0n && now > Number(col.endTime);
    const status: StageStatus = !col.sealed || now < start ? "upcoming" : allTaken || closed ? "ended" : "live";
    out.push({
      key: "winners",
      name: "Winners",
      sub: info?.list ? `${fmt(info.list)} free claims` : "Free claims for listed wallets",
      status,
      startsAt: start,
      endsAt: col.endTime !== 0n ? Number(col.endTime) : null,
      detail: status === "ended" && allTaken ? "All claimed" : null,
      when: `From ${fmtUtc(start)}`,
      active: false,
    });
  }
  out.push(publicStage(col, now, priceText, "", null));
  return out;
}

/** The next stage start after `now` (team, GTD, public), for the big countdown; null once public is open. */
export function nextStart(col: Collection, stages: GenesisStages | undefined, now: number): { key: StageKey; at: number } | null {
  const teamAt = teamStageAt(col, stages);
  if (teamAt !== null && now < teamAt) return { key: "team", at: teamAt };
  const win = claimWindow(col);
  if (win && now < win.start) return { key: "winners", at: win.start };
  const start = Number(col.startTime);
  if (col.sealed && now < start) return { key: "public", at: start };
  return null;
}

/** The next time after `now` at which the stage view changes (a start or an end), or null. */
export function nextBoundary(col: Collection, stages: GenesisStages | undefined, now: number): number | null {
  const win = claimWindow(col);
  const ts = [teamStageAt(col, stages), win?.start ?? null, win?.end ?? null, Number(col.startTime), col.endTime !== 0n ? Number(col.endTime) + 1 : null];
  let best: number | null = null;
  for (const t of ts) if (t !== null && t > now && (best === null || t < best)) best = t;
  return best;
}

/** Reserve tokens the team mints itself: the reserve minus the free claims, when both are known. */
function teamShare(col: Collection, info?: FreeMintInfo): bigint {
  const n = hasClaims(col) && info?.list ? BigInt(info.list) : 0n;
  return col.reserve > n ? col.reserve - n : col.reserve;
}

/** The collection has a GTD (claim) list on chain (claimRoot != 0). */
export function hasClaims(col: Pick<Collection, "claimRoot" | "reserve">): boolean {
  return col.reserve > 0n && !!col.claimRoot && !/^0x0*$/.test(col.claimRoot);
}

/**
 * Whether a wallet on the GTD list can mint at `now`: inside the GTD window on collections
 * that have one, else inside the public sale window (older contracts).
 */
export function freeMintOpen(col: Collection, now: number): boolean {
  if (!col.sealed || isCancelledGenesis(col)) return false;
  const win = claimWindow(col);
  if (win) return now >= win.start && now < win.end;
  return now >= Number(col.startTime) && (col.endTime === 0n || now <= Number(col.endTime));
}

// ------------------------------------------------------------------ text

export interface Parts {
  d: number;
  h: number;
  m: number;
  s: number;
}

export function parts(sec: number): Parts {
  const t = Math.max(0, Math.floor(sec));
  return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

const p2 = (n: number) => String(n).padStart(2, "0");

/** "1d 02h 03m 04s", "13h 05m 12s" (days dropped when 0). */
export function fmtCountdown(sec: number): string {
  const { d, h, m, s } = parts(sec);
  return `${d > 0 ? `${d}d ` : ""}${p2(h)}h ${p2(m)}m ${p2(s)}s`;
}

/** Spoken form for aria-labels: "1 day, 2 hours, 3 minutes, 4 seconds". */
export function spokenCountdown(sec: number): string {
  const { d, h, m, s } = parts(sec);
  const u = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return [d > 0 ? u(d, "day") : null, d > 0 || h > 0 ? u(h, "hour") : null, u(m, "minute"), u(s, "second")].filter(Boolean).join(", ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 8, 13:30 UTC", whatever the visitor's time zone. */
export function fmtUtc(ts: number): string {
  const d = new Date(ts * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
}

const hm = (d: Date) => `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;

/** "Dec 11, 13:30–14:30 UTC" (same day), else "Dec 11, 13:30 UTC – Dec 12, 09:00 UTC". */
export function fmtUtcRange(a: number, b: number): string {
  const x = new Date(a * 1000);
  const y = new Date(b * 1000);
  if (x.getUTCFullYear() === y.getUTCFullYear() && x.getUTCMonth() === y.getUTCMonth() && x.getUTCDate() === y.getUTCDate())
    return `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}, ${hm(x)}–${hm(y)} UTC`;
  return `${fmtUtc(a)} – ${fmtUtc(b)}`;
}
