import { useEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip } from "./Tooltip";
import { PIXELS, SIZE, compose, hex, type Pixels } from "../lib/studio";

function paint(ctx: CanvasRenderingContext2D, layers: Pixels[], alpha = 1) {
  const px = compose(layers);
  ctx.globalAlpha = alpha;
  for (let i = 0; i < PIXELS; i++) {
    const v = px[i]!;
    if (v < 0) continue;
    ctx.fillStyle = hex(v);
    ctx.fillRect(i % SIZE, Math.floor(i / SIZE), 1, 1);
  }
  ctx.globalAlpha = 1;
}

/** Static 32x32 render of stacked layers (scaled up by CSS, pixelated). */
export function Thumb({ layers, className }: { layers: Pixels[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, SIZE, SIZE);
    paint(ctx, layers);
  }, [layers]);
  return <canvas ref={ref} width={SIZE} height={SIZE} className={`thumb-canvas ${className ?? ""}`} />;
}

type Tool = "pencil" | "eraser" | "fill" | "picker";
const CELL = 14;
const CHECK_A = "#0f1736";
const CHECK_B = "#131d42";
const GRID_1 = "rgba(108, 180, 236, 0.07)";
const GRID_8 = "rgba(108, 180, 236, 0.18)";
const GRID_MID = "rgba(255, 154, 60, 0.32)";

/**
 * 12x12 pixel icons, drawn by hand. "#" is a full pixel in currentColor, "+" a
 * half-tone pixel (the eraser's rubber, the mirrored half, the layer behind).
 */
const ICONS = {
  pencil: [
    ".........++.",
    "........++++",
    ".......####+",
    "......####..",
    ".....####...",
    "....####....",
    "...####.....",
    "..####......",
    "..###.......",
    ".##.........",
    ".#..........",
    "............",
  ],
  eraser: [
    "............",
    ".....####...",
    "....######..",
    "...########.",
    "..+########.",
    ".+++######..",
    ".++++####...",
    "..++++##....",
    "...+++......",
    "............",
    "...#########",
    "............",
  ],
  fill: [
    "............",
    "..######....",
    ".#......#...",
    ".########...",
    ".########.+.",
    ".########.+.",
    ".########+++",
    "..######.+++",
    "..######..+.",
    "...####.....",
    "............",
    "............",
  ],
  picker: [
    "..........##",
    ".........###",
    "........####",
    ".......####.",
    "......#.##..",
    ".....#.#....",
    "....#.#.....",
    "...#.#......",
    "..#.#.......",
    ".#.#........",
    ".##.........",
    "#...........",
  ],
  mirror: [
    ".....#......",
    "............",
    "...#.#.+....",
    "..##...++...",
    ".###.#.+++..",
    "####...++++.",
    ".###.#.+++..",
    "..##...++...",
    "...#.#.+....",
    "............",
    ".....#......",
    "............",
  ],
  layers: [
    "+++++++.....",
    "+.....+.....",
    "+.....+.....",
    "+..#######..",
    "+..#.....#..",
    "+..#.....#..",
    "+++#.....#..",
    "...#.....#..",
    "...#.....#..",
    "...#######..",
    "............",
    "............",
  ],
  undo: [
    "............",
    "...#........",
    "..##........",
    ".#########..",
    "..##......#.",
    "...#.......#",
    "...........#",
    "...........#",
    "..........#.",
    "....######..",
    "............",
    "............",
  ],
} as const;

function PxIcon({ art }: { art: readonly string[] }) {
  const full: string[] = [];
  const half: string[] = [];
  art.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === "#") full.push(`M${x} ${y}h1v1h-1z`);
      else if (c === "+") half.push(`M${x} ${y}h1v1h-1z`);
    }),
  );
  return (
    <svg className="px-ic" viewBox="0 0 12 12" width="24" height="24" shapeRendering="crispEdges" aria-hidden focusable="false">
      <path d={half.join("")} fill="currentColor" opacity="0.5" />
      <path d={full.join("")} fill="currentColor" />
    </svg>
  );
}

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: "pencil", label: "Pencil", key: "p", icon: <PxIcon art={ICONS.pencil} /> },
  { id: "eraser", label: "Eraser", key: "e", icon: <PxIcon art={ICONS.eraser} /> },
  { id: "fill", label: "Fill", key: "g", icon: <PxIcon art={ICONS.fill} /> },
  { id: "picker", label: "Pick colour", key: "i", icon: <PxIcon art={ICONS.picker} /> },
];

