/**
 * Small pure rules shared by the UI (no imports, so they can be checked on their own).
 */

/** "1 listing" / "3 listings". */
export const listingsText = (n: number) => `${n} listing${n === 1 ? "" : "s"}`;

/**
 * What a key or cosigner change does to open listings. `listed` undefined means the count
 * is not known (still loading, or the read failed): treat it as "maybe some" and confirm.
 */
export function listingImpact(listed: number | undefined): { confirm: boolean; text: string } {
  if (listed === undefined) return { confirm: true, text: "any open listings" };
  return { confirm: listed > 0, text: listed > 0 ? `your ${listingsText(listed)}` : "no listings" };
}

/** Automatic retries of a failed load, unless a loader asks for fewer. */
export const LOAD_MAX_RETRIES = 6;

/** Delay before the n-th automatic retry of a failed load: 2 s, 4 s, 8 s … up to 30 s. */
export const loadRetryMs = (tries: number) => Math.min(30_000, 2000 * 2 ** tries);

/**
 * Delay before retrying a failed load, or null for no automatic retry: the error is a
 * final answer (a contract verdict such as "not found"), or `tries` retries already ran.
 */
export function retryDelay(e: unknown, tries: number, opts: { maxRetries?: number; isFinal?: (e: unknown) => boolean }): number | null {
  if (opts.isFinal?.(e)) return null;
  if (tries >= (opts.maxRetries ?? LOAD_MAX_RETRIES)) return null;
  return loadRetryMs(tries);
}
