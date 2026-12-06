import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { useApp } from "../state";
import {
  activeListings,
  activity,
  chance,
  fmtPct,
  mintState,
  pool,
  readCollection,
  statsFor,
  tokenTraits,
  traitSchema,
  type CategoryDef,
  type Collection,
  type Listing,
} from "../lib/market";
import { buy, mint } from "../lib/session";
import { CollectionImg, Empty, Frost, Link, Stat, StatusPill, TokenImg, colLink, eth, useLoad } from "../components/ui";
import { ActivityTable } from "../components/ActivityTable";

const PAGE = 48;

export function CollectionPage({ address, tab }: { address: Address; tab: "items" | "activity" }) {
  const { reader, version } = useApp();
  const { data, error } = useLoad(
    () =>
      reader
        ? (async () => {
            const col = await readCollection(reader, address);
            const [schema, acts] = await Promise.all([traitSchema(reader, col), activity(reader)]);
            const listings = await activeListings(reader, acts);
            return { col, schema, acts, listings };
          })()
        : null,
    [reader, address, version],
  );
  if (error) return <Empty>This is not a Qwaddle collection, or the chain cannot be reached.</Empty>;
  if (!data) return <div className="block"><Frost /></div>;
  const { col, schema, acts, listings } = data;
  const mine = listings.filter((l) => l.collection.toLowerCase() === address.toLowerCase());
  const stats = statsFor(address, acts, listings);
  const colActs = acts.filter((a) => a.collection.toLowerCase() === address.toLowerCase());

  return (
    <>
      <Banner col={col} />
      <section className="col-head">
        <div className="col-avatar">
          <CollectionImg col={col} />
        </div>
        <div className="col-title">
          <h1>{col.name}</h1>
          <div className="small muted">
            By PQ account #{col.creatorAccountId.toString()} · {col.symbol} ·{" "}
            {col.onchainTraits ? "fully on-chain art" : "hosted metadata"} · royalty {col.royaltyBps / 100}%
          </div>
          {col.description && <p className="desc">{col.description}</p>}
        </div>
        <div className="row-stats">
          <Stat label="floor" value={stats.floor === null ? "-" : `${eth(stats.floor)} ETH`} />
          <Stat label="volume" value={`${eth(stats.volume)} ETH`} />
          <Stat label="items" value={col.totalMinted.toString()} />
          <Stat label="listed" value={col.totalMinted ? fmtPct((stats.listed / Number(col.totalMinted)) * 100) : "0%"} />
        </div>
      </section>

      <MintBox col={col} />

      <nav className="subtabs">
        <Link to={colLink(address)} className={tab === "items" ? "on" : ""}>Items</Link>
        <Link to={`${colLink(address)}/activity`} className={tab === "activity" ? "on" : ""}>Activity</Link>
      </nav>
      {tab === "items" ? (
        <Items col={col} schema={schema} listings={mine} />
      ) : (
        <section className="block">
          <ActivityTable acts={colActs} cols={new Map([[address.toLowerCase(), col]])} />
        </section>
      )}
    </>
  );
}

/** Mosaic of the first tokens behind a dark gradient; works for any collection. */
function Banner({ col }: { col: Collection }) {
  const minted = Number(col.totalMinted);
  const ids = minted ? Array.from({ length: 12 }, (_, i) => BigInt((i % Math.min(minted, 12)) + 1)) : [];
  return (
    <div className="col-banner">
      <div className="mosaic">
        {ids.length ? ids.map((id, i) => <TokenImg key={i} col={col} id={id} />) : Array.from({ length: 12 }, (_, i) => <CollectionImg key={i} col={col} />)}
      </div>
    </div>
  );
}

