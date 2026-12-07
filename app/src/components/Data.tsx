import { useRef, useState, type KeyboardEvent, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import { useTicker } from "./motion";

// ---------------------------------------------------------------- numbers

/** Animated number (ticker). Renders the final value at once under reduced motion. */
export function Ticker({ value, format = (n) => Math.round(n).toLocaleString("en-US") }: { value: number; format?: (n: number) => string }) {
  const shown = useTicker(value);
  return (
    <span className="num">
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden>{format(shown)}</span>
    </span>
  );
}

/**
 * Stat: value (Pixelify 24/700) with an optional unit, key label below.
 * A plain string/number value settles in with a short stepped tick when it changes.
 * Pass "—" as value when the number cannot be computed honestly.
 */
export function Stat({ label, value, unit, sub, size }: { label: ReactNode; value: ReactNode; unit?: ReactNode; sub?: ReactNode; size?: "sm" | "md" }) {
  return (
    <div className={`stat ${size === "sm" ? "sm" : ""}`}>
      <div className="v">
        {typeof value === "string" || typeof value === "number" ? (
          <span key={String(value)} className="tick">
            {value}
          </span>
        ) : (
          value
        )}
        {unit && <small>{unit}</small>}
      </div>
      <div className="k">{label}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

/** Signed percentage change, coloured and with an explicit +/− sign. null renders "—". */
export function Change({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return <span className="change flat">—</span>;
  const cls = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return <span className={`change ${cls}`}>{`${sign}${Math.abs(pct).toFixed(1)}%`}</span>;
}

/**
 * SVG sparkline from real values (e.g. daily sale totals derived from vault events).
 * Fewer than two points renders "—". Colour follows the trend unless `tone` is set.
 */
export function Sparkline({
  values,
  width = 96,
  height = 28,
  tone,
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  tone?: "up" | "down" | "flat";
  label?: string;
}) {
  if (values.length < 2) return <span className="change flat">—</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 1.5;
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * width,
    max === min ? height / 2 : pad + (1 - (v - min) / span) * (height - pad * 2),
  ]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x!.toFixed(1)} ${y!.toFixed(1)}`).join(" ");
  const first = values[0]!;
  const last = values[values.length - 1]!;
  const t = tone ?? (last > first ? "up" : last < first ? "down" : "flat");
  return (
    <svg className={`sparkline change ${t}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? "Trend"}>
      <path className="area" d={`${line} L${width} ${height} L0 ${height} Z`} />
      <path d={line} />
    </svg>
  );
}

// ---------------------------------------------------------------- tabs & segmented

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  count?: ReactNode;
  /** Hash route; when set the tab is a link (router-driven tabs). */
  href?: string;
}

/**
 * Underline tabs. With `href` on items they render as links with aria-current
 * (route tabs); otherwise as a tablist with arrow-key navigation calling onChange.
 * For tablist mode give each panel id `${idPrefix}-panel-${id}` and role="tabpanel".
 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix = "tabs",
}: {
  items: TabItem<T>[];
  value: T;
  onChange?: (id: T) => void;
  label: string;
  idPrefix?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const routed = items.every((i) => i.href);
  if (routed) {
    return (
      <nav className="tabs" aria-label={label}>
        {items.map((it) => (
          <a key={it.id} className="tab" href={`#${it.href}`} aria-current={it.id === value ? "page" : undefined}>
            {it.label}
            {it.count !== undefined && (
              <>
                <span className="sr-only">, </span>
                <span className="c">{it.count}</span>
              </>
            )}
          </a>
        ))}
      </nav>
    );
  }
  const onKey = (e: KeyboardEvent) => {
    const i = items.findIndex((t) => t.id === value);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % items.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = items.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onChange?.(items[n]!.id);
    ref.current?.querySelectorAll<HTMLElement>('[role="tab"]')[n]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={ref} onKeyDown={onKey}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          className="tab"
          id={`${idPrefix}-tab-${it.id}`}
          aria-controls={`${idPrefix}-panel-${it.id}`}
          aria-selected={it.id === value}
          tabIndex={it.id === value ? 0 : -1}
          onClick={() => onChange?.(it.id)}
        >
          {it.label}
          {it.count !== undefined && (
            <>
              <span className="sr-only">, </span>
              <span className="c">{it.count}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

/** Segmented control (radio group): Trending/Top, time range, grid density. */
export function Seg<T extends string>({
  options,
  value,
  onChange,
  label,
  size,
}: {
  options: { value: T; label?: ReactNode; icon?: IconName; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const iconsOnly = options.every((o) => o.icon && !o.label);
  const onKey = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value);
    let n = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % options.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + options.length) % options.length;
    if (n < 0) return;
    e.preventDefault();
    onChange(options[n]!.value);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[n]?.focus();
  };
  return (
    <div ref={ref} className={`seg ${iconsOnly ? "icons" : ""} ${size === "sm" ? "sm" : ""}`} role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.label ? undefined : o.title}
          title={o.title}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- tables

/**
 * Data table: scrolls inside its own container. `lined` adds hairlines (activity).
 * Use <Th num>/<Td num> for right-aligned numeric columns and `hideM` for low-priority mobile columns.
 */
export function Table({ children, lined, compact, caption, className }: { children: ReactNode; lined?: boolean; compact?: boolean; caption?: string; className?: string }) {
  return (
    <div className="tbl-wrap">
      <table className={["tbl", lined ? "lined" : "", compact ? "compact" : "", className ?? ""].filter(Boolean).join(" ")}>
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

type Align = { num?: boolean; hideM?: boolean; hideT?: boolean };
const alignCls = ({ num, hideM, hideT }: Align, extra?: string) =>
  [num ? "r" : "l", hideM ? "hide-m" : "", hideT ? "hide-t" : "", extra ?? ""].filter(Boolean).join(" ");

export function Th({ num, hideM, hideT, className, ...rest }: Align & ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={alignCls({ num, hideM, hideT }, className)} {...rest} />;
}

export function Td({ num, hideM, hideT, className, ...rest }: Align & TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={alignCls({ num, hideM, hideT }, className)} {...rest} />;
}

// ---------------------------------------------------------------- misc

/** Section header: optional pixel kicker, title, actions on the right. */
export function SectionHead({ kicker, title, actions, id }: { kicker?: ReactNode; title: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <div className="section-head">
      <div className="ttl">
        {kicker}
        <h2 className="h-md" id={id}>
          {title}
        </h2>
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

/** Shortened address in mono with a copy button ("0x7a3f…c91e"). */
export function CopyAddress({ address, chars = 4, label, full }: { address: string; chars?: number; label?: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = full ? address : `${address.slice(0, 2 + chars)}…${address.slice(-chars)}`;
  return (
    <button
      type="button"
      className={`copy-addr ${copied ? "copied" : ""}`}
      title={address}
      onClick={() => {
        void navigator.clipboard?.writeText(address).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      {/* The name starts with the visible text (voice control), then says what the button does. */}
      <span>{text}</span>
      <span className="sr-only">{`, ${label ?? "Copy address"} ${address}`}</span>
      <Icon name={copied ? "check" : "copy"} />
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}

/** Key/value list (fee breakdown, details). Mark the last row `total`. */
export function KeyValues({ rows }: { rows: { k: ReactNode; v: ReactNode; total?: boolean }[] }) {
  return (
    <div className="kv">
      {rows.map((r, i) => (
        <div key={i} className={`r ${r.total ? "total" : ""}`}>
          <span>{r.k}</span>
          <span className="v">{r.v}</span>
        </div>
      ))}
    </div>
  );
}
