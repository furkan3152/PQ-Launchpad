/**
 * Launch phases shared by the testnet and mainnet sites. One clock for all of them: nowSec()
 * from lib/stages (corrected for a wrong system clock, and movable in dev builds through
 * localStorage "qwaddle:debug:now"). The phase is re-evaluated live at each boundary, so the
 * ribbon, intro, cards and Pebbles notes change without a reload.
 *
 *   "season": before the testnet Pebbles season 1 cutoff (Thu Dec 17, 20:00 UTC)
 *   "closed": cutoff until the mainnet Genesis GTD mint for testnet winners & WL (Fri Dec 18, 13:30 UTC)
 *   "live":   from the GTD mint start on (public mint at 14:30 UTC); the testnet keeps running for practice
 *
 * Mainnet Genesis schedule (Fri Dec 18 2026, all UTC): Team 13:00, GTD · Testnet winners & WL
 * 13:30–14:30 (2 per wallet), Public from 14:30 (2 per wallet in total). Free mint with a small
 * platform fee (0.00048 ETH per NFT, the on-chain mint price) in both phases.
 */
import { useSyncExternalStore } from "react";
import { msUntil, nowSec, onClockChange } from "./stages";

/** Testnet Pebbles season 1 cutoff: 2026-12-17 20:00 UTC. */
export const SEASON1_CUTOFF = 1797537600;
/** Mainnet Genesis team stage: 2026-12-18 13:00 UTC (published schedule). */
export const MAINNET_TEAM_AT = 1797598800;
/** Mainnet Genesis GTD mint for the testnet winners & WL: 2026-12-18 13:30 UTC (claimStart on chain). */
export const MAINNET_FREE_MINT_AT = 1797600600;
/** End of the GTD window and start of the public mint: 2026-12-18 14:30 UTC (claimEnd = startTime on chain). */
export const MAINNET_PUBLIC_AT = 1797604200;
/** Start of the "live" launch phase: the GTD mint start. */
export const MAINNET_LAUNCH = MAINNET_FREE_MINT_AT;

export const MAINNET_URL = "https://qwaddle.app";
export const TESTNET_URL = "https://qwaddle-testnet.onrender.com";

export type LaunchPhase = "season" | "closed" | "live";

export function launchPhase(now: number): LaunchPhase {
  if (now < SEASON1_CUTOFF) return "season";
  if (now < MAINNET_LAUNCH) return "closed";
  return "live";
}

function nextBoundary(now: number): number | null {
  if (now < SEASON1_CUTOFF) return SEASON1_CUTOFF;
  if (now < MAINNET_LAUNCH) return MAINNET_LAUNCH;
  return null;
}

// ------------------------------------------------------------------ live store (one timer for the whole app)

let phase: LaunchPhase = launchPhase(nowSec());
let timer = 0;
const listeners = new Set<() => void>();

function update() {
  const next = launchPhase(nowSec());
  if (next !== phase) {
    phase = next;
    listeners.forEach((f) => f());
  }
  plan();
}

function plan() {
  window.clearTimeout(timer);
  timer = 0;
  if (listeners.size === 0) return;
  const at = nextBoundary(nowSec());
  if (at === null) return;
  // setTimeout tops out near 24.8 days; long waits re-check every hour.
  timer = window.setTimeout(update, Math.max(50, Math.min(msUntil(at) + 50, 3_600_000)));
}

let unsubClock: (() => void) | null = null;
const onVisible = () => document.visibilityState === "visible" && update();

function subscribe(f: () => void) {
  listeners.add(f);
  if (listeners.size === 1) {
    // Timers sleep in background tabs, and a clock correction moves every boundary.
    unsubClock = onClockChange(update);
    document.addEventListener("visibilitychange", onVisible);
    update();
  }
  return () => {
    listeners.delete(f);
    if (listeners.size === 0) {
      unsubClock?.();
      unsubClock = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearTimeout(timer);
      timer = 0;
    }
  };
}

/** The current launch phase; re-renders only when it changes. */
export function useLaunchPhase(): LaunchPhase {
  return useSyncExternalStore(subscribe, () => phase);
}

// Genesis mint cancelled (Dec 18 2026): the flag lives in a dependency-free module so lib/market
// and lib/stages can read it without an import cycle.
export { GENESIS_MINT_CANCELLED, MAINNET_GENESIS, isCancelledGenesis } from "./genesisCancel";
