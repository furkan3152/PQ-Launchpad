/** Formatting helpers, data loading hook, on-chain images and links. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { useApp } from "../state";
import { explain } from "../lib/chain";
import { MAX_AUTO_RETRIES, retryDelayMs, shouldAutoRetry } from "../lib/resilience";
import { ethFull, ethNumText, ethShort } from "../lib/ethText";
import { collectionImage, isNotRevealed, tokenImage, type Collection } from "../lib/market";
import { isContractVerdict } from "../lib/chain";
import { Qelvin } from "./Qelvin";

/**
 * Wei to a short ETH string ("0.0125") for stats and balances: decimals are cut, never
 * rounded up, and non-zero dust reads "<0.0001". null/undefined -> "—".
 * Use ethExact for a price someone lists at or pays.
 */
export function eth(wei: bigint | null | undefined, digits = 4) {
  if (wei === null || wei === undefined) return "—";
  return ethShort(wei, digits);
}

/** Every decimal of an amount ("0.00012345"): listing prices and what a buyer pays. null/undefined -> "—". */
export function ethExact(wei: bigint | null | undefined) {
  if (wei === null || wei === undefined) return "—";
  return ethFull(wei);
}

/** Short ETH text for a plain number (animated tickers), same rules as eth(). */
export const ethN = ethNumText;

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

/** Automatic retries of a failed load by default (see MAX_AUTO_RETRIES); expensive loads ask for fewer. */
export interface LoadOptions {
  /** Automatic retries after a failure in a row (default MAX_AUTO_RETRIES). Use 2 for expensive loads such as log scans. */
  maxRetries?: number;
  /** Errors that are a final answer and are not retried; contract verdicts always are. */
  isFinal?: (e: unknown) => boolean;
}

export interface Loaded<T> {
  data: T | undefined;
  /** Short readable message of the latest failed load; cleared when a load succeeds or the deps change. */
  error: string | null;
  /** The latest load failed and `data` is from an earlier load, so it may be out of date. */
  stale: boolean;
  /** The latest failure is a final answer (a contract verdict): it is not retried by itself. */
  final: boolean;
  /** Runs the load again now (old data stays on screen meanwhile). */
  retry: () => void;
  /** Goes up on every failed pass that may be retried. */
  failures: number;
}

/**
 * Loads a promise-returning getter and re-runs it when deps change. `error` is a short
 * readable message (never viem's full dump with the request body). A failed load retries
 * by itself with backoff (useAutoRetry: waits while the tab is hidden or offline, at most
 * `maxRetries` in a row), never for a contract verdict; `stale` marks data left over from
 * an earlier load.
 */
export function useLoad<T>(fn: () => Promise<T> | null, deps: unknown[], opts: LoadOptions = {}): Loaded<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [final, setFinal] = useState(false);
  const [failures, setFailures] = useState(0);
  const [nonce, setNonce] = useState(0);
  const lastDeps = useRef<unknown[] | null>(null);
  const isFinal = useRef(opts.isFinal);
  isFinal.current = opts.isFinal;
  useEffect(() => {
    const depsChanged = !lastDeps.current || lastDeps.current.length !== deps.length || deps.some((d, i) => !Object.is(d, lastDeps.current![i]));
    lastDeps.current = deps;
    if (depsChanged) {
      // New question: forget the old failure (a retry keeps it on screen until it succeeds).
      setError(null);
      setFinal(false);
    }
    let live = true;
    const p = fn();
    if (!p) return;
    p.then(
      (v) => {
        if (!live) return;
        setData(v);
        setError(null);
        setFinal(false);
      },
      (e) => {
        if (!live) return;
        setError(explain(e));
        const verdict = isContractVerdict(e) || !!isFinal.current?.(e);
        setFinal(verdict);
        if (!verdict) setFailures((f) => f + 1);
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  useAutoRetry(error !== null && !final, error === null && data !== undefined, retry, failures, opts.maxRetries);
  return { data, error, stale: error !== null && data !== undefined, final, retry, failures };
}

const pageVisible = () => typeof document === "undefined" || document.visibilityState === "visible";
const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

/**
 * Retries a failed load with backoff (5 s, 10 s, 20 s, 40 s, then every 60 s) until it
 * succeeds. Each failed pass (a new `failures` value) arms the next retry, so it keeps
 * going even when the caller leaves its error on screen during the retry. Retries wait
 * while the tab is hidden or the browser is offline, and run at once (backoff reset)
 * when the tab comes back or the network returns. After MAX_AUTO_RETRIES in a row it
 * stops until one of those events (`maxRetries` lowers that cap for expensive loads).
 */
export function useAutoRetry(failed: boolean, succeeded: boolean, retry: () => void, failures = 0, maxRetries = MAX_AUTO_RETRIES) {
  const tries = useRef(0);
  useEffect(() => {
    if (succeeded) tries.current = 0;
  }, [succeeded]);
  useEffect(() => {
    if (!failed) return;
    const t = shouldAutoRetry(tries.current, pageVisible(), browserOnline()) && tries.current < maxRetries
      ? window.setTimeout(() => {
          if (!pageVisible() || !browserOnline()) return; // the visibility/online handlers take over
          tries.current++;
          retry();
        }, retryDelayMs(tries.current))
      : undefined;
    const onBack = () => {
      if (!pageVisible() || !browserOnline()) return;
      window.clearTimeout(t);
      tries.current = 0;
      retry();
    };
    const onVis = () => document.visibilityState === "visible" && onBack();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onBack);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onBack);
    };
  }, [failed, failures, retry, maxRetries]);
}

/**
 * A counter that goes up when the tab comes back into view after `staleMs`, and every
 * `pollMs` while it stays visible. Put it in a loader's deps to keep on-chain data fresh.
 */
export function useRefreshOnVisible(staleMs = 30_000, pollMs = 60_000): number {
  const [tick, setTick] = useState(0);
  const last = useRef(Date.now());
  useEffect(() => {
    const bump = () => {
      last.current = Date.now();
      setTick((t) => t + 1);
    };
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current >= staleMs) bump();
    };
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - last.current >= pollMs) bump();
    }, Math.min(pollMs, 15_000));
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [staleMs, pollMs]);
  return tick;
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
