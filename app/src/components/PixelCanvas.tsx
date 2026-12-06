import { useEffect, useRef, useState } from "react";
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
  const [colour, setColour] = useState(0xff4d6d);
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
        ctx.fillStyle = (x + y) % 2 ? "#141a3f" : "#10163a";
        ctx.fillRect(x, y, 1, 1);
      }
    if (ghost) paint(ctx, under, 0.35);
    paint(ctx, [drawing.current ?? pixels]);
    if (ghost) paint(ctx, over, 0.25);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL + 0.5, 0);
      ctx.lineTo(i * CELL + 0.5, SIZE * CELL);
      ctx.moveTo(0, i * CELL + 0.5);
      ctx.lineTo(SIZE * CELL, i * CELL + 0.5);
      ctx.stroke();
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

  return (
    <div className="editor">
      <div className="tools">
        {(["pencil", "eraser", "fill", "picker"] as Tool[]).map((t) => (
          <button key={t} className={`tool ${tool === t ? "on" : ""}`} onClick={() => setTool(t)} title={t}>
            {{ pencil: "✎", eraser: "⌫", fill: "▣", picker: "◉" }[t]}
          </button>
        ))}
        <button className={`tool ${mirror ? "on" : ""}`} onClick={() => setMirror(!mirror)} title="Mirror drawing">⇋</button>
        <button className={`tool ${ghost ? "on" : ""}`} onClick={() => setGhost(!ghost)} title="Show other layers">◐</button>
        <button className="tool" onClick={undo} title="Undo">↶</button>
        <input type="color" value={hex(colour)} onChange={(e) => setColour(parseInt(e.target.value.slice(1), 16))} title="Colour" />
      </div>
      <canvas
        ref={ref}
        width={SIZE * CELL}
        height={SIZE * CELL}
        className="editor-canvas"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
      />
      {swatches.length > 0 && (
        <div className="swatches">
          {swatches.slice(0, 64).map((s) => (
            <button
              key={s}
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
