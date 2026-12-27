// The hero's mark on the map: a small arrow in pixel art of our own, its tip on the hero's place. It points down
// from above unless that would cover a mark or leave the map; then it comes from below or from a side. It says
// where he stands, not which way he looks.
export interface Spot {
  x: number;
  y: number;
}

// "O" outline, "#" fill; the tip is the middle of the bottom row's lower edge.
const ARROW = [
  "..OOOOO..",
  "..O###O..",
  "..O###O..",
  "..O###O..",
  "OOO###OOO",
  "O#######O",
  ".O#####O.",
  "..O###O..",
  "...O#O...",
  "....O....",
];
const HALF = ARROW[0]!.length / 2;
const LONG = ARROW.length;

// Turns a cell's offset from the tip (the arrow above it, so up is negative) to each side.
const SIDES: readonly ((x: number, y: number) => Spot)[] = [
  (x, y) => ({ x, y }),
  (x, y) => ({ x, y: -y }),
  (x, y) => ({ x: y, y: x }),
  (x, y) => ({ x: -y, y: x }),
];

/** The first side from which the arrow is whole on the map and covers no mark; above when none is. */
export function arrowSide(tip: Spot, unit: number, marks: readonly (Spot & { r: number })[], wide: number, high: number): number {
  const found = SIDES.findIndex((turn) => {
    const a = turn(-HALF * unit, -LONG * unit);
    const b = turn(HALF * unit, 0);
    const [left, right] = [tip.x + Math.min(a.x, b.x), tip.x + Math.max(a.x, b.x)];
    const [top, bottom] = [tip.y + Math.min(a.y, b.y), tip.y + Math.max(a.y, b.y)];
    if (left < 0 || top < 0 || right > wide || bottom > high) return false;
    return marks.every((m) => m.x + m.r <= left || m.x - m.r >= right || m.y + m.r <= top || m.y - m.r >= bottom);
  });
  return Math.max(0, found);
}

/** The middle of the arrow's body, for the names to keep clear of. */
export function arrowMiddle(tip: Spot, unit: number, side: number): Spot {
  const off = SIDES[side]!(0, (-LONG / 2) * unit);
  return { x: tip.x + off.x, y: tip.y + off.y };
}

export function drawArrow(ctx: CanvasRenderingContext2D, tip: Spot, unit: number, side: number, colour: string): void {
  ARROW.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] === ".") continue;
      const at = SIDES[side]!((c + 0.5 - HALF) * unit, (r + 0.5 - LONG) * unit);
      ctx.fillStyle = row[c] === "O" ? "#000" : colour;
      ctx.fillRect(Math.round(tip.x + at.x - unit / 2), Math.round(tip.y + at.y - unit / 2), unit, unit);
    }
  });
}
