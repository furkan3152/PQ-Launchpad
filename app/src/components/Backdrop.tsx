/**
 * Pixel Antarctica behind the app: dim star tile, a faint aurora strip,
 * far ridges with the ice shelf, and a few slow pixel snowflakes.
 * Layers are PNGs from brand/src/make_ui_backdrop.py; styles in layout.css (.backdrop).
 * Parallax and snow are off under prefers-reduced-motion; snow pauses in hidden tabs.
 */
import { useEffect, useRef, type RefObject } from "react";
import { useReducedMotion } from "./motion";

const FLAKE_COLOURS = ["#2a3a6e", "#2a3a6e", "#3b4f86", "#4b62a0"];
const MAX_FLAKES = 26;
const FPS = 20;

interface Flake {
  x: number;
  y: number;
  vy: number;
  sway: number;
  phase: number;
  c: string;
}

function pixelScale(): number {
  const v = Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue("--px"), 10);
  return Number.isFinite(v) && v > 0 ? v : 3;
}

function useParallax(ref: RefObject<HTMLDivElement | null>, off: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || off) {
      el?.style.setProperty("--sy", "0");
      return;
    }
    let raf = 0;
    const apply = () => {
      raf = 0;
      el.style.setProperty("--sy", String(Math.round(window.scrollY)));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref, off]);
}

function useSnow(ref: RefObject<HTMLCanvasElement | null>, off: boolean) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || off) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let flakes: Flake[] = [];
    const seed = (y?: number): Flake => ({
      x: Math.random() * w,
      y: y ?? Math.random() * h,
      vy: 2 + Math.random() * 4,
      sway: 2 + Math.random() * 4,
      phase: Math.random() * Math.PI * 2,
      c: FLAKE_COLOURS[Math.floor(Math.random() * FLAKE_COLOURS.length)]!,
    });
    const resize = () => {
      const k = pixelScale();
      w = Math.ceil(window.innerWidth / k);
      h = Math.ceil(window.innerHeight / k);
      canvas.width = w;
      canvas.height = h;
      const count = Math.min(MAX_FLAKES, Math.floor((w * h) / 4000));
      flakes = Array.from({ length: count }, () => seed());
    };
    resize();

    let raf = 0;
    let last = 0;
    let acc = 0;
    const step = (t: number) => {
      raf = requestAnimationFrame(step);
      if (!last) last = t;
      const dt = Math.min(0.2, (t - last) / 1000);
      last = t;
      acc += dt;
      if (acc < 1 / FPS) return;
      const s = acc;
      acc = 0;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy * s;
        f.phase += s * 0.6;
        if (f.y > h) Object.assign(f, seed(-2));
        const x = Math.round(f.x + Math.sin(f.phase) * f.sway);
        ctx.fillStyle = f.c;
        ctx.fillRect(((x % w) + w) % w, Math.round(f.y), 1, 1);
      }
    };
    const start = () => {
      if (!raf && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(step);
      }
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVis = () => (document.hidden ? stop() : start());
    start();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ref, off]);
}

export function Backdrop() {
  const reduce = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const snow = useRef<HTMLCanvasElement>(null);
  useParallax(root, reduce);
  useSnow(snow, reduce);
  return (
    <div className="backdrop" ref={root} aria-hidden>
      <div className="bd-sky" />
      <div className="bd-aurora" />
      <div className="bd-ridge" />
      {!reduce && <canvas ref={snow} />}
    </div>
  );
}
