import { useEffect, useState, type ReactNode } from "react";
import { formatEther, type Address } from "viem";
import { useApp } from "../state";
import { collectionImage, tokenImage, type Collection } from "../lib/market";

export function eth(wei: bigint | null | undefined, digits = 4) {
  if (wei === null || wei === undefined) return "-";
  const n = Number(formatEther(wei));
  if (n === 0) return "0";
  if (n < 0.0001) return "<0.0001";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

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

/** Pixel placeholder shown while art loads or when it cannot be shown. */
export function Frost({ label }: { label?: string }) {
  return (
    <div className="frost" aria-label={label ?? "loading"}>
      <span />
    </div>
  );
}

export function TokenImg({ col, id, className }: { col: Collection; id: bigint; className?: string }) {
  const { reader } = useApp();
  const { data } = useLoad(() => (reader ? tokenImage(reader, col, id) : null), [reader, col.address, id]);
  return data ? (
    <img className={`art ${className ?? ""}`} src={data} alt={`${col.name} #${id}`} loading="lazy" />
  ) : (
    <Frost />
  );
}

export function CollectionImg({ col, className }: { col: Collection; className?: string }) {
  const { reader } = useApp();
  const { data } = useLoad(() => (reader ? collectionImage(reader, col) : null), [reader, col.address, col.sealed, col.totalMinted > 0n]);
  return data ? <img className={`art ${className ?? ""}`} src={data} alt={col.name} /> : <Frost />;
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="stat">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a href={`#${to}`} className={className}>
      {children}
    </a>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <img src="/qelvin-32.png" alt="" />
      <div>{children}</div>
    </div>
  );
}

export function StatusPill({ state }: { state: "setup" | "soldout" | "soon" | "ended" | "live" }) {
  const text = { setup: "In setup", soldout: "Minted out", soon: "Upcoming", ended: "Ended", live: "Minting now" }[state];
  return <span className={`pill ${state}`}>{text}</span>;
}

export const colLink = (a: Address) => `/c/${a}`;
