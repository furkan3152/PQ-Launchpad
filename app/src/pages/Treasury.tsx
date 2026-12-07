/**
 * Public treasury page (#/treasury). Read-only, no wallet needed: every figure comes from
 * contract state or contract events. See lib/ledger.ts for where each number is read.
 */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { Address } from "viem";
import { explain, explorerAddress, explorerTx, type Reader } from "../lib/chain";
import { blockTime } from "../lib/home";
import {
  HOUSE_ACCOUNT,
  PAY_MINT,
  PAY_ROYALTY,
  readHouse,
  readPayoutConfig,
  readPayouts,
  type FloorBuy,
  type HouseAccount,
  type Payout,
  type PayoutConfig,
  type PayoutSummary,
} from "../lib/ledger";
import { pool, type Collection } from "../lib/market";
import { useApp } from "../state";
import { fmtDuration } from "../components/Security";
import {
  AccountRef,
  Button,
  Callout,
  CopyAddress,
  EmptyState,
  Icon,
  NftCard,
  NftCardSkeleton,
  SectionHead,
  Skeleton,
  SkeletonRows,
  Stat,
  Table,
  Td,
  Th,
  TokenImg,
  eth,
  fmtInt,
  itemLink,
  short,
  useLoad,
  type IconName,
} from "../components/ui";

const lc = (a: string) => a.toLowerCase();
const PAGE = 25;
const HELD_PAGE = 24;

/** Loads with a retry counter of its own, so one failed section can be retried alone. */
function useSection<T>(fn: (r: Reader) => Promise<T>, key: string) {
  const { reader, version } = useApp();
  const [tick, setTick] = useState(0);
  // explain() keeps the short reason; viem's full message lists every batched request.
  const res = useLoad(() => (reader ? fn(reader).catch((e) => Promise.reject(new Error(explain(e)))) : null), [reader, version, tick, key]);
  return { ...res, retry: () => setTick((t) => t + 1) };
}

