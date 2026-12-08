/** Pixel pebble: the Pebbles points icon (a 12x10 sprite drawn as SVG runs, like the seals). */

const PEBBLE_PX = [
  "....KKKK....",
  "..KKhhwwKK..",
  ".KhhwwwwGGK.",
  "KhwwwwwwGGGK",
  "KwwwwwwGGGGK",
  "KwwwwwGGGGsK",
  "KGwwGGGGGssK",
  ".KGGGGGGssK.",
  "..KKssssKK..",
  "....KKKK....",
];

const COLOURS = { K: "#0a0e24", h: "#f5fbff", w: "#cfd8ea", G: "#8a93b8", s: "#5b6489" } as const;

const RUNS = PEBBLE_PX.flatMap((row, y) => {
  const runs: { x: number; y: number; w: number; c: keyof typeof COLOURS }[] = [];
  let x = 0;
  while (x < row.length) {
    const c = row[x]!;
    let w = 1;
    while (row[x + w] === c) w++;
    if (c !== ".") runs.push({ x, y, w, c: c as keyof typeof COLOURS });
    x += w;
  }
  return runs;
});

/** Decorative unless `label` is given. `size` in CSS px (width; height follows the 12:10 sprite). */
export function PebbleIcon({ size = 18, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 12 10"
      width={size}
      height={Math.round((size * 10) / 12)}
      className={`pebble-ic ${className ?? ""}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      shapeRendering="crispEdges"
    >
      {RUNS.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={COLOURS[r.c]} />
      ))}
    </svg>
  );
}
