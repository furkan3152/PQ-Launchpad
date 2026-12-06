import type { Activity, Collection } from "../lib/market";
import { Empty, Link, TokenImg, colLink, eth } from "./ui";

const LABEL: Record<Activity["kind"], string> = {
  mint: "Mint",
  list: "List",
  sale: "Sale",
  transfer: "Transfer",
  unvault: "Unvault",
};

/** Event feed; `cols` maps lower-case collection address to its data for thumbnails. */
export function ActivityTable({ acts, cols, limit = 100 }: { acts: Activity[]; cols: Map<string, Collection>; limit?: number }) {
  if (!acts.length) return <Empty>No activity yet.</Empty>;
  return (
    <div className="table activity">
      <div className="tr th">
        <span>Event</span>
        <span>Item</span>
        <span>Price</span>
        <span className="hide-s">From</span>
        <span className="hide-s">To</span>
        <span className="hide-s">Block</span>
      </div>
      {acts.slice(0, limit).map((a, i) => {
        const col = cols.get(a.collection.toLowerCase());
        const id = a.kind === "mint" ? a.first : a.tokenId;
        const item =
          a.kind === "mint" && a.quantity > 1n ? `#${a.first}-${a.first + a.quantity - 1n}` : `#${id.toString()}`;
        const from = a.kind === "sale" ? `#${a.seller}` : a.kind === "transfer" ? `#${a.from}` : a.kind === "mint" ? "mint" : a.kind === "list" ? `#${a.account}` : `#${a.account}`;
        const to = a.kind === "unvault" ? `${a.to.slice(0, 6)}… (wallet)` : a.kind === "list" ? "-" : `#${a.account}`;
        return (
          <div className="tr" key={`${a.tx}-${i}`}>
            <span className={`ev ${a.kind}`}>{LABEL[a.kind]}</span>
            <span className="name">
              {col && (
                <span className="thumb">
                  <TokenImg col={col} id={id} />
                </span>
              )}
              {col ? <Link to={`${colLink(col.address)}/${id}`}>{`${col.name} ${item}`}</Link> : item}
            </span>
            <span>{a.kind === "sale" || a.kind === "list" ? `${eth(a.price)} ETH` : "-"}</span>
            <span className="hide-s muted">{from}</span>
            <span className="hide-s muted">{to}</span>
            <span className="hide-s muted">{a.block.toString()}</span>
          </div>
        );
      })}
    </div>
  );
}
