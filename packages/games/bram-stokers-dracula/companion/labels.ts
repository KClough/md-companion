// Where the names of the marks go: over the mark, or the nearest free line above or below it, inside the map. Pure.
export interface Label {
  x: number;
  y: number;
  text: string;
  /** How wide the words are drawn. */
  width: number;
  colour: string;
}

export function labels(marks: readonly Label[], size: number, wide: number, high: number, you: { x: number; y: number } | null): Label[] {
  const taken = you ? [{ x: you.x, y: you.y, half: size * 0.8 }] : [];
  const lines = [-0.95, 0.95, -1.95, 1.95, -2.95, 2.95];
  return marks.map((m) => {
    const half = m.width / 2 + size * 0.15;
    const x = Math.max(half, Math.min(wide - half, m.x));
    const places = lines.map((line) => m.y + line * size).filter((y) => y >= size * 0.6 && y <= high - size * 0.6);
    const free = places.find((y) => taken.every((t) => Math.abs(t.y - y) >= size * 0.95 || Math.abs(t.x - x) >= t.half + half));
    const y = free ?? places[0] ?? m.y;
    taken.push({ x, y, half });
    return { ...m, x, y };
  });
}
