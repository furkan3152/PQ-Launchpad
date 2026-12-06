import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { useApp } from "../state";
import { encodeAbiParameters } from "viem";
import { OpType } from "../lib/digest";
import { buy, execute, listListings, type ListingInfo } from "../lib/session";
import { PixelArt } from "./PixelArt";

export function Market() {
  const { chain, session, run, version } = useApp();
  const [items, setItems] = useState<ListingInfo[] | null>(null);

  useEffect(() => {
    if (chain) void listListings(chain).then(setItems).catch(() => setItems([]));
  }, [chain, version]);

  if (!chain) return null;
  return (
    <section className="panel">
      <h2>Market</h2>
      <p className="small muted">
        Bought NFTs land in your PQ account. The seller is paid into their PQ account, minus the platform fee and the
        creator royalty.
      </p>
      {items === null && <p>Loading…</p>}
      {items?.length === 0 && <p className="muted">Nothing listed right now.</p>}
      <div className="grid">
        {items?.map((l) => (
          <div className="card" key={l.id.toString()}>
            <PixelArt collection={l.collection} tokenId={l.tokenId} />
            <div className="meta">
              <h3>#{l.tokenId.toString()}</h3>
              <div className="small mono muted">{l.collection.slice(0, 10)}…</div>
              <div>{formatEther(l.price)} ETH</div>
              <div className="small muted">Seller account #{l.seller.toString()}</div>
              {session?.accountId === l.seller ? (
                <button
                  className="btn secondary"
                  onClick={() =>
                    run("Cancel listing", (step) =>
                      execute(chain, session.key, session.accountId, OpType.Cancel, encodeAbiParameters([{ type: "uint256" }], [l.id]), step),
                    )
                  }
                >
                  Cancel listing
                </button>
              ) : (
                <button
                  className="btn"
                  disabled={!session}
                  onClick={() => run("Buy", () => buy(chain, l.id, session!.accountId, l.price))}
                >
                  Buy into my vault
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
