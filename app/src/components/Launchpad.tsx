import { useEffect, useState } from "react";
import { formatEther, parseEther } from "viem";
import { useApp } from "../state";
import { createCollection, listCollections, mint, type CollectionInfo } from "../lib/session";
import { PixelArt } from "./PixelArt";

export function Launchpad() {
  const { chain, session, run, version } = useApp();
  const [items, setItems] = useState<CollectionInfo[] | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});

  useEffect(() => {
    if (chain) void listCollections(chain).then(setItems).catch(() => setItems([]));
  }, [chain, version]);

  if (!chain) return null;
  const now = BigInt(Math.floor(Date.now() / 1000));

  return (
    <>
      <section className="panel">
        <h2>Launchpad</h2>
        <p className="small muted">
          Every mint goes straight into the buyer's PQ account. Mint revenue goes to the creator's PQ account.
        </p>
        {items === null && <p>Loading…</p>}
        {items?.length === 0 && <p className="muted">No collections yet.</p>}
        <div className="grid">
          {items?.map((col) => {
            const q = BigInt(qty[col.address] || "1");
            const open = now >= col.startTime && (col.endTime === 0n || now <= col.endTime);
            const soldOut = col.totalMinted >= col.maxSupply;
            return (
              <div className="card" key={col.address}>
                <PixelArt collection={col.address} tokenId={col.totalMinted + 1n} />
                <div className="meta">
                  <h3>{col.name}</h3>
                  <div className="small">
                    {formatEther(col.price)} ETH · {col.totalMinted.toString()}/{col.maxSupply.toString()} minted
                  </div>
                  <div className="small muted">
                    Creator #{col.creatorAccountId.toString()} · royalty {col.royaltyBps / 100}%
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={qty[col.address] ?? "1"}
                    onChange={(e) => setQty({ ...qty, [col.address]: e.target.value })}
                  />
                  <button
                    className="btn"
                    disabled={!session || !open || soldOut || q < 1n}
                    onClick={() => run("Mint", () => mint(chain, col.address, q, session!.accountId, col.price * q))}
                  >
                    {soldOut ? "Sold out" : !open ? "Closed" : `Mint ${q} into my vault`}
                  </button>
                  {!session && <div className="small muted">Unlock your PQ account to mint.</div>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {session && <CreateCollection />}
    </>
  );
}

function CreateCollection() {
  const { chain, session, run } = useApp();
  const [f, setF] = useState({ name: "", symbol: "", baseURI: "", maxSupply: "100", price: "0.01", maxPerWallet: "5", royalty: "5" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const royaltyBps = Math.round(Number(f.royalty) * 100);
  const valid = f.name && f.symbol && Number(f.maxSupply) > 0 && Number(f.maxPerWallet) > 0 && royaltyBps >= 0 && royaltyBps <= 1000;

  return (
    <section className="panel dark">
      <h2>Launch a collection</h2>
      <p className="small muted">
        Collections are immutable once created: no owner, no upgrades. Revenue and royalties go to PQ account #
        {session!.accountId.toString()}.
      </p>
      <div className="row">
        <label>Name<input value={f.name} onChange={set("name")} maxLength={64} /></label>
        <label>Symbol<input value={f.symbol} onChange={set("symbol")} maxLength={12} /></label>
      </div>
      <label>Metadata base URI (e.g. ipfs://CID/)<input value={f.baseURI} onChange={set("baseURI")} /></label>
      <div className="row">
        <label>Max supply<input type="number" value={f.maxSupply} onChange={set("maxSupply")} /></label>
        <label>Price (ETH)<input value={f.price} onChange={set("price")} /></label>
        <label>Max per wallet<input type="number" value={f.maxPerWallet} onChange={set("maxPerWallet")} /></label>
        <label>Royalty % (max 10)<input value={f.royalty} onChange={set("royalty")} /></label>
      </div>
      <button
        className="btn purple"
        disabled={!valid}
        onClick={() =>
          run("Create collection", () =>
            createCollection(chain!, {
              name: f.name,
              symbol: f.symbol,
              baseURI: f.baseURI,
              maxSupply: BigInt(f.maxSupply),
              price: parseEther(f.price || "0"),
              maxPerWallet: BigInt(f.maxPerWallet),
              startTime: 0n,
              endTime: 0n,
              royaltyBps,
              creatorAccountId: session!.accountId,
            }),
          )
        }
      >
        Create collection
      </button>
    </section>
  );
}
