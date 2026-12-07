import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Qelvin, type QelvinPose } from "./Qelvin";

export { Qelvin, Loading, Celebrate, QELVIN_POSES, type QelvinPose, type QelvinProps } from "./Qelvin";

/** Shimmering placeholder block. Use for any read that may take over 300ms; no spinners in content areas. */
export function Skeleton({
  w,
  h = 12,
  radius,
  circle,
  className,
  style,
}: {
  w?: number | string;
  h?: number | string;
  radius?: number | string;
  circle?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`sk ${circle ? "circle" : ""} ${className ?? ""}`}
      style={{ width: w ?? "100%", height: h, borderRadius: radius, ...style }}
      aria-hidden
    />
  );
}

/** Several text bars (default widths 60/40/70%). */
export function SkeletonText({ lines = 3, widths = ["60%", "40%", "70%"] }: { lines?: number; widths?: string[] }) {
  return (
    <span className="stack tight" aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} w={widths[i % widths.length]} />
      ))}
    </span>
  );
}

/** Placeholder table body: `rows` ghost rows (default 5). Render inside a container, not a <table>. */
export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="sk-rows" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          <Skeleton w={44} h={44} radius={10} />
          <Skeleton w="70%" />
          <Skeleton w="50%" />
          <Skeleton w="40%" />
        </div>
      ))}
    </div>
  );
}

/** Centered empty state: Qelvin (asleep by default), title, one line of help, one action. */
export function EmptyState({
  title,
  children,
  action,
  pose = "sleep",
  compact,
  as: Heading = "h3",
}: {
  title?: ReactNode;
  /** Heading level of the title: "h1" when the empty state is the whole page. */
  as?: "h1" | "h3";
  /** One line of help. */
  children?: ReactNode;
  action?: ReactNode;
  pose?: QelvinPose;
  compact?: boolean;
}) {
  return (
    <div className={`empty ${compact ? "compact" : ""}`}>
      <Qelvin pose={pose === "idle" ? "sleep" : pose} size={compact ? 80 : 120} />
      {title && <Heading className="empty-t">{title}</Heading>}
      {children && <p>{children}</p>}
      {action && <div className="actions">{action}</div>}
    </div>
  );
}

/** Pixel spinner (three blocks) for buttons and inline waits; content areas use <Loading/>. */
export function Spinner({ label }: { label?: string }) {
  return <span className="spinner" role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/**
 * Pixel progress bar: aurora fill with moving stripes (`ice` for non-mint progress). `value`/`max` are plain numbers
 * (convert bigints with Number()). `meta` renders a left/right line under the bar,
 * e.g. ["1,284 / 2,048 minted", "63%"].
 */
export function Progress({
  value,
  max = 100,
  variant = "default",
  label,
  meta,
  indeterminate,
}: {
  value: number;
  max?: number;
  variant?: "default" | "thin" | "pixel" | "ice";
  /** Accessible name, e.g. "Minted". */
  label?: string;
  meta?: [ReactNode, ReactNode?];
  indeterminate?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const bar = (
    <div
      className={`progress ${variant === "default" ? "" : variant} ${indeterminate ? "indeterminate" : ""}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={indeterminate ? undefined : max}
      aria-valuenow={indeterminate ? undefined : value}
    >
      {/* any value above zero fills at least one 4px pixel cell, so a fresh drop never looks empty */}
      <i style={{ ["--p" as string]: pct > 0 ? `max(4px, ${pct}%)` : "0%" } as CSSProperties} />
    </div>
  );
  if (!meta) return bar;
  return (
    <div className="progress-wrap">
      {bar}
      <div className="progress-meta">
        <span>{meta[0]}</span>
        {meta[1] !== undefined && <span>{meta[1]}</span>}
      </div>
    </div>
  );
}

/** Callout box (info / success / warning / danger / official). */
export function Callout({
  tone = "ice",
  icon = "info",
  children,
}: {
  tone?: "ice" | "aurora" | "feet" | "danger" | "gold";
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <div className={`callout ${tone === "ice" ? "" : tone}`} role={tone === "danger" ? "alert" : undefined}>
      <Icon name={icon} />
      <div>{children}</div>
    </div>
  );
}
