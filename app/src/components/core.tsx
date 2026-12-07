/** Formatting helpers, data loading hook, on-chain images and links. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formatEther, type Address } from "viem";
import { useApp } from "../state";
import { collectionImage, isNotRevealed, tokenImage, type Collection } from "../lib/market";
import { isContractVerdict } from "../lib/chain";
import { retryDelay } from "../lib/guards";
import { Qelvin } from "./Qelvin";

/** Wei to a short ETH string ("0.0125"). null/undefined -> "—". */
export function eth(wei: bigint | null | undefined, digits = 4) {
  if (wei === null || wei === undefined) return "—";
  const n = Number(formatEther(wei));
  if (n === 0) return "0";
  if (n < 0.0001) return "<0.0001";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Integer with thousands separators ("2,048"). */
export const fmtInt = (n: bigint | number) => Number(n).toLocaleString("en-US");

/** Share of a total as a percent string: "<0.1%" below 0.1, otherwise one decimal ("12.5%"). */
export function mintedPct(part: bigint | number, total: bigint | number) {
  const t = Number(total);
  if (!(t > 0)) return "—";
  const p = (Number(part) / t) * 100;
  if (p <= 0) return "0%";
  if (p < 0.1) return "<0.1%";
  return `${(Math.floor(p * 10) / 10).toFixed(1)}%`;
}

/**
 * Rarity ranks only mean something once enough of the supply exists: hide ranks and
 * "rare" tags until at least 100 items and 10% of the supply are minted (or the whole
 * supply is out, when the shares are final).
 */
export const rarityReady = (minted: bigint | number, supply: bigint | number) =>
  (Number(supply) > 0 && Number(minted) >= Number(supply)) || (Number(minted) >= 100 && Number(minted) * 10 >= Number(supply));

export { loadRetryMs } from "../lib/guards";

export interface LoadOptions {
  /** Automatic retries after a failure (default 6). Use 2 for expensive loads such as log scans. */
  maxRetries?: number;
  /** Errors that are a final answer and are not retried; contract verdicts always are. */
  isFinal?: (e: unknown) => boolean;
}

export interface Loaded<T> {
  data: T | undefined;
  /** Message of the latest failed load; cleared when a load succeeds or the deps change. */
  error: string | null;
  /** The latest load failed and `data` is from an earlier load, so it may be out of date. */
  stale: boolean;
  /** Runs the load again now. */
  retry: () => void;
}

/**
 * Loads a promise-returning getter and re-runs it when deps change. A failed load is
 * retried with backoff (at most `maxRetries` times, never for a contract verdict) while
 * the component stays mounted; `stale` marks data left over from an earlier load.
 */
export function useLoad<T>(fn: () => Promise<T> | null, deps: unknown[], opts: LoadOptions = {}): Loaded<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const tries = useRef(0);
  const lastDeps = useRef<unknown[] | null>(null);
  useEffect(() => {
    const depsChanged = !lastDeps.current || lastDeps.current.length !== deps.length || deps.some((d, i) => !Object.is(d, lastDeps.current![i]));
    lastDeps.current = deps;
    if (depsChanged) {
      // New question: forget the old failure (a retry keeps it on screen until it succeeds).
      tries.current = 0;
      setError(null);
    }
    let live = true;
    let timer: number | undefined;
    const p = fn();
    if (!p) return;
    p.then(
      (v) => {
        if (!live) return;
        tries.current = 0;
        setData(v);
        setError(null);
      },
      (e) => {
        if (!live) return;
        setError(e instanceof Error ? e.message : String(e));
        const delay = retryDelay(e, tries.current, { maxRetries: opts.maxRetries, isFinal: (x) => isContractVerdict(x) || !!opts.isFinal?.(x) });
        if (delay === null) return;
        tries.current++;
        timer = window.setTimeout(() => live && setTick((t) => t + 1), delay);
      },
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const retry = useCallback(() => {
    tries.current = 0;
    setTick((t) => t + 1);
  }, []);
  return { data, error, stale: error !== null && data !== undefined, retry };
}

/** Shimmer placeholder shown while art loads or when it cannot be shown. */
export function Frost({ label }: { label?: string }) {
  return <span className="sk frost" role="img" aria-label={label ?? "Loading"} />;
}

/**
 * Shown where a token's art would be while its traits are still being revealed: traits
 * come from the hash of the block after the mint and show once that seed is stored on
 * chain (by the next mint, transfer, listing or sale, or by anyone's reveal).
 */
export function Revealing({ size = 40 }: { size?: number }) {
  return (
    <span className="reveal-wait" role="status" title="Traits appear once the reveal is stored on chain">
      <Qelvin pose="think" size={size} />
      <span className="reveal-wait-t">Revealing…</span>
    </span>
  );
}

/** Retry delay while a token is revealing: quick at first, then slower. */
export const revealRetryMs = (tries: number) => (tries < 20 ? 3000 : 15000);

export function TokenImg({ col, id, className }: { col: Collection; id: bigint; className?: string }) {
  const { reader } = useApp();
  const [state, setState] = useState<{ src?: string | null; revealing?: boolean }>({});
  useEffect(() => {
    if (!reader) return;
    let live = true;
    let tries = 0;
    let timer: number | undefined;
    setState({});
    const load = () =>
      tokenImage(reader, col, id).then(
        (src) => live && setState({ src }),
        (e) => {
          if (!live) return;
          if (isNotRevealed(e)) {
            setState({ revealing: true });
            timer = window.setTimeout(load, revealRetryMs(tries++));
          } else setState({ src: null });
        },
      );
    void load();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, col.address, col.onchainTraits, id]);
  if (state.revealing) return <Revealing />;
  return state.src ? <img className={`art ${className ?? ""}`} src={state.src} alt={`${col.name} #${id}`} loading="lazy" /> : <Frost />;
}

export function CollectionImg({ col, className }: { col: Collection; className?: string }) {
  const { reader } = useApp();
  const { data } = useLoad(() => (reader ? collectionImage(reader, col) : null), [reader, col.address, col.sealed, col.totalMinted > 0n]);
  return data ? <img className={`art ${className ?? ""}`} src={data} alt={col.name} /> : <Frost />;
}

/** Hash-route link: <Link to="/c/0x…">. */
export function Link({ to, children, className, ...rest }: { to: string; children: ReactNode; className?: string; "aria-current"?: "page" | undefined; title?: string }) {
  return (
    <a href={`#${to}`} className={className} {...rest}>
      {children}
    </a>
  );
}

export const colLink = (a: Address) => `/c/${a}`;
export const itemLink = (a: Address, id: bigint) => `/c/${a}/${id}`;
