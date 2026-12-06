import type { ReactNode } from "react";
import { Icon, Seal, type IconName } from "./Icon";

/** `violet` is the older name of `gold` (house / official / admin tone). */
export type BadgeTone = "neutral" | "live" | "soon" | "ice" | "violet" | "gold" | "danger" | "pq";

/** 20px pixel-framed tag in Silkscreen. `live` has a blinking pixel; `pq` is the vault status badge. */
export function Badge({ tone = "neutral", icon, children, title }: { tone?: BadgeTone; icon?: IconName; children: ReactNode; title?: string }) {
  return (
    <span className={`badge ${tone === "neutral" ? "" : tone}`} title={title}>
      {icon ? <Icon name={icon} /> : tone === "pq" ? <Icon name="shield" /> : null}
      {children}
    </span>
  );
}

/**
 * The house-collection badge: gold pixel seal + Silkscreen "Official" + stepped glint.
 * Show it only when `collection.official` (read from the factory) is true.
 * `compact` renders the seal alone (tables, item page).
 */
export function OfficialBadge({ compact, size }: { compact?: boolean; size?: "sm" | "md" | "lg" }) {
  if (compact) return <Seal kind="official" size={size} />;
  return (
    <span className="official" aria-label="Official collection">
      <Seal kind="official" size="sm" label="" />
      <span aria-hidden>Official</span>
    </span>
  );
}

/** Rarity rank chip ("Rank 77"); gold for the top 10. */
export function RankChip({ rank, top }: { rank: number; top?: boolean }) {
  const isTop = top ?? rank <= 10;
  return (
    <span className={`rank ${isTop ? "top" : ""}`} aria-label={`Rarity rank ${rank}`}>
      Rank {rank}
    </span>
  );
}

/**
 * Chip. With `onRemove` it is a removable filter chip ("Trait  Value  x");
 * with `onClick` it is a toggle chip (`active` sets aria-pressed).
 */
export function Chip({
  label,
  value,
  onRemove,
  onClick,
  active,
}: {
  label?: ReactNode;
  value: ReactNode;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
}) {
  if (onClick) {
    return (
      <button type="button" className="chip" aria-pressed={!!active} onClick={onClick}>
        {label && <b>{label}</b>}
        {value}
      </button>
    );
  }
  return (
    <span className="chip">
      {label && <b>{label}</b>}
      {value}
      {onRemove && (
        <button type="button" className="x" onClick={onRemove} aria-label={`Remove ${typeof label === "string" ? label + " " : ""}${typeof value === "string" ? value : "filter"}`}>
          <Icon name="x" size="sm" />
        </button>
      )}
    </span>
  );
}

/** Pixel section kicker led by a pixel diamond. `violet` is the older name of `gold`. */
export function Kicker({ tone = "ice", children }: { tone?: "ice" | "violet" | "gold" | "aurora" | "feet"; children: ReactNode }) {
  return <span className={`kicker ${tone === "ice" ? "" : tone}`}>{children}</span>;
}

/** Mint state pill for a collection (see market.mintState). */
export function StatusPill({ state }: { state: "setup" | "soldout" | "soon" | "ended" | "live" }) {
  const map = {
    setup: ["neutral", "In setup"],
    soldout: ["ice", "Minted out"],
    soon: ["soon", "Upcoming"],
    ended: ["neutral", "Ended"],
    live: ["live", "Minting now"],
  } as const;
  const [tone, text] = map[state];
  return <Badge tone={tone}>{text}</Badge>;
}