function MintBox({ col }: { col: Collection }) {
  const { chain, session, run, connectWallet } = useApp();
  const [qty, setQty] = useState(1);
  const state = mintState(col);
  const left = col.maxSupply - col.totalMinted;
  const max = Number(left < 20n ? left : 20n);
  const q = Math.max(1, Math.min(qty, max || 1));
  const pct = Number((col.totalMinted * 1000n) / (col.maxSupply || 1n)) / 10;
  const when = (t: bigint) => new Date(Number(t) * 1000).toLocaleString();

  return (
    <section className="mintbox">
      <div>
        <StatusPill state={state} />
        <div className="price">
          {eth(col.price)} <small>ETH</small>
        </div>
        <div className="small muted">
          {state === "soon" && `Opens ${when(col.startTime)}`}
          {state === "live" && col.endTime !== 0n && `Closes ${when(col.endTime)}`}
          {state === "setup" && "The creator is still uploading traits."}
          {state !== "soon" && state !== "setup" && ` · max ${col.maxPerWallet.toString()} per wallet`}
        </div>
      </div>
      <div className="mint-progress">
        <div className="small">
          {col.totalMinted.toString()} / {col.maxSupply.toString()} minted
        </div>
        <div className="meter">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>
      {state === "live" && (
        <div className="mint-actions">
          <div className="stepper">
            <button onClick={() => setQty(Math.max(1, q - 1))} aria-label="less">-</button>
            <span>{q}</span>
            <button onClick={() => setQty(Math.min(max, q + 1))} aria-label="more">+</button>
          </div>
          {!chain ? (
            <button className="btn" onClick={connectWallet}>Connect to mint</button>
          ) : !session ? (
            <Link to="/me" className="btn">Unlock PQ vault to mint</Link>
          ) : (
            <button
              className="btn"
              onClick={() => run(`Mint ${q}`, () => mint(chain, col.address, BigInt(q), session.accountId, col.price * BigInt(q)))}
            >
              Mint {q} · {eth(col.price * BigInt(q))} ETH
            </button>
          )}
        </div>
      )}
    </section>
  );
}

type Sort = "id" | "price-asc" | "price-desc" | "rarity";

