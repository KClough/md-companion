// The game's own pictures for the pages, from the player's cartridge: the weapons as its status display shows them, the
// things to pick up, and the dinosaurs. Packed once into a few thousand bytes that a second screen can fetch.
import { pieces, type Piece } from "./art.ts";
import { shift, u16, u32 } from "./memory.ts";

/** By weapon: 16 tiles; and by kind of supply: a sprite list. Both are lists of places. */
const ICONS = 0xf093e;
const SUPPLIES = 0xf7090;
const SUPPLY_COUNT = 10;
/** Sprite lists of the dinosaurs, in the order of dinosaurs.ts. The triceratops has its head apart. */
const DINOSAURS: readonly (readonly { at: number; dx?: number; dy?: number }[])[] = [
  [{ at: 0x1a0c9a }],
  [{ at: 0x1c4af0 }],
  [{ at: 0x1c925c }],
  [{ at: 0x1ab264 }],
  [{ at: 0x1d75c6, dx: 44, dy: -14 }, { at: 0x1d4b5a }],
  [{ at: 0x37c86 }],
  [{ at: 0x1de9c4 }],
];
const TREX = 3;
/** Colours: the first line, the second, the third, and the second while the tyrannosaurus is there. */
const LINES = [0x13d202, 0x1a7712, 0x4b6e6, 0x1c11f2];
const EARLY = 0x46000;

export interface Picture {
  w: number;
  h: number;
  /** A colour each, line * 16 + number; 0 lets through what is behind. */
  px: Uint8Array;
}
export interface Pictures {
  /** 64 colours as 0xRRGGBB. */
  colours: number[];
  /** By weapon from 1; place 0 is empty. */
  weapons: Picture[];
  supplies: Picture[];
  dinosaurs: Picture[];
}

const colour = (word: number): number => {
  const part = (n: number): number => ((word >> n) & 7) * 34;
  return (part(1) << 16) | (part(5) << 8) | part(9);
};

function draw(rom: Uint8Array, list: readonly { piece: Piece; dx: number; dy: number }[], second: number): Picture {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const dots: [number, number, number][] = [];
  // The first piece is in front.
  for (const { piece: p, dx, dy } of [...list].reverse()) {
    const wide = (((p.size >> 2) & 3) + 1) * 8;
    const high = ((p.size & 3) + 1) * 8;
    const own = (p.look >> 13) & 3;
    const line = own === 1 ? second : own;
    for (let y = 0; y < high; y++)
      for (let x = 0; x < wide; x++) {
        const [tx, ty] = [p.flips & 0x800 ? wide - 1 - x : x, p.flips & 0x1000 ? high - 1 - y : y];
        const two = rom[p.from + ((tx >> 3) * high * 4 + ty * 4) + ((tx & 7) >> 1)];
        const dot = tx & 1 ? two & 15 : two >> 4;
        if (!dot) continue;
        const [px, py] = [p.dx + dx + x, p.dy + dy + y];
        dots.push([px, py, line * 16 + dot]);
        box.x0 = Math.min(box.x0, px);
        box.y0 = Math.min(box.y0, py);
        box.x1 = Math.max(box.x1, px + 1);
        box.y1 = Math.max(box.y1, py + 1);
      }
  }
  if (!dots.length) return { w: 0, h: 0, px: new Uint8Array(0) };
  const w = box.x1 - box.x0;
  const px = new Uint8Array(w * (box.y1 - box.y0));
  for (const [x, y, c] of dots) px[(y - box.y0) * w + x - box.x0] = c;
  return { w, h: box.y1 - box.y0, px };
}

/** For a cartridge whose code is known (memory.ts, `sameCode`). */
export function pictures(rom: Uint8Array): Pictures {
  const by = shift(rom);
  const at = (place: number): number => (place < EARLY ? place : place + by);
  const sprite = (parts: readonly { at: number; dx?: number; dy?: number }[], second = 1): Picture =>
    draw(
      rom,
      parts.flatMap((one) => (pieces(rom, one.at) ?? []).map((piece) => ({ piece, dx: one.dx ?? 0, dy: one.dy ?? 0 }))),
      second,
    );
  const icon = (from: number): Picture =>
    draw(rom, [{ piece: { from, dx: 0, dy: 0, look: 0, flips: 0, tiles: 16, size: 15 }, dx: 0, dy: 0 }], 1);
  const none: Picture = { w: 0, h: 0, px: new Uint8Array(0) };
  return {
    colours: LINES.flatMap((line) => Array.from({ length: 16 }, (_, i) => colour(u16(rom, at(line) + i * 2)))),
    weapons: [none, ...Array.from({ length: 7 }, (_, i) => icon(u32(rom, at(ICONS) + 4 + i * 4)))],
    supplies: Array.from({ length: SUPPLY_COUNT }, (_, i) => sprite([{ at: u32(rom, at(SUPPLIES) + i * 4) }])),
    dinosaurs: DINOSAURS.map((parts, i) =>
      sprite(
        parts.map((p) => ({ ...p, at: at(p.at) })),
        i === TREX ? 3 : 1,
      ),
    ),
  };
}

/** One byte a pixel, two for each size, three a colour. */
export function packPictures(p: Pictures): Uint8Array {
  const all = [...p.weapons, ...p.supplies, ...p.dinosaurs];
  const out: number[] = p.colours.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]);
  for (const one of all) out.push(one.w, one.h);
  const bytes = new Uint8Array(out.length + all.reduce((n, one) => n + one.px.length, 0));
  bytes.set(out);
  let at = out.length;
  for (const one of all) {
    bytes.set(one.px, at);
    at += one.px.length;
  }
  return bytes;
}

export function unpackPictures(bytes: Uint8Array): Pictures | null {
  const count = 8 + SUPPLY_COUNT + DINOSAURS.length;
  const sizes = LINES.length * 48;
  let at = sizes + count * 2;
  if (bytes.length < at) return null;
  const all: Picture[] = [];
  for (let i = 0; i < count; i++) {
    const [w, h] = [bytes[sizes + i * 2], bytes[sizes + i * 2 + 1]];
    if (at + w * h > bytes.length) return null;
    all.push({ w, h, px: bytes.subarray(at, at + w * h) });
    at += w * h;
  }
  const colours = Array.from({ length: LINES.length * 16 }, (_, i) => (bytes[i * 3] << 16) | (bytes[i * 3 + 1] << 8) | bytes[i * 3 + 2]);
  return { colours, weapons: all.slice(0, 8), supplies: all.slice(8, 8 + SUPPLY_COUNT), dinosaurs: all.slice(8 + SUPPLY_COUNT) };
}
