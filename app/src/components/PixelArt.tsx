import type { ReactElement } from "react";
import { keccak256, encodePacked, type Address } from "viem";

const PALETTE = ["#3ff0ff", "#9b5cff", "#2bffb0", "#ff9a3c", "#6cb4ec", "#ffd24a", "#b06bff", "#29c7ff"];

/** Deterministic 10x10 mirrored pixel creature for a token (placeholder art). */
export function PixelArt({ collection, tokenId }: { collection: Address; tokenId: bigint }) {
  const h = keccak256(encodePacked(["address", "uint256"], [collection, tokenId]));
  const bytes = h.slice(2).match(/../g)!.map((x) => parseInt(x, 16));
  const fg = PALETTE[bytes[0]! % PALETTE.length]!;
  const accent = PALETTE[(bytes[1]! + 3) % PALETTE.length]!;
  const cells: ReactElement[] = [];
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 5; x++) {
      const v = bytes[2 + ((y * 5 + x) % 30)]!;
      const on = v % 3 !== 0 && !(y === 0 && x < 2);
      if (!on) continue;
      const color = v % 7 === 0 ? accent : fg;
      cells.push(<rect key={`${x}-${y}`} x={x + 1} y={y + 1} width={1} height={1} fill={color} />);
      cells.push(<rect key={`m${x}-${y}`} x={10 - x} y={y + 1} width={1} height={1} fill={color} />);
    }
  }
  return (
    <svg className="art" viewBox="0 0 12 12" shapeRendering="crispEdges" role="img" aria-label={`Token #${tokenId}`}>
      <rect width={12} height={12} fill="#070a1c" />
      {cells}
    </svg>
  );
}
