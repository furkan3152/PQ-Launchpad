/**
 * OpenSea-style mint schedule for a collection: a big framed DD:HH:MM:SS countdown to the
 * next stage start and a list of stage rows (Team, GTD · Testnet winners & WL, Public) with
 * status chips, counts and the exact UTC time of each.
 * Times come from lib/stages.ts: the team time from the deployment file, the GTD window
 * (claimStart / claimEnd) and the public time (startTime) from the collection on chain.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../state";
import { hasWindow, type Collection } from "../lib/market";
import type { GenesisStages } from "../lib/chain";
import { fmtCountdown, fmtUtc, hasClaims, mintStages, msUntil, nextBoundary, nextStart, nowSec, onClockChange, parts, spokenCountdown, type FreeMintInfo, type Stage } from "../lib/stages";
import { claimCount } from "../lib/claims";
import { Badge, type BadgeTone } from "./Badge";
import { ethExact } from "./core";

/** The published stage schedule of the app's network, if any. */
export function useGenesisStages(): GenesisStages | undefined {
  return useApp().reader?.deployment.genesisStages;
}

/**
 * Unix seconds, re-read once a second on the second while `on` (one interval per caller,
 * cleared on unmount). Off: the value from the last render stays.
 */
export function useTick(on = true): number {
  const [now, setNow] = useState(nowSec);
  useEffect(() => {
    if (!on) return;
    let id: number | undefined;
    const tick = () => setNow(nowSec());
    tick();
    const off = onClockChange(tick);
    // Start the interval on a second boundary so the digits change together with the clock.
    const t = window.setTimeout(() => {
      tick();
      id = window.setInterval(tick, 1000);
    }, 1000 - (Date.now() % 1000));
    return () => {
      off();
      window.clearTimeout(t);
      if (id !== undefined) window.clearInterval(id);
    };
  }, [on]);
  return now;
}

/**
 * Unix seconds that only change when the collection's stage view changes (team start, public
 * start, mint end), so a whole page re-renders at those moments and not every second. The
 * mint button turns on at startTime without a reload.
 */
export function useStageNow(col: Collection | undefined, stages: GenesisStages | undefined): number {
  const [now, setNow] = useState(nowSec);
  const next = col ? nextBoundary(col, stages, now) : null;
  useEffect(() => {
    if (next === null) return;
    // setTimeout tops out near 24.8 days; long waits re-check every hour.
    // Measured in ms against the boundary itself, so the page flips together with the
    // countdown reaching zero (not up to a second later).
    const wait = Math.min(msUntil(next) + 50, 3_600_000);
    let id = 0;
    const check = () => {
      const t = nowSec();
      // Fired a hair early (or nothing changed): try again shortly instead of stalling.
      if (t === now) id = window.setTimeout(check, 250);
      else setNow(t);
    };
    id = window.setTimeout(check, Math.max(0, wait));
    // Timers sleep in background tabs: re-check when the tab comes back, or when the clock
    // correction from a block timestamp changes.
    const vis = () => document.visibilityState === "visible" && setNow(nowSec());
    document.addEventListener("visibilitychange", vis);
    const off = onClockChange(() => setNow(nowSec()));
    return () => {
      window.clearTimeout(id);
      off();
      document.removeEventListener("visibilitychange", vis);
    };
  }, [next, now]);
  return now;
}

/**
 * Genesis is a "free mint" with a small platform fee: on chain that fee is the mint price,
 * paid like any mint price. Shown that way only for the official collection with a GTD window
 * and a nonzero price; every other collection keeps the plain price.
 */
export const isFeeMint = (col: Pick<Collection, "official" | "price" | "claimEnd" | "reserve">) => col.official && col.price > 0n && hasWindow(col);

/** Short price text: "Free mint + 0.00048 ETH platform fee" (Genesis), "0.01 ETH", or "Free". */
export function mintPriceText(col: Pick<Collection, "official" | "price" | "claimEnd" | "reserve">): string {
  if (col.price === 0n) return "Free";
  return isFeeMint(col) ? `Free mint + ${ethExact(col.price)} ETH platform fee` : `${ethExact(col.price)} ETH`;
}

/** Per-NFT price line: "Free mint · 0.00048 ETH platform fee per NFT" (Genesis), "0.01 ETH per NFT", or "Free". */
export function mintPriceLine(col: Pick<Collection, "official" | "price" | "claimEnd" | "reserve">): string {
  if (col.price === 0n) return "Free";
  return isFeeMint(col) ? `Free mint · ${ethExact(col.price)} ETH platform fee per NFT` : `${ethExact(col.price)} ETH per NFT`;
}

const STAGE_TITLE = { team: "Team stage", winners: "GTD mint", public: "Public mint" } as const;

const CHIP: Record<Stage["status"], [BadgeTone, string]> = {
  upcoming: ["soon", "Upcoming"],
  live: ["live", "Live"],
  ended: ["neutral", "Ended"],
  soldout: ["ice", "Sold out"],
};

