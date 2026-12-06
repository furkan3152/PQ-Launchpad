/** Formatting helpers, data loading hook, on-chain images and links. */
import { useEffect, useState, type ReactNode } from "react";
import { formatEther, type Address } from "viem";
import { useApp } from "../state";
import { collectionImage, tokenImage, type Collection } from "../lib/market";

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

/** Loads a promise-returning getter and re-runs it when deps change. */
export function useLoad<T>(fn: () => Promise<T> | null, deps: unknown[]): { data: T | undefined; error: string | null } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const p = fn();
    if (!p) return;
    setError(null);
    p.then(
      (v) => live && setData(v),
      (e) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error };
}

/** Shimmer placeholder shown while art loads or when it cannot be shown. */
export function Frost({ label }: { label?: string }) {
  return <span className="sk frost" role="img" aria-label={label ?? "Loading"} />;
}

export function TokenImg({ col, id, className }: { col: Collection; id: bigint; className?: string }) {
  const { reader } = useApp();
  const { data } = useLoad(() => (reader ? tokenImage(reader, col, id) : null), [reader, col.address, id]);
  return data ? <img className={`art ${className ?? ""}`} src={data} alt={`${col.name} #${id}`} loading="lazy" /> : <Frost />;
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