function ToolButton({ label, hint, on, onClick, children }: { label: string; hint: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip content={`${label} (${hint})`}>
      <button type="button" className={`tool ${on ? "on" : ""}`} aria-label={label} aria-pressed={on === undefined ? undefined : on} onClick={onClick}>
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * 32x32 layer editor. `under` is drawn faded beneath (the other categories' picks) so
 * a trait can be lined up with the body it will sit on.
 */
export function PixelEditor({
  pixels,
  under,
  over,
  swatches,
  onChange,
}: {
  pixels: Pixels;
  under: Pixels[];
  over: Pixels[];
  swatches: number[];
  onChange: (p: Pixels) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>("pencil");
  const [colour, setColour] = useState(0xff9a3c);
  const [mirror, setMirror] = useState(false);
  const [ghost, setGhost] = useState(true);
  const drawing = useRef<Pixels | null>(null);
  const history = useRef<Pixels[]>([]);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(CELL, 0, 0, CELL, 0, 0);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        ctx.fillStyle = (x + y) % 2 ? CHECK_B : CHECK_A;
        ctx.fillRect(x, y, 1, 1);
      }
    if (ghost) paint(ctx, under, 0.35);
    paint(ctx, [drawing.current ?? pixels]);
    if (ghost) paint(ctx, over, 0.25);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 1px cell grid, a brighter line every 8 cells and the centre line for symmetry
    for (let i = 0; i <= SIZE; i++) {
      ctx.fillStyle = i === SIZE / 2 ? GRID_MID : i % 8 === 0 ? GRID_8 : GRID_1;
      ctx.fillRect(i * CELL, 0, 1, SIZE * CELL);
      ctx.fillRect(0, i * CELL, SIZE * CELL, 1);
    }
  });

  const cellAt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * SIZE);
    const y = Math.floor(((e.clientY - r.top) / r.height) * SIZE);
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? [x, y] as const : null;
  };

  const apply = (buf: Pixels, x: number, y: number) => {
    const v = tool === "eraser" ? -1 : colour;
    buf[y * SIZE + x] = v;
    if (mirror) buf[y * SIZE + (SIZE - 1 - x)] = v;
  };

  const fill = (src: Pixels, x: number, y: number) => {
    const out = src.slice();
    const target = out[y * SIZE + x]!;
    if (target === colour) return out;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      if (cx! < 0 || cy! < 0 || cx! >= SIZE || cy! >= SIZE || out[cy! * SIZE + cx!] !== target) continue;
      out[cy! * SIZE + cx!] = colour;
      stack.push([cx! + 1, cy!], [cx! - 1, cy!], [cx!, cy! + 1], [cx!, cy! - 1]);
    }
    return out;
  };

  const down = (e: React.PointerEvent) => {
    const c = cellAt(e);
    if (!c) return;
    if (tool === "picker") {
      const all = compose([...under, pixels, ...over]);
      const v = all[c[1] * SIZE + c[0]]!;
      if (v >= 0) setColour(v);
      setTool("pencil");
      return;
    }
    history.current = [...history.current.slice(-30), pixels];
    if (tool === "fill") {
      onChange(fill(pixels, c[0], c[1]));
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = pixels.slice();
    apply(drawing.current, c[0], c[1]);
    onChange(drawing.current.slice());
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const c = cellAt(e);
    if (!c) return;
    apply(drawing.current, c[0], c[1]);
    onChange(drawing.current.slice());
  };
  const up = () => {
    drawing.current = null;
  };
  const undo = () => {
    const prev = history.current.pop();
    if (prev) onChange(prev);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && k === "z") {
      e.preventDefault();
      undo();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = TOOLS.find((x) => x.key === k);
    if (t) setTool(t.id);
    else if (k === "m") setMirror(!mirror);
    else if (k === "l") setGhost(!ghost);
  };

  return (
    <div className="editor" onKeyDown={onKey}>
      <div className="tools" role="toolbar" aria-label="Drawing tools">
        <div className="tool-group" role="group" aria-label="Tool">
          {TOOLS.map((t) => (
            <ToolButton key={t.id} label={t.label} hint={t.key.toUpperCase()} on={tool === t.id} onClick={() => setTool(t.id)}>
              {t.icon}
            </ToolButton>
          ))}
        </div>
        <span className="tool-sep" aria-hidden />
        <div className="tool-group" role="group" aria-label="Options">
          <ToolButton label="Mirror drawing" hint="M" on={mirror} onClick={() => setMirror(!mirror)}>
            <PxIcon art={ICONS.mirror} />
          </ToolButton>
          <ToolButton label="Show other layers" hint="L" on={ghost} onClick={() => setGhost(!ghost)}>
            <PxIcon art={ICONS.layers} />
          </ToolButton>
          <ToolButton label="Undo" hint="Ctrl Z" onClick={undo}>
            <PxIcon art={ICONS.undo} />
          </ToolButton>
        </div>
        <label className="tool-colour">
          <span className="sr-only">Colour</span>
          <span className="tool-colour-hex mono" aria-hidden>
            {hex(colour)}
          </span>
          <input type="color" value={hex(colour)} onChange={(e) => setColour(parseInt(e.target.value.slice(1), 16))} />
        </label>
      </div>
      <canvas
        ref={ref}
        width={SIZE * CELL}
        height={SIZE * CELL}
        className="editor-canvas"
        role="img"
        aria-label="32 by 32 pixel canvas. Draw with the pointer."
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
      />
      {swatches.length > 0 && (
        <div className="swatches" role="group" aria-label="Colours in this collection">
          {swatches.slice(0, 64).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === colour}
              className={s === colour ? "on" : ""}
              style={{ background: hex(s) }}
              onClick={() => {
                setColour(s);
                if (tool === "eraser" || tool === "picker") setTool("pencil");
              }}
              aria-label={hex(s)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
