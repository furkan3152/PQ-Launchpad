import type { ReactNode } from "react";
import type { Address } from "viem";
import type { Collection } from "../lib/market";
import { RankChip } from "./Badge";
import { Skeleton } from "./Feedback";
import { Icon, Seal } from "./Icon";
import { riseStyle } from "./motion";
import { CollectionImg, TokenImg, eth, ethExact, itemLink } from "./core";

export interface NftCardProps {
  col: Collection;
  tokenId: bigint;
  /** Active listing price. `null` shows "Not listed"; omit to hide the price row. */
  price?: bigint | null;
  /** Last sale price from vault events; omit or null to hide. */
  lastSale?: bigint | null;
  /** Rarity rank (computed from on-chain trait weights); omit to hide. */
  rank?: number | null;
  /** Card link target; defaults to the item page. */
  href?: string;
  /**
   * Quick action bar content (slides up on hover / focus). Put <button>s or <a>s here;
   * add className="secondary" to a button for the dark variant. Overrides onBuy.
   */
  action?: ReactNode;
  /** Shortcut: renders a "Buy now" quick action when the item is listed. */
  onBuy?: () => void;
  buyDisabled?: boolean;
  selected?: boolean;
  /** Shows a thin progress bar over the media (tx pending for this item). */
  pending?: boolean;
  /** Entrance stagger index for the `rise` animation; omit for no animation. */
  index?: number;
  /** Extra overlay in the media's top-right corner (e.g. "In vault" badge). */
  corner?: ReactNode;
}

/** NFT card: square art, name + rank, price or "Not listed", last sale, quick action. */
export function NftCard({ col, tokenId, price, lastSale, rank, href, action, onBuy, buyDisabled, selected, pending, index, corner }: NftCardProps) {
  const name = `${col.name} #${tokenId}`;
  const quick =
    action ??
    (onBuy && price ? (
      <button type="button" onClick={onBuy} disabled={buyDisabled} aria-label={`Buy ${name} for ${ethExact(price)} ETH`}>
        Buy now
      </button>
    ) : null);
  return (
    <article
      className={`card ${selected ? "selected" : ""} ${index !== undefined ? "rise" : ""}`}
      style={index !== undefined ? riseStyle(index) : undefined}
      aria-busy={pending || undefined}
    >
      <a className="card-link" href={`#${href ?? itemLink(col.address, tokenId)}`}>
        <div className="media">
          <TokenImg col={col} id={tokenId} />
          {corner && <div className="corner">{corner}</div>}
          {pending && (
            <div className="pending-bar">
              <div className="progress thin indeterminate" aria-label="Transaction pending">
                <i />
              </div>
            </div>
          )}
        </div>
        <div className="meta">
          <div className="nm">
            <span>{name}</span>
            {rank ? <RankChip rank={rank} /> : null}
          </div>
          {price !== undefined &&
            (price === null ? (
              <div className="pr na">Not listed</div>
            ) : (
              <div className="pr">
                {ethExact(price)}
                <small>ETH</small>
              </div>
            ))}
          {lastSale ? <div className="ls">Last sale {eth(lastSale)} ETH</div> : null}
        </div>
      </a>
      {quick && <div className="qb">{quick}</div>}
    </article>
  );
}

/** Loading placeholder with the card's shape: media block + 3 bars. */
export function NftCardSkeleton({ index }: { index?: number }) {
  return (
    <div className={`card skel ${index !== undefined ? "rise" : ""}`} style={index !== undefined ? riseStyle(index) : undefined} aria-hidden>
      <div className="media">
        <Skeleton h="100%" />
      </div>
      <div className="meta stack tight">
        <Skeleton w="60%" />
        <Skeleton w="40%" />
        <Skeleton w="70%" h={10} />
      </div>
    </div>
  );
}

/** Collection avatar (on-chain preview image) in a rounded frame. */
export function CollectionAvatar({ col, size = 44, round, large }: { col: Collection; size?: number; round?: boolean; large?: boolean }) {
  return (
    <span className={`cavatar ${round ? "round" : ""} ${large ? "lg" : ""}`} style={{ ["--size" as string]: `${size}px` }}>
      <CollectionImg col={col} />
    </span>
  );
}

/**
 * Collection name followed by the Official seal when the factory marks it official.
 * `link` wraps it in a link to the collection page.
 */
export function CollectionName({ col, link, sealSize }: { col: Pick<Collection, "name" | "official" | "address">; link?: boolean; sealSize?: "sm" | "md" | "lg" }) {
  const inner = (
    <>
      <span className="truncate">{col.name}</span>
      {col.official && <Seal kind="official" size={sealSize} />}
    </>
  );
  return link ? (
    <a className="cname" href={`#/c/${col.address}`}>
      {inner}
    </a>
  ) : (
    <span className="cname">
      {inner}
    </span>
  );
}

/** Small icon + address link used in tables for vault accounts / wallets. */
export function AccountRef({ account, address }: { account?: bigint; address?: Address }) {
  return (
    <span className="row tight faint">
      <Icon name={account !== undefined ? "vault" : "wallet"} size="sm" />
      <span className="mono">{account !== undefined ? `#${account}` : address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "—"}</span>
    </span>
  );
}
