/** Progressive, self-retrying read of every token's trait indices. */
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import type { Reader } from "../lib/chain";
import { isNotRevealed, pool, tokenTraits } from "../lib/market";
import { retryDelayMs } from "../lib/resilience";

export interface TraitReads {
  /** Trait indices per token id, for the tokens read so far. */
  traits: Map<bigint, number[]>;
  /** A read pass is running right now. */
  reading: boolean;
  /** The first pass over all ids has finished (some may have failed). */
  firstPass: boolean;
  /** Tokens whose last read failed; they are read again after a backoff. */
  failed: number;
  /** Every failed token is still revealing (not a network fault). */
  unrevealed: boolean;
}

const EMPTY: TraitReads = { traits: new Map(), reading: false, firstPass: false, failed: 0, unrevealed: false };

/**
 * Reads `ids` with a few calls in flight and publishes the map as it fills. Tokens that
 * fail (still revealing, or a dropped RPC answer) are read again after 5 s, 10 s, 20 s ...
 * up to every 60 s, until none is left. The lib caches successful reads for good and
 * forgets failed ones, so a retry goes back to the chain.
 */
export function useTraitReads(reader: Reader | null, address: Address, onchain: boolean, ids: readonly bigint[]): TraitReads {
  const [state, setState] = useState<TraitReads & { address: Address }>({ ...EMPTY, address });
  // Traits never change once read, so reads are kept across passes and new mints.
  const store = useRef<{ address: Address; map: Map<bigint, number[]> }>({ address, map: new Map() });
  useEffect(() => {
    if (!reader || !onchain || !ids.length) {
      setState({ ...EMPTY, address });
      return;
    }
    let live = true;
    let timer: number | undefined;
    let attempt = 0;
    // Keep what is already read for the same collection; start clean for another one.
    if (store.current.address !== address) store.current = { address, map: new Map() };
    const acc = store.current.map;
    setState((s) => (s.address === address ? { ...s, firstPass: false, failed: 0, unrevealed: false } : { ...EMPTY, address }));
    const pass = async (todo: readonly bigint[]) => {
      setState((s) => ({ ...s, reading: true }));
      const failed: bigint[] = [];
      let unrevealed = true;
      let n = 0;
      await pool(todo, 12, async (id) => {
        try {
          acc.set(id, await tokenTraits(reader, address, id));
        } catch (e) {
          failed.push(id);
          if (!isNotRevealed(e)) unrevealed = false;
        }
        n++;
        if (live && n % 48 === 0) setState((s) => ({ ...s, traits: new Map(acc) }));
      });
      if (!live) return;
      setState({ address, traits: new Map(acc), reading: false, firstPass: true, failed: failed.length, unrevealed: failed.length > 0 && unrevealed });
      if (failed.length) timer = window.setTimeout(() => void pass(failed), retryDelayMs(attempt++));
    };
    void pass(ids.filter((id) => !acc.has(id)));
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [reader, address, onchain, ids]);
  return state.address === address ? state : EMPTY;
}
