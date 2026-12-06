/**
 * Qelvin, the mascot, as pixel sprites for the UI.
 * Sheets live in /ui/qelvin/<pose>.png (one row of 40x40 frames, built by
 * brand/src/make_ui_sprites.py). Playback is CSS steps(); under
 * prefers-reduced-motion the first frame is shown still.
 */
import type { CSSProperties, ReactNode } from "react";

/** Frame count and loop time per sheet. Must match brand/src/make_ui_sprites.py. */
export const QELVIN_POSES = {
  idle: { n: 8, ms: 1600 },
  wave: { n: 2, ms: 700 },
  happy: { n: 6, ms: 900 },
  walk: { n: 4, ms: 640 },
  sleep: { n: 4, ms: 2400 },
  think: { n: 4, ms: 2200 },
  shield: { n: 4, ms: 1000 },
  celebrate: { n: 8, ms: 960 },
  sad: { n: 4, ms: 2000 },
} as const;

/** `blink` is accepted for older call sites and plays the idle loop. */
export type QelvinPose = keyof typeof QELVIN_POSES | "blink";

export interface QelvinProps {
  pose?: QelvinPose;
  /** Target size in CSS px. Snapped to a whole multiple of the 40px frame so pixels stay square. */
  size?: number;
  /** Gentle 2-step hover in place. */
  bob?: boolean;
  /** Play the loop once and hold the last frame (celebrate after a mint). */
  once?: boolean;
  /** Show the first frame only. */
  still?: boolean;
  /** Accessible name; omit when the sprite is decorative (the default). */
  label?: string;
  className?: string;
}

export function Qelvin({ pose = "idle", size = 80, bob, once, still, label, className }: QelvinProps) {
  const key = pose === "blink" ? "idle" : pose;
  const { n, ms } = QELVIN_POSES[key];
  const k = Math.max(1, Math.round(size / 40));
  const style = { ["--k" as string]: k, ["--n" as string]: n, ["--t" as string]: `${ms}ms` } as CSSProperties;
  const cls = ["qv", `qv-${key}`, bob ? "bob" : "", once ? "once" : "", still ? "still" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <span className={cls} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <img src={`/ui/qelvin/${key}.png`} alt="" draggable={false} />
    </span>
  );
}

/**
 * Loading state for content areas: Qelvin waddles in place over a pixel label.
 * `inline` puts a small sprite next to the label (table rows, panels).
 */
export function Loading({ label = "Loading", inline }: { label?: string; inline?: boolean }) {
  return (
    <div className={`loading-px ${inline ? "inline" : ""}`} role="status" aria-live="polite">
      <Qelvin pose="walk" size={inline ? 40 : 80} />
      <span className="lbl">{label}</span>
    </div>
  );
}

const FLAKES = ["--px-W", "--aurora", "--px-W", "--gold", "--ice", "--qelvin", "--px-W", "--aurora", "--px-w", "--gold", "--px-W", "--ice", "--qelvin", "--px-W", "--aurora", "--px-w"];

/**
 * Mint success moment: a burst of pixel snow and confetti around `children`
 * (the minted preview), optionally with Qelvin jumping next to it.
 * Remount it (change `key`) to play it again. Hidden under reduced motion.
 */
export function Celebrate({ children, qelvin, size = 80 }: { children?: ReactNode; qelvin?: boolean; size?: number }) {
  return (
    <span className="celebrate">
      {children}
      {qelvin && <Qelvin pose="celebrate" size={size} once />}
      {FLAKES.map((c, i) => {
        const a = (i / FLAKES.length) * Math.PI * 2 + 0.2;
        const r = 56 + (i % 3) * 22;
        const style = {
          ["--x" as string]: `${Math.round((Math.cos(a) * r) / 4) * 4}px`,
          ["--y" as string]: `${Math.round((Math.sin(a) * r * 0.85) / 4) * 4}px`,
          ["--d" as string]: `${(i % 4) * 60}ms`,
          ["--c" as string]: `var(${c})`,
        } as CSSProperties;
        return <i key={i} className="flake" style={style} aria-hidden />;
      })}
    </span>
  );
}