function SectionError({ what, error, retry }: { what: string; error: string; retry: () => void }) {
  return (
    <div className="tr-err">
      <Callout tone="danger" icon="alert">
        Could not load {what}: {error}
      </Callout>
      <Button size="sm" icon="refresh" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/** Block timestamps for the rows on screen (cached for good in blockTime). */
function useTimes(blocks: bigint[]) {
  const { reader } = useApp();
  const [ts, setTs] = useState<Map<bigint, number>>(new Map());
  const key = blocks.join(",");
  useEffect(() => {
    if (!reader || !blocks.length) return;
    let live = true;
    const uniq = [...new Set(blocks)];
    pool(uniq, 6, (b) => blockTime(reader, b).catch(() => 0)).then((vals) => {
      if (live) setTs(new Map(uniq.map((b, i) => [b, vals[i]!])));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, key]);
  return ts;
}

/** "Dec 7" this year, "Dec 7, 2025" otherwise: short enough for the 390px tables. */
const fmtWhen = (t: number | undefined) => {
  if (!t) return "";
  const d = new Date(t * 1000);
  const year = d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
};
const transfers = (n: number) => `${fmtInt(n)} transfer${n === 1 ? "" : "s"}`;
const fmtDateTime = (t: number) =>
  new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

function TxLink({ hash, when }: { hash: string; when?: number }) {
  const href = explorerTx(hash);
  const text = when ? fmtWhen(when) : short(hash);
  return href ? (
    <a className="tr-tx" href={href} target="_blank" rel="noreferrer noopener" aria-label={`View transaction ${hash} on the explorer`}>
      {text}
      <Icon name="ext" size="sm" />
    </a>
  ) : (
    <span className="mono faint" title={hash}>
      {text}
    </span>
  );
}

function AddrLink({ address, label }: { address: Address; label: string }) {
  const href = explorerAddress(address);
  return (
    <span className="tr-addr">
      <CopyAddress address={address} label={label} />
      {href && (
        <a href={href} target="_blank" rel="noreferrer noopener" className="tr-ext" aria-label={`${label} on the explorer`}>
          <Icon name="ext" size="sm" />
        </a>
      )}
    </span>
  );
}

function Panel({ icon, title, id, aside, children }: { icon: IconName; title: string; id: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel tr-panel" aria-labelledby={id}>
      <div className="panel-h">
        <Icon name={icon} className="tr-ic" />
        <h2 id={id}>{title}</h2>
        {aside && <div className="tr-aside">{aside}</div>}
      </div>
      <div className="panel-b">{children}</div>
    </section>
  );
}

function MoreButton({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null;
  return (
    <div className="tr-more">
      <Button size="sm" onClick={onMore}>
        Show more ({fmtInt(total - shown)} left)
      </Button>
    </div>
  );
}

// ------------------------------------------------------------------ page

export function Treasury() {
  const { reader, readerError } = useApp();
  const house = useSection(readHouse, "house");
  const cfg = useSection(readPayoutConfig, "payout");
  if (readerError && !reader) {
    return (
      <div className="page">
        <EmptyState title="Cannot reach the network" pose="idle">
          {readerError}
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="page tr">
      <header className="tr-head rise">
        <h1 className="t-brand-lg">Treasury</h1>
        <p className="tr-lede">
          Where protocol revenue goes, and what the house vault account (PQ #{HOUSE_ACCOUNT.toString()}) holds. Every figure on this page is read
          from the contracts and their event log; nothing is entered by hand.
        </p>
      </header>

      <Policy />

      <div className="tr-grid">
        <PayoutAddress cfg={cfg} />
        <HouseSummary house={house} />
      </div>

      <Revenue cfg={cfg} />
      <Holdings house={house} />
      <FloorBuys house={house} />
      <FromOthers house={house} />
      <Withdrawals house={house} />
    </div>
  );
}

function Policy() {
  return (
    <section className="panel tr-policy" aria-label="Treasury policy">
      <div className="panel-b">
        <p>
          <b>House account:</b> the house vault account (PQ #1) may buy items from the market. Every purchase made into PQ #1 is listed below.
        </p>
        <p className="hint">This is not an offer, a promise of future purchases, or an investment. Unaudited beta.</p>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ payout address

type Loaded<T> = { data?: T; error: string | null; retry: () => void };

function PayoutAddress({ cfg }: { cfg: Loaded<PayoutConfig> }) {
  const { data, error, retry } = cfg;
  return (
    <Panel icon="wallet" title="Protocol payout address" id="tr-payout-h">
      {error && !data ? (
        <SectionError what="the payout address" error={error} retry={retry} />
      ) : !data ? (
        <div className="stack tight">
          <Skeleton w="70%" h={20} />
          <Skeleton w="50%" />
        </div>
      ) : (
        <PayoutAddressBody cfg={data} />
      )}
    </Panel>
  );
}

function PayoutAddressBody({ cfg }: { cfg: PayoutConfig }) {
  const now = Math.floor(Date.now() / 1000);
  const ts = useTimes(cfg.history.slice(0, 5).map((h) => h.block));
  if (!cfg.supported || !cfg.address) {
    return <p className="hint">This deployment predates direct payouts and has no protocol payout address.</p>;
  }
  return (
    <div className="stack">
      <p className="hint">The primary fee and the market fee are sent here directly, inside the mint or sale transaction. Nothing is kept in the vault.</p>
      <AddrLink address={cfg.address} label="Protocol payout address" />
      {cfg.house.map((h) => (
        <div key={h.collection} className="stack tight">
          <span className="label">{h.name} mint proceeds and royalties go to</span>
          {h.payout ? <AddrLink address={h.payout} label={`${h.name} payout wallet`} /> : <span className="hint">Not available on this deployment.</span>}
          {h.payout && lc(h.payout) === lc(cfg.address!) && <span className="hint">Same wallet as the protocol payout address.</span>}
        </div>
      ))}
      {cfg.delay !== null && cfg.delay > 0 && (
        <p className="hint">A change waits {fmtDuration(cfg.delay)} behind a public timelock, so it shows here before it can take effect.</p>
      )}
      {cfg.pending ? (
        <Callout tone="gold" icon="clock">
          <div className="stack tight">
            <b>Pending change</b>
            <span className="tr-addr">
              New address: <AddrLink address={cfg.pending.address} label="Proposed payout address" />
            </span>
            {cfg.pending.readyAt > 0 && (
              <span>
                {cfg.pending.readyAt > now
                  ? `Can be executed from ${fmtDateTime(cfg.pending.readyAt)} (in ${fmtDuration(cfg.pending.readyAt - now)}).`
                  : `Executable since ${fmtDateTime(cfg.pending.readyAt)}; not executed yet.`}
              </span>
            )}
          </div>
        </Callout>
      ) : (
        <p className="hint ok">No change is pending.</p>
      )}
      {cfg.history.length > 0 && (
        <details className="tr-hist">
          <summary>History ({fmtInt(cfg.history.length)})</summary>
          <ul>
            {cfg.history.slice(0, 5).map((h, i) => (
              <li key={`${h.tx}-${i}`}>
                <span>{h.kind === "changed" ? "Set to" : h.kind === "proposed" ? "Proposed" : "Cancelled"}</span>
                <AccountRef address={h.to} />
                <TxLink hash={h.tx} when={ts.get(h.block)} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ house account summary

type HouseState = Loaded<HouseAccount>;

function HouseSummary({ house }: { house: HouseState }) {
  const { data, error, retry } = house;
  return (
    <Panel icon="vault" title={`House vault account · PQ #${HOUSE_ACCOUNT}`} id="tr-house-h">
      {error && !data ? (
        <SectionError what="the house account" error={error} retry={retry} />
      ) : (
        <div className="stack">
          <p className="hint">The house account earns no revenue. Floor buys count only purchases paid by its cosigner or the protocol payout wallet.</p>
          <div className="tr-stats">
            <Stat size="sm" label="NFTs held" value={data ? fmtInt(data.held.length) : <Skeleton w={40} h={20} />} />
            <Stat size="sm" label="Floor buys" value={data ? fmtInt(data.floorBuys.length) : <Skeleton w={40} h={20} />} />
            <Stat size="sm" label="Spent on floor buys" value={data ? eth(data.spent) : <Skeleton w={60} h={20} />} unit={data ? "ETH" : undefined} />
            <Stat size="sm" label="Withdrawn" value={data ? eth(data.withdrawn) : <Skeleton w={60} h={20} />} unit={data ? "ETH" : undefined} />
          </div>
          {data && (
            <div className="tr-kv">
              <span className="label">Cosigner wallet</span>
              <AddrLink address={data.cosigner} label="House account cosigner" />
              {data.balance > 0n && (
                <>
                  <span className="label">Balance in vault</span>
                  <span className="mono">{eth(data.balance, 6)} ETH</span>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ revenue

function Revenue({ cfg }: { cfg: Loaded<PayoutConfig> }) {
  const { data, error, retry } = useSection(readPayouts, "payouts");
  const [limit, setLimit] = useState(PAGE);
  const protocol = cfg.data?.address ?? null;
  return (
    <section className="tr-sec" aria-labelledby="tr-rev-h">
      <SectionHead id="tr-rev-h" title="Revenue paid out" />
      {cfg.error && !cfg.data ? (
        <SectionError what="the payout settings" error={cfg.error} retry={cfg.retry} />
      ) : error && !data ? (
        <SectionError what="payouts" error={error} retry={retry} />
      ) : !data || !cfg.data ? (
        <SkeletonRows rows={4} />
      ) : !cfg.data.supported ? (
        <Callout icon="info">This deployment predates direct payouts: its revenue was credited inside the vault, so there are no payouts to show.</Callout>
      ) : data.rows.length === 0 ? (
        <>
          <EmptyState compact title="No revenue paid out yet">
            Payouts appear here after the first paid mint or market sale.
          </EmptyState>
          <RevenueNotes data={data} />
        </>
      ) : (
        <>
          <RevenueTotals data={data} protocol={protocol} />
          <PayoutTable rows={data.rows.slice(0, limit)} protocol={protocol} />
          <MoreButton shown={limit} total={data.rows.length} onMore={() => setLimit((l) => l + PAGE)} />
          <RevenueNotes data={data} />
        </>
      )}
    </section>
  );
}

/** House mint proceeds or royalties that went somewhere other than the current protocol payout wallet. */
const offProtocol = (p: Payout, protocol: Address | null) =>
  !!protocol && (p.kind === PAY_MINT || p.kind === PAY_ROYALTY) && lc(p.to) !== lc(protocol);

function RevenueTotals({ data, protocol }: { data: PayoutSummary; protocol: Address | null }) {
  const off = data.rows.filter((p) => offProtocol(p, protocol));
  return (
    <div className="stack">
      <div className="tr-stats tr-rev">
        <Stat label="Total paid out" value={eth(data.total)} unit="ETH" sub={transfers(data.rows.length)} />
        {data.byKind.map((k) => (
          <Stat key={k.label} label={k.label} value={eth(k.total)} unit="ETH" sub={transfers(k.count)} />
        ))}
      </div>
      <div className="tr-kv">
        {data.byRecipient.map((t) => (
          <Fragment key={t.to}>
            <span className="label">
              {eth(t.total, 6)} ETH ({transfers(t.count)}) to
              {protocol && lc(t.to) === lc(protocol) ? " the protocol payout wallet" : ""}
            </span>
            <AddrLink address={t.to} label="Recipient" />
          </Fragment>
        ))}
      </div>
      {off.length > 0 && (
        <Callout tone="gold" icon="alert">
          {fmtInt(off.length)} house collection payout{off.length === 1 ? "" : "s"} went to a wallet other than the current protocol payout address
          ({eth(off.reduce((t, p) => t + p.amount, 0n), 6)} ETH). Check the recipients below.
        </Callout>
      )}
    </div>
  );
}

function RevenueNotes({ data }: { data: PayoutSummary }) {
  return (
    <p className="hint">
      Counted from the vault's Payout events. Mint proceeds and royalties of other creators' collections go to those creators' own wallets and are not
      included{data.creators.count > 0 ? ` (${eth(data.creators.total)} ETH in ${transfers(data.creators.count)} so far)` : ""}.
      {data.failed > 0 ? ` ${fmtInt(data.failed)} payout${data.failed === 1 ? " was" : "s were"} refused by the recipient and routed as the contract notes describe.` : ""}
    </p>
  );
}

function PayoutTable({ rows, protocol }: { rows: Payout[]; protocol: Address | null }) {
  const ts = useTimes(rows.map((r) => r.block));
  return (
    <Table lined compact caption="Payouts, newest first">
      <thead>
        <tr>
          <Th>Kind</Th>
          <Th num>Amount</Th>
          <Th hideM>To</Th>
          <Th num>Tx</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p, i) => (
          <tr key={`${p.tx}-${i}`}>
            <Td>
              <div className="stack tight">
                <span>
                  {p.label}
                  {offProtocol(p, protocol) && (
                    <span className="hint" title="Not the current protocol payout address">
                      {" "}
                      (other wallet)
                    </span>
                  )}
                </span>
                <span className="show-m mono faint">to {short(p.to)}</span>
              </div>
            </Td>
            <Td num className="mono">
              {eth(p.amount, 6)} ETH
            </Td>
            <Td hideM>
              <AccountRef address={p.to} />
            </Td>
            <Td num>
              <TxLink hash={p.tx} when={ts.get(p.block)} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

// ------------------------------------------------------------------ holdings

function useCols(house: HouseAccount | undefined): Map<string, Collection> {
  return house?.collections ?? new Map();
}

function Holdings({ house }: { house: HouseState }) {
  const { data, error, retry } = house;
  const cols = useCols(data);
  const [limit, setLimit] = useState(HELD_PAGE);
  return (
    <section className="tr-sec" aria-labelledby="tr-held-h">
      <SectionHead id="tr-held-h" title={`Held by PQ #${HOUSE_ACCOUNT}`} />
      <p className="hint">NFTs held by PQ #{HOUSE_ACCOUNT.toString()}: purchases, mints and transfers into it, by anyone.</p>
      {error && !data ? (
        <SectionError what="holdings" error={error} retry={retry} />
      ) : !data ? (
        <div className="grid-auto tr-cards">
          {Array.from({ length: 4 }, (_, i) => (
            <NftCardSkeleton key={i} />
          ))}
        </div>
      ) : data.held.length === 0 ? (
        <EmptyState compact title="Nothing held yet">
          NFTs held by PQ #{HOUSE_ACCOUNT.toString()} (purchases, mints and transfers into it) show up here.
        </EmptyState>
      ) : (
        <>
          <div className="grid-auto tr-cards">
            {data.held.slice(0, limit).map((h, i) => {
              const col = cols.get(lc(h.collection));
              return col ? <NftCard key={`${h.collection}-${h.tokenId}`} col={col} tokenId={h.tokenId} index={i < 12 ? i : undefined} /> : null;
            })}
          </div>
          <MoreButton shown={limit} total={data.held.length} onMore={() => setLimit((l) => l + HELD_PAGE)} />
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ floor buys

function FloorBuys({ house }: { house: HouseState }) {
  const { data, error, retry } = house;
  return (
    <section className="tr-sec" aria-labelledby="tr-buys-h">
      <SectionHead
        id="tr-buys-h"
        title="Floor buys"
        actions={data && data.floorBuys.length > 0 ? <span className="tr-total">{eth(data.spent)} ETH spent</span> : undefined}
      />
      {error && !data ? (
        <SectionError what="floor buys" error={error} retry={retry} />
      ) : !data ? (
        <SkeletonRows rows={3} />
      ) : data.floorBuys.length === 0 ? (
        <EmptyState compact title="No floor buys yet">
          Purchases into PQ #{HOUSE_ACCOUNT.toString()} paid by its cosigner wallet or the protocol payout wallet are listed here with their price.
        </EmptyState>
      ) : (
        <BuyTable rows={data.floorBuys} cols={data.collections} caption="Floor buys by the house account, newest first" />
      )}
    </section>
  );
}

/** Purchases into PQ #1 that other wallets paid for: shown, but not counted as house floor buys. */
function FromOthers({ house }: { house: HouseState }) {
  const { data } = house;
  if (!data || data.fromOthers.length === 0) return null;
  const total = data.fromOthers.reduce((t, b) => t + b.price, 0n);
  return (
    <section className="tr-sec" aria-labelledby="tr-others-h">
      <SectionHead id="tr-others-h" title="Bought into PQ #1 by others" actions={<span className="tr-total">{eth(total)} ETH</span>} />
      <p className="hint">
        Anyone can buy a listing into any vault account. These purchases were paid by other wallets, so they are not counted as floor buys above.
      </p>
      <BuyTable rows={data.fromOthers} cols={data.collections} caption="Purchases into the house account paid by other wallets, newest first" buyer />
    </section>
  );
}

function BuyTable({ rows: all, cols, caption, buyer }: { rows: FloorBuy[]; cols: Map<string, Collection>; caption: string; buyer?: boolean }) {
  const [limit, setLimit] = useState(PAGE);
  const rows = all.slice(0, limit);
  const ts = useTimes(rows.map((r) => r.block));
  return (
    <>
      <Table lined compact caption={caption}>
        <thead>
          <tr>
            <Th>Item</Th>
            <Th num>Price</Th>
            <Th hideM>{buyer ? "Paid by" : "Seller"}</Th>
            <Th num>Tx</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b, i) => {
            const col = cols.get(lc(b.collection));
            return (
              <tr key={`${b.tx}-${i}`}>
                <Td>
                  <a className="tr-item" href={`#${itemLink(b.collection, b.tokenId)}`}>
                    {col && (
                      <span className="tr-thumb px-frame">
                        <TokenImg col={col} id={b.tokenId} />
                      </span>
                    )}
                    <span className="truncate">
                      {col?.name ?? short(b.collection)} #{b.tokenId.toString()}
                    </span>
                  </a>
                </Td>
                <Td num className="mono">
                  {eth(b.price, 6)} ETH
                </Td>
                <Td hideM>{buyer ? <AccountRef address={b.buyer} /> : <AccountRef account={b.seller} />}</Td>
                <Td num>
                  <TxLink hash={b.tx} when={ts.get(b.block)} />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <MoreButton shown={limit} total={all.length} onMore={() => setLimit((l) => l + PAGE)} />
    </>
  );
}

// ------------------------------------------------------------------ withdrawals

function Withdrawals({ house }: { house: HouseState }) {
  const { data, error, retry } = house;
  const [limit, setLimit] = useState(PAGE);
  const rows = data?.withdrawals.slice(0, limit) ?? [];
  const ts = useTimes(rows.map((r) => r.block));
  return (
    <section className="tr-sec" aria-labelledby="tr-wd-h">
      <SectionHead id="tr-wd-h" title={`Withdrawals from PQ #${HOUSE_ACCOUNT}`} />
      {error && !data ? (
        <SectionError what="withdrawals" error={error} retry={retry} />
      ) : !data ? (
        <SkeletonRows rows={2} />
      ) : data.withdrawals.length === 0 ? (
        <p className="hint">No ETH has been withdrawn from the house account.</p>
      ) : (
        <>
          <Table lined compact caption="Withdrawals from the house account, newest first">
            <thead>
              <tr>
                <Th num>Amount</Th>
                <Th>To</Th>
                <Th num>Tx</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w, i) => (
                <tr key={`${w.tx}-${i}`}>
                  <Td num className="mono">
                    {eth(w.amount, 6)} ETH
                  </Td>
                  <Td>
                    <AccountRef address={w.to} />
                  </Td>
                  <Td num>
                    <TxLink hash={w.tx} when={ts.get(w.block)} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <MoreButton shown={limit} total={data.withdrawals.length} onMore={() => setLimit((l) => l + PAGE)} />
        </>
      )}
    </section>
  );
}
