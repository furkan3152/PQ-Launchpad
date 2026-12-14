/**
 * One-time-per-session intro on the testnet site: a pixel "TESTNET" sign drops onto a snowy
 * ice scene and Qelvin waddles in wearing a hard hat with a TEST flag. CSS only (sprites the
 * app already has + a few SVG rects). Static under prefers-reduced-motion; Esc, a click on
 * the backdrop or Skip closes it. It never makes the page inert and never opens a wallet
 * prompt, so it cannot get in the way of a wallet popup.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { go } from "../router";
import { Qelvin } from "./Qelvin";
import { openTestEth } from "./Testnet";
import { PebbleIcon } from "./Pebble";

const SEEN_KEY = "qwaddle:testnet-intro";

/** 20x7 pixel hard hat, drawn over the walking sprite's head. */
const HAT = [
  "......KKKKKKK.......",
  "....KKYYYYYYYKK.....",
  "...KYhYYYKYYYYYK....",
  "..KYhYYYYKYYYYYyK...",
  "..KYYYYYYKYYYYyyK...",
  "KKKKKKKKKKKKKKKKKKKK",
  "KyyyyyyyyyyyyyyyyyyK",
  ".KKKKKKKKKKKKKKKKKK.",
];
const HAT_C: Record<string, string> = { K: "#0a0e24", Y: "#ffd24a", y: "#b8891e", h: "#fff0b8" };
const HAT_RUNS = HAT.flatMap((row, y) => {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  let x = 0;
  while (x < row.length) {
    const c = row[x]!;
    let w = 1;
    while (row[x + w] === c) w++;
    if (c !== ".") out.push({ x, y, w, c: HAT_C[c]! });
    x += w;
  }
  return out;
});

function HardHat() {
  return (
    <svg className="tn-hat" viewBox="0 0 20 8" shapeRendering="crispEdges" aria-hidden>
      {HAT_RUNS.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />
      ))}
    </svg>
  );
}

const FLAKES = Array.from({ length: 28 }, (_, i) => ({
  x: (i * 37) % 100,
  d: (i * 0.73) % 6,
  s: 2 + (i % 3) * 2,
  t: 5 + (i % 5),
}));

/**
 * `closed`: between the season 1 cutoff and the mainnet launch the copy points to the final
 * leaderboard instead. After the launch App does not show the intro at all.
 */
export function TestnetIntro({ onClose, closed = false }: { onClose: () => void; closed?: boolean }) {
  const [leaving, setLeaving] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);
  const close = (after?: () => void) => {
    if (leaving) return;
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
    setLeaving(true);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(
      () => {
        onClose();
        after?.();
      },
      reduce ? 0 : 180,
    );
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
    primary.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return createPortal(
    <div className={`tn-intro ${leaving ? "leaving" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="tn-card px-frame" role="dialog" aria-modal="false" aria-labelledby="tn-intro-t" aria-describedby="tn-intro-d">
        <button type="button" className="tn-skip" onClick={() => close()}>
          Skip <kbd>Esc</kbd>
        </button>
        <div className="tn-scene" aria-hidden onClick={() => close()}>
          <div className="tn-stars" />
          <div className="tn-snow">
            {FLAKES.map((f, i) => (
              <i key={i} style={{ left: `${f.x}%`, width: f.s, height: f.s, animationDelay: `-${f.d}s`, animationDuration: `${f.t}s` }} />
            ))}
          </div>
          <div className="tn-hill tn-hill-a" />
          <div className="tn-hill tn-hill-b" />
          <div className="tn-sign">
            <div className="tn-sign-board">
              <span>TESTNET</span>
            </div>
            <i className="tn-post l" />
            <i className="tn-post r" />
          </div>
          <div className="tn-walker">
            <div className="tn-q">
              <Qelvin pose="walk" size={80} />
              <HardHat />
              <span className="tn-flag">
                <i className="tn-pole" />
                <b>TEST</b>
              </span>
            </div>
          </div>
          <div className="tn-ice" />
          <span className="tn-pebble p1">
            <PebbleIcon size={24} />
          </span>
          <span className="tn-pebble p2">
            <PebbleIcon size={18} />
          </span>
        </div>
        <div className="tn-copy">
          <h2 id="tn-intro-t" className="t-brand-md">
            You're on the testnet
          </h2>
          {closed ? (
            <>
              <p id="tn-intro-d">Season 1 is closed. Winners get a guaranteed mint of 2 Genesis on mainnet Fri 13:30–14:30 UTC (free mint, 0.00048 ETH platform fee per NFT); the public mint opens at 14:30 UTC.</p>
              <div className="tn-btns">
                <button ref={primary} type="button" className="btn primary lg" onClick={() => close(() => go("/pebbles"))}>
                  See the leaderboard
                </button>
                <button type="button" className="btn secondary lg" onClick={() => close()}>
                  Keep testing
                </button>
              </div>
            </>
          ) : (
            <>
              <p id="tn-intro-d">
                Collect Pebbles <span aria-hidden>🪨</span> — the top 111 get a guaranteed mint of 2 Genesis on mainnet.
              </p>
              <div className="tn-btns">
                <button ref={primary} type="button" className="btn primary lg" onClick={() => close(() => go("/pebbles"))}>
                  Start collecting
                </button>
                <button type="button" className="btn secondary lg" onClick={() => close(openTestEth)}>
                  Get test ETH
                </button>
              </div>
              <button type="button" className="tn-wl" onClick={() => close(() => go("/wl"))}>
                <span className="tn-wl-tag">WL</span> <b>Get your Genesis WL card</b> <span aria-hidden>→</span>
              </button>
            </>
          )}
          <p className="tn-fine">Test ETH has no value. Nothing here costs real money.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
