import { useEffect, useState } from "react";
import type { Activity, Collection } from "../lib/market";
import { pool } from "../lib/market";
import { explorerTx, type Reader } from "../lib/chain";
import { useApp } from "../state";
import { AccountRef, Button, EmptyState, Icon, Table, Td, Th, TokenImg, eth, ethExact, itemLink, type IconName } from "./ui";

const LABEL: Record<Activity["kind"], string> = {
  mint: "Mint",
  list: "List",
  sale: "Sale",
  transfer: "Transfer",
  unvault: "Withdraw",
  cancel: "Cancelled",
  deposit: "Deposited",
  burn: "Burned",
};

const ICON: Record<Activity["kind"], IconName> = {
  mint: "sparkle",
  list: "tag",
  sale: "cart",
  transfer: "swap",
  unvault: "logout",
  cancel: "x",
  deposit: "vault",
  burn: "trash",
};

// Block timestamps never change, so they are cached for the session.
const times = new Map<string, Promise<number>>();
function blockTime(r: Reader, block: bigint): Promise<number> {
  const k = `${r.chainId}:${block}`;
  let p = times.get(k);
  if (!p) {
    p = r.publicClient.getBlock({ blockNumber: block }).then((b) => Number(b.timestamp));
    times.set(k, p);
    p.catch(() => times.delete(k));
  }
  return p;
}

/** "3m ago", "5h ago", "2d ago", then a short date. */
function ago(ts: number, now: number) {
  const s = Math.max(0, now - ts);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Timestamps of the given blocks, filled in as they arrive. */
function useBlockTimes(blocks: bigint[]) {
  const { reader } = useApp();
  const [map, setMap] = useState<Map<bigint, number>>(new Map());
  const key = blocks.join(",");
  useEffect(() => {
    if (!reader || !blocks.length) return;
    let live = true;
    const uniq = [...new Set(blocks)];
    void pool(uniq, 6, async (b) => {
      try {
        return [b, await blockTime(reader, b)] as const;
      } catch {
        return [b, NaN] as const;
      }
    }).then((pairs) => {
      if (live) setMap(new Map(pairs.filter(([, t]) => Number.isFinite(t))));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, key]);
  return map;
}

/**
 * Event feed from vault logs (`lined` table). `cols` maps lower-case collection
 * address to its data for thumbnails. Shows `limit` rows, then "Show more".
 */
export function ActivityTable({
  acts,
  cols,
  limit = 50,
  showItem = true,
}: {
  acts: Activity[];
  cols: Map<string, Collection>;
  limit?: number;
  /** Hide the Item column when every row is about the same item (item page). */
  showItem?: boolean;
}) {
  const [shown, setShown] = useState(limit);
  const rows = acts.slice(0, shown);
  const ts = useBlockTimes(rows.map((a) => a.block));
  const now = Math.floor(Date.now() / 1000);
  if (!acts.length) return <EmptyState compact title="No activity yet">Mints, listings and sales show up here as they happen.</EmptyState>;
  return (
    <div className="act-table">
      <Table lined caption="Activity">
        <thead>
          <tr>
            <Th>Event</Th>
            {showItem && <Th>Item</Th>}
            <Th num>Price</Th>
            <Th hideM>From</Th>
            <Th hideM>To</Th>
            <Th num>Time</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a, i) => {
            const col = cols.get(a.collection.toLowerCase());
            const id = a.kind === "mint" ? a.first : a.tokenId;
            const item = a.kind === "mint" && a.quantity > 1n ? `#${a.first}–${a.first + a.quantity - 1n}` : `#${id.toString()}`;
            const link = explorerTx(a.tx);
            const t = ts.get(a.block);
            return (
              <tr key={`${a.tx}-${i}`}>
                <Td>
                  <span className={`ev ev-${a.kind} px-frame`}>
                    <Icon name={ICON[a.kind]} size="sm" />
                    {LABEL[a.kind]}
                  </span>
                </Td>
                {showItem && <Td>
                  <span className="ev-item">
                    {col && (
                      <span className="thumb sm">
                        <TokenImg col={col} id={id} />
                      </span>
                    )}
                    {col ? (
                      <a href={`#${itemLink(col.address, id)}`} className="truncate">
                        {col.name} {item}
                      </a>
                    ) : (
                      <span>{item}</span>
                    )}
                  </span>
                </Td>}
                <Td num>{a.kind === "sale" || a.kind === "list" || a.kind === "cancel" ? <>{ethExact(a.price)} <small className="faint">ETH</small></> : <span className="faint">—</span>}</Td>
                <Td hideM>
                  {a.kind === "sale" ? (
                    <AccountRef account={a.seller} />
                  ) : a.kind === "transfer" ? (
                    <AccountRef account={a.from} />
                  ) : a.kind === "mint" ? (
                    <span className="faint">Mint</span>
                  ) : a.kind === "deposit" ? (
                    <span className="faint">Wallet</span>
                  ) : (
                    <AccountRef account={a.account} />
                  )}
                </Td>
                <Td hideM>
                  {a.kind === "unvault" ? (
                    <AccountRef address={a.to} />
                  ) : a.kind === "burn" ? (
                    <span className="faint">Launch credit</span>
                  ) : a.kind === "list" || a.kind === "cancel" ? (
                    <span className="faint">—</span>
                  ) : (
                    <AccountRef account={a.account} />
                  )}
                </Td>
                <Td num>
                  <span className="ev-time">
                    {t !== undefined ? (
                      <time dateTime={new Date(t * 1000).toISOString()} title={new Date(t * 1000).toLocaleString()}>
                        {ago(t, now)}
                      </time>
                    ) : (
                      <span className="faint" title={`Block ${a.block}`}>
                        #{a.block.toString()}
                      </span>
                    )}
                    {link && (
                      <a href={link} target="_blank" rel="noreferrer" className="ev-link" aria-label="View transaction on the explorer">
                        <Icon name="ext" size="sm" />
                      </a>
                    )}
                  </span>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {acts.length > shown && (
        <div className="center act-more">
          <Button variant="secondary" onClick={() => setShown(shown + limit)}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}
