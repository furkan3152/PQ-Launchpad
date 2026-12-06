import { useState } from "react";
import { useApp } from "../state";
import { activeListings, activity, listCollections, mintState, statsFor, type Collection } from "../lib/market";
import { CollectionImg, Empty, Frost, Link, Stat, StatusPill, colLink, eth, useLoad } from "../components/ui";

export function Explore({ query }: { query: string }) {
  const { reader, readerError, version } = useApp();
  const { data, error } = useLoad(
    () =>
      reader
        ? (async () => {
            const [cols, acts] = await Promise.all([listCollections(reader), activity(reader)]);
            const listings = await activeListings(reader, acts);
            return { cols, acts, listings };
          })()
        : null,
    [reader, version],
  );
  const [sort, setSort] = useState<"volume" | "new">("volume");

  if (readerError && !reader) return <Empty>{readerError}</Empty>;
  if (error) return <Empty>Could not reach the chain: {error}</Empty>;

  const cols = data?.cols ?? [];
  const q = query.trim().toLowerCase();
  const shown = cols.filter((c) => !q || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q));
  const stats = new Map(shown.map((c) => [c.address, statsFor(c.address, data!.acts, data!.listings)]));
  const ranked = [...shown]
    .filter((c) => c.sealed)
    .sort((a, b) =>
      sort === "new" ? cols.indexOf(b) - cols.indexOf(a) : Number(stats.get(b.address)!.volume - stats.get(a.address)!.volume) || Number(b.totalMinted - a.totalMinted),
    );
  const featured = cols[0];
  const live = shown.filter((c) => mintState(c) === "live");

  return (
    <>
      <section className="hero">
        <div className="hero-art" />
        {featured ? <Featured col={featured} /> : <div className="hero-card"><Frost /></div>}
      </section>

      {live.length > 0 && (
        <section className="block">
          <div className="block-head">
            <h2>Minting now</h2>
          </div>
          <div className="rail">
            {live.map((c) => (
              <MintCard key={c.address} col={c} />
            ))}
          </div>
        </section>
      )}

      <section className="block">
        <div className="block-head">
          <h2>Collections</h2>
          <div className="seg">
            <button className={sort === "volume" ? "on" : ""} onClick={() => setSort("volume")}>Top</button>
            <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}>New</button>
          </div>
        </div>
        {!data && <div className="table"><Frost /></div>}
        {data && ranked.length === 0 && <Empty>No collections{q ? ` matching "${query}"` : " yet"}.</Empty>}
        {data && ranked.length > 0 && (
          <div className="table">
            <div className="tr th">
              <span>#</span>
              <span>Collection</span>
              <span>Floor</span>
              <span>Volume</span>
              <span className="hide-s">Sales</span>
              <span className="hide-s">Minted</span>
            </div>
            {ranked.map((c, i) => {
              const s = stats.get(c.address)!;
              return (
                <Link key={c.address} to={colLink(c.address)} className="tr">
                  <span className="muted">{i + 1}</span>
                  <span className="name">
                    <span className="thumb"><CollectionImg col={c} /></span>
                    {c.name}
                  </span>
                  <span>{s.floor === null ? "-" : `${eth(s.floor)} ETH`}</span>
                  <span>{eth(s.volume)} ETH</span>
                  <span className="hide-s">{s.sales}</span>
                  <span className="hide-s">
                    {c.totalMinted.toString()}/{c.maxSupply.toString()}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

function Featured({ col }: { col: Collection }) {
  const pct = Number((col.totalMinted * 1000n) / (col.maxSupply || 1n)) / 10;
  return (
    <div className="hero-card">
      <div className="hero-avatar">
        <CollectionImg col={col} />
      </div>
      <div className="hero-body">
        <StatusPill state={mintState(col)} />
        <h1>{col.name}</h1>
        <div className="row-stats">
          <Stat label="mint" value={`${eth(col.price)} ETH`} />
          <Stat label="minted" value={`${col.totalMinted}/${col.maxSupply}`} />
        </div>
        <div className="meter">
          <div style={{ width: `${pct}%` }} />
        </div>
        <div className="actions">
          <Link to={colLink(col.address)} className="btn">View collection</Link>
          <Link to="/create" className="btn secondary">Launch your drop</Link>
        </div>
      </div>
    </div>
  );
}

function MintCard({ col }: { col: Collection }) {
  const pct = Number((col.totalMinted * 1000n) / (col.maxSupply || 1n)) / 10;
  return (
    <Link to={colLink(col.address)} className="mint-card">
      <CollectionImg col={col} />
      <div className="mint-meta">
        <div className="title">{col.name}</div>
        <div className="small muted">
          {eth(col.price)} ETH · {col.totalMinted.toString()}/{col.maxSupply.toString()}
        </div>
        <div className="meter thin">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>
    </Link>
  );
}
