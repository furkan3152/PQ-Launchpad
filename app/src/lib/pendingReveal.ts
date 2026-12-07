/**
 * Mints whose follow-up trait reveal has not been stored yet, kept in localStorage so a
 * reload between the mint and the reveal does not lose the step. The reveal must land
 * within 256 blocks of the mint, or the items get the fallback traits.
 */
export interface PendingReveal {
  chainId: number;
  collection: string;
  name: string;
  /** Block of the mint receipt, as a decimal string. */
  block: string;
}

const KEY = "qwaddle:pending-reveals";
/** blockhash() reaches back 256 blocks; stop offering the reveal a little before that. */
export const REVEAL_WINDOW = 250n;

const same = (a: PendingReveal, chainId: number, collection: string) =>
  a.chainId === chainId && a.collection.toLowerCase() === collection.toLowerCase();

/** Parses the stored list, dropping anything malformed. */
export function parsePending(raw: string | null): PendingReveal[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (p): p is PendingReveal =>
        !!p &&
        typeof p === "object" &&
        typeof (p as PendingReveal).chainId === "number" &&
        typeof (p as PendingReveal).collection === "string" &&
        /^0x[0-9a-fA-F]{40}$/.test((p as PendingReveal).collection) &&
        typeof (p as PendingReveal).name === "string" &&
        typeof (p as PendingReveal).block === "string" &&
        /^\d+$/.test((p as PendingReveal).block),
    );
  } catch {
    return [];
  }
}

/** Adds or replaces the entry of a collection (one per collection: a reveal settles every pending batch). */
export function withPending(list: PendingReveal[], p: PendingReveal): PendingReveal[] {
  return [...list.filter((x) => !same(x, p.chainId, p.collection)), p];
}

export function withoutPending(list: PendingReveal[], chainId: number, collection: string): PendingReveal[] {
  return list.filter((x) => !same(x, chainId, collection));
}

/** True once the reveal window of a mint at `block` has passed at `head`. */
export function revealExpired(block: string, head: bigint): boolean {
  return head - BigInt(block) > REVEAL_WINDOW;
}

function read(): PendingReveal[] {
  try {
    return parsePending(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function write(list: PendingReveal[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the in-page flow still reveals */
  }
  window.dispatchEvent(new Event(CHANGE));
}

/** Fired on this window whenever the list changes. */
export const CHANGE = "qwaddle:pending-reveals";

export const pendingReveals = (chainId: number) => read().filter((p) => p.chainId === chainId);
export const addPendingReveal = (p: PendingReveal) => write(withPending(read(), p));
export const clearPendingReveal = (chainId: number, collection: string) => write(withoutPending(read(), chainId, collection));