function Items({ col, schema, listings }: { col: Collection; schema: CategoryDef[]; listings: Listing[] }) {
  const { reader, chain, session, run } = useApp();
  const ids = useMemo(() => Array.from({ length: Number(col.totalMinted) }, (_, i) => BigInt(i + 1)), [col.totalMinted]);
  const [traits, setTraits] = useState<Map<bigint, number[]>>(new Map());
  const [filter, setFilter] = useState<Record<number, Set<number>>>({});
  const [buyNow, setBuyNow] = useState(false);
  const [sort, setSort] = useState<Sort>("id");
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!reader || !col.onchainTraits) return;
    let live = true;
    const acc = new Map<bigint, number[]>();
    void pool(ids, 12, async (id, i) => {
      const t = await tokenTraits(reader, col.address, id);
      acc.set(id, t);
      if (live && (i % 64 === 63 || i === ids.length - 1)) setTraits(new Map(acc));
    });
    return () => {
      live = false;
    };
  }, [reader, col.address, col.onchainTraits, ids]);

  const priceOf = new Map(listings.map((l) => [l.tokenId, l]));
  const counts = schema.map((c) => c.traits.map(() => 0));
  for (const t of traits.values()) t.forEach((v, ci) => counts[ci] && counts[ci]![v]!++);
  const score = (id: bigint) => {
    const t = traits.get(id);
    return t ? t.reduce((s, v, ci) => s - Math.log(Math.max(1e-9, chance(schema[ci]!, v) / 100)), 0) : 0;
  };
  const active = Object.entries(filter).filter(([, s]) => s.size);
  const shown = ids
    .filter((id) => !buyNow || priceOf.has(id))
    .filter((id) => !search || id.toString() === search.replace("#", ""))
    .filter((id) => {
      if (!active.length) return true;
      const t = traits.get(id);
      return !!t && active.every(([ci, s]) => s.has(t[Number(ci)]!));
    })
    .sort((a, b) => {
      if (sort === "id") return Number(a - b);
      if (sort === "rarity") return score(b) - score(a);
      const pa = priceOf.get(a)?.price;
      const pb = priceOf.get(b)?.price;
      if (pa === undefined) return 1;
      if (pb === undefined) return -1;
      return sort === "price-asc" ? Number(pa - pb) : Number(pb - pa);
    });

  const toggle = (ci: number, ti: number) => {
    const s = new Set(filter[ci] ?? []);
    if (s.has(ti)) s.delete(ti);
    else s.add(ti);
    setFilter({ ...filter, [ci]: s });
    setLimit(PAGE);
  };

  return (
    <section className="items">
      <aside className="filters">
        <div className="filter-group">
          <label className="check">
            <input type="checkbox" checked={buyNow} onChange={(e) => setBuyNow(e.target.checked)} />
            Buy now only
          </label>
        </div>
        {schema.length > 0 && (
          <div className="filter-group">
            <div className="h small-h">Traits</div>
            {traits.size < ids.length && <div className="small muted">Reading traits {traits.size}/{ids.length}…</div>}
            {schema.map((cat, ci) => (
              <div key={cat.name} className="acc">
                <button className="acc-head" onClick={() => setOpen(open === ci ? null : ci)}>
                  <span>{cat.name}</span>
                  <span className="muted">{filter[ci]?.size ? `${filter[ci]!.size} ·` : ""} {cat.traits.length}</span>
                </button>
                {open === ci && (
                  <div className="acc-body">
                    {cat.traits.map((t, ti) => (
                      <label key={t.name} className="check">
                        <input type="checkbox" checked={!!filter[ci]?.has(ti)} onChange={() => toggle(ci, ti)} />
                        <span className="grow">{t.name}</span>
                        <span className="muted">{counts[ci]![ti]}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </aside>
      <div className="items-main">
        <div className="toolbar">
          <input className="search" placeholder="Token #" value={search} onChange={(e) => setSearch(e.target.value.replace(/[^\d#]/g, ""))} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="id">Token ID</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
            {schema.length > 0 && <option value="rarity">Rarest first</option>}
          </select>
          <span className="small muted">{shown.length} items</span>
        </div>
        {active.length > 0 && (
          <div className="chips">
            {active.flatMap(([ci, s]) =>
              [...s].map((ti) => (
                <button key={`${ci}-${ti}`} className="chip" onClick={() => toggle(Number(ci), ti)}>
                  {schema[Number(ci)]!.name}: {schema[Number(ci)]!.traits[ti]!.name} ✕
                </button>
              )),
            )}
            <button className="chip clear" onClick={() => setFilter({})}>Clear all</button>
          </div>
        )}
        {ids.length === 0 && <Empty>Nothing minted yet. Be the first.</Empty>}
        <div className="nft-grid">
          {shown.slice(0, limit).map((id) => {
            const l = priceOf.get(id);
            const mineListing = l && session?.accountId === l.seller;
            return (
              <div key={id.toString()} className="nft">
                <Link to={`${colLink(col.address)}/${id}`}>
                  <TokenImg col={col} id={id} />
                </Link>
                <div className="nft-meta">
                  <div className="title">
                    {col.name} #{id.toString()}
                  </div>
                  <div className="small">{l ? `${eth(l.price)} ETH` : <span className="muted">Not listed</span>}</div>
                </div>
                {l && !mineListing && (
                  <button
                    className="nft-buy"
                    disabled={!chain || !session}
                    title={!session ? "Unlock your PQ vault to buy" : undefined}
                    onClick={() => run(`Buy #${id}`, () => buy(chain!, l.id, session!.accountId, l.price))}
                  >
                    Buy now
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {shown.length > limit && (
          <div className="center">
            <button className="btn secondary" onClick={() => setLimit(limit + PAGE)}>Show more</button>
          </div>
        )}
      </div>
    </section>
  );
}