/** The GTD list size (claims file), when the collection has a list on chain. */
export function useFreeMintInfo(col: Collection): FreeMintInfo | undefined {
  const { reader } = useApp();
  const [info, setInfo] = useState<FreeMintInfo>({ list: null });
  const on = hasClaims(col);
  useEffect(() => {
    if (!on || !reader) return;
    let live = true;
    claimCount(reader.chainId, col.address, col.claimRoot).then(
      (n) => live && setInfo({ list: n }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [on, reader, col.address, col.claimRoot]);
  return on ? info : undefined;
}

/** Live chip text for the team stage reads "Minting": the team mints it, not the public. */
function chipFor(s: Stage): [BadgeTone, string] {
  if (s.key === "team" && s.status === "live") return ["live", "Minting"];
  if (s.key === "winners" && s.status === "live") return ["live", "Live"];
  return CHIP[s.status];
}

/** Big framed DD:HH:MM:SS countdown (pixel digits), with a label and the UTC date under it. */
export function BigCountdown({ label, at, now }: { label: string; at: number; now: number }) {
  const left = Math.max(0, at - now);
  const { d, h, m, s } = parts(left);
  const cells: [string, string][] = [
    [String(Math.min(d, 99)).padStart(2, "0"), "Days"],
    [String(h).padStart(2, "0"), "Hrs"],
    [String(m).padStart(2, "0"), "Min"],
    [String(s).padStart(2, "0"), "Sec"],
  ];
  return (
    <div className="ms-big">
      <div className="ms-big-head">
        <span className="ms-big-label">{label}</span>
        <span className="ms-big-date">{fmtUtc(at)}</span>
      </div>
      <div className="ms-big-digits" role="timer" aria-live="off" aria-label={`${label} in ${spokenCountdown(left)}, at ${fmtUtc(at)}`}>
        {cells.map(([v, k], i) => (
          <span className="ms-cell-wrap" key={k} aria-hidden>
            {i > 0 && <span className="ms-colon">:</span>}
            <span className="ms-cell px-frame">
              <b>{v}</b>
              <small>{k}</small>
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function StageRow({ s, now }: { s: Stage; now: number }) {
  const [tone, chip] = chipFor(s);
  const left = s.startsAt - now;
  let top: ReactNode;
  if (s.status === "upcoming") {
    top = (
      <span className="ms-when" role="timer" aria-live="off" aria-label={`Starts in ${spokenCountdown(left)}`}>
        <span aria-hidden>Starts in </span>
        <b className="num" aria-hidden>
          {fmtCountdown(left)}
        </b>
      </span>
    );
  } else if (s.detail) {
    top = (
      <span className="ms-when">
        <b className="num">{s.detail}</b>
      </span>
    );
  } else {
    top = <span className="ms-when">{s.status === "live" ? "Open now" : s.status === "soldout" ? "All minted" : "Closed"}</span>;
  }
  return (
    <li className={`ms-row px-frame ${s.active ? "is-active" : ""} is-${s.status}`} aria-current={s.active ? "step" : undefined}>
      <span className="ms-dot" aria-hidden />
      <div className="ms-name">
        <div className="ms-title">
          <b>{s.name}</b>
          <Badge tone={tone}>{chip}</Badge>
        </div>
        <span className="ms-sub">{s.sub}</span>
      </div>
      <div className="ms-right">
        {top}
        <span className="ms-date">{s.when}</span>
      </div>
    </li>
  );
}

/**
 * The stage list and, while a stage is still ahead, the big countdown to it. Ticks once a
 * second with its own interval. A polite live region announces stage changes only.
 */
export function MintStages({ col, stages, big = true }: { col: Collection; stages: GenesisStages | undefined; big?: boolean }) {
  const now = useTick();
  const info = useFreeMintInfo(col);
  const list = mintStages(col, stages, now, mintPriceText(col), info);
  const next = nextStart(col, stages, now);
  const current = list.find((s) => s.status === "live");
  const announce = current ? `${STAGE_TITLE[current.key]} is live.` : next ? `Next: ${STAGE_TITLE[next.key]} at ${fmtUtc(next.at)}.` : "";
  // Announce changes only, never the first render or the ticking digits.
  const [said, setSaid] = useState("");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaid(announce);
  }, [announce]);
  return (
    <div className="ms">
      {big && next && <BigCountdown label={`${STAGE_TITLE[next.key]} starts`} at={next.at} now={now} />}
      <ol className="ms-list" aria-label="Mint stages">
        {list.map((s) => (
          <StageRow key={s.key} s={s} now={now} />
        ))}
      </ol>
      <span className="sr-only" role="status" aria-live="polite">
        {said}
      </span>
    </div>
  );
}

/** Inline ticking countdown text ("13h 05m 12s") for buttons and bars; silent for screen readers between renders. */
export function Countdown({ to }: { to: number }) {
  const now = useTick();
  return <span className="num ms-inline">{fmtCountdown(to - now)}</span>;
}

/** Compact "Next: Team · 13h 05m 12s" for the mobile mint bars. */
export function NextStageCompact({ col, stages }: { col: Collection; stages: GenesisStages | undefined }) {
  const now = useTick();
  const next = nextStart(col, stages, now);
  if (!next) return null;
  const left = next.at - now;
  return (
    <span className="ms-compact" role="timer" aria-live="off" aria-label={`${STAGE_TITLE[next.key]} starts in ${spokenCountdown(left)}, ${fmtUtc(next.at)}`}>
      <span aria-hidden>{next.key === "team" ? "Team stage in" : next.key === "winners" ? "GTD mint in" : "Public mint in"}</span>{" "}
      <b className="num" aria-hidden>
        {fmtCountdown(left)}
      </b>
    </span>
  );
}
