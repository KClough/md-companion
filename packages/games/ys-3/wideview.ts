// Ys III frames a 256 by 128 playfield with sprites on the left and the window
// on the right. Extend the picture *inside* that frame, leaving its centre intact.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { WideRenderer, wideRenderer } from "../../wideview/render.ts";
import { u16, s16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";

// The cartridge's own table of its 140 areas, 36 bytes each: layouts, tiles, colours, limits.
export const AREAS = 0x298f4;
/** Two words an area: what moves its far picture each frame, and what paints a new column of it. */
const FAR_MOVES = 0x31ce;

/** How an area's far picture goes on past the sides. */
type Far =
  /** Painted a column at a time from the layout in work RAM; the rows above `top` never move. */
  | { kind: "map"; top: number }
  /** The whole plane, 512 pixels round. */
  | { kind: "plane" }
  /** One screen held four times over for its moving lights: stay on the copy being shown. */
  | { kind: "copies" }
  /** A picture that ends at `end`; it goes on as its own reflection. `still` does so only on rows that do not move. */
  | { kind: "ends"; end: number; still?: boolean };

export function farPicture(rom: Uint8Array, id: number): Far {
  const moves = u16(rom, FAR_MOVES + 4 * id);
  const paints = u16(rom, FAR_MOVES + 4 * id + 2);
  const whole = u16(rom, AREAS + 36 * id + 20) & 1;
  if (moves === 0x340e || moves === 0x3938 || moves === 0x3a12) return { kind: "copies" };
  if (moves === 0x39ec || moves === 0x3b68) return { kind: "ends", end: 384 };
  if (moves === 0x3ad6) return { kind: "ends", end: 256, still: true };
  if (moves === 0x33fe && !whole) return { kind: "ends", end: 256 };
  if (whole || paints === 0x44ea) return { kind: "plane" };
  return { kind: "map", top: paints === 0x44ac ? 5 : paints === 0x44da ? 13 : 0 };
}

const SCENES = ["", "town", "approach", "mine", "shaft", "mine-lower"];

/** The program's own place while it waits for the next picture: walking, talking, or leaving by a way on. */
export function playing(g: Genesis): boolean {
  const sp = g.cpu.r[15] & 65535;
  const from = u32(g.ram, 0xffdc);
  if ((sp === 0xffd8 && from === 0xe6a) || (sp <= 0xffdc && from === 0x110e)) return true;
  const leaves = u32(g.ram, 0xffda);
  return sp <= 0xffda && (leaves === 0x124e || leaves === 0x12dc);
}

/** The area on screen when more of it can be shown, else -1. */
function room(g: Genesis): number {
  const { ram, rom } = g;
  const id = u16(ram, 0xe236);
  const area = AREAS + 36 * id;
  if (id >= 140 || u32(ram, 0xe22e) !== u32(rom, area)) return -1;
  // Bit 4 keeps the picture from scrolling sideways: a house, a cell or a scene of one screen. With
  // bit 0 of the other the things on screen are not placed by the scroll.
  if (ram[0xe239] & 16 || ram[0xe1f3] & 1) return -1;
  if (u16(ram, 0xe242) < u16(ram, 0xe246) + 16) return -1;
  if (g.vdp.reg[11] & 4 || (g.vdp.reg[11] & 3) === 1 || g.vdp.reg[16] !== 0x11) return -1;
  return id;
}

/** Video address of one line's two sideways scroll words. */
function scrollAt(g: Genesis, y: number): number {
  const mode = g.vdp.reg[11] & 3;
  return 0xbc00 + 4 * (mode === 3 ? y : mode === 2 ? y & ~7 : 0);
}

// Where in the room a plane's scroll counts from. The routine at $FD08 places people by eight
// times the camera column plus the scroll's last three bits. The loader at $19C4 clears the scroll
// and keeps the column, and $41EC, $42AA, $43B0 and $4420 step the two together, so what is left
// after taking the whole scroll away is the column the room was entered (or redrawn) at.
function entry(ram: Uint8Array, column: number, scrolled: number) {
  return 8 * u16(ram, column) + (u16(ram, scrolled) & 7) - s16(ram, scrolled);
}

// The picture trails the scroll by a few pixels. Further apart, a new room has not reached the
// screen yet and its place is not known.
function settled(g: Genesis) {
  const shown = 32 - s16(g.vdp.vram, scrollAt(g, 32));
  return Math.abs(((s16(g.ram, 0xd8c4) - shown) << 16) >> 16) <= 16;
}

/** In the caves without a light the game leaves the ground out of the picture. */
export const unlit = (ram: Uint8Array) => (ram[0xe1f3] & 128) !== 0;

/** Is it this area's ground that is on screen? A talk covers part of it, another picture all of it. */
function groundShown(g: Genesis, at: Place): boolean {
  const { ram } = g;
  const { vram } = g.vdp;
  if (unlit(ram)) return true;
  const left = 32 - s16(vram, scrollAt(g, 32));
  const top = u16(ram, 0xdc48) >> 3;
  const shift = u16(ram, 0xe27a);
  let same = 0;
  for (let i = 0; i < 60; i++) {
    const x = left + 8 + 8 * ((i * 7) % 30);
    const y = top + ((i * 5) % 15);
    const cell = u16(vram, 0xc000 + (y & 63) * 128 + ((x >> 3) & 63) * 2);
    if (((cell ^ foreground(ram, (x + at.ground) >> 3, y, shift)) & 0xf8ff) === 0) same++;
  }
  return same >= 24;
}

export function foreground(ram: Uint8Array, x: number, y: number, shift = 8): number {
  // Bits 9 and 10 of the room word are the game's own marks, not part of the displayed tile number.
  return u16(ram, y * (2 << shift) + x * 2) & 0xf9ff;
}

interface Place {
  /** Room pixel at the left of the opening when each plane's scroll is zero. */
  ground: number;
  distance: number;
  /** Room pixel people are placed from. */
  x: number;
  y: number;
}

interface Piece {
  x: number;
  y: number;
  width: number;
  height: number;
  tile: number;
}

/** The pieces of the picture a thing shows now, front first; `a` is its record in work RAM. */
export function bodyOf(ram: Uint8Array, rom: Uint8Array, a: number): Piece[] {
  const pieces: Piece[] = [];
  const faces = u32(ram, a + 42);
  if (!faces || faces + 8 > rom.length) return pieces;
  const frames = u32(rom, faces + (ram[a]! & 1) * 4);
  const frame = frames + 4 * u16(ram, a + 40);
  if (!frames || frame + 4 > rom.length) return pieces;
  const start = u32(rom, frame);
  if (!start) return pieces;
  for (let p = start + 8; p + 8 <= rom.length && p <= start + 128; p += 8) {
    const size = rom[p + 4]!;
    pieces.push({
      x: s16(ram, a + 6) + s16(ram, a + 14) + s16(rom, p) - 128,
      y: s16(ram, a + 10) + s16(ram, a + 18) + s16(rom, p + 2) - 128,
      width: 8 * (1 + ((size >> 2) & 3)),
      height: 8 * (1 + (size & 3)),
      tile: u16(rom, p + 6),
    });
    if (size & 128) break;
  }
  return pieces;
}

// The object drawer at $F46E selects a facing table then a frame. Its call to
// $207C skips an eight-byte box and emits pieces until bit 15 of size is set.
// With `far`, only those the game leaves out because they stand too far off.
export function objects(g: Genesis, far = false): Piece[] {
  const { ram, rom } = g;
  const pieces: Piece[] = [];
  const camera = 8 * u16(ram, 0xe23a) + (u16(ram, 0xd8c4) & 7);
  for (let a = 0xe300; a <= 0xe882; a += 94) {
    if ((ram[a] & 0x84) !== 0x80 || ram[a + 2] & 4 || (ram[a + 2] & 1 && ram[0xe1f1] & 16)) continue;
    // Bit 6 marks a defeated enemy. $F53A blinks it for 60 frames, then leaves it undrawn. The
    // count at +46 has already moved on by one since the picture on screen was made.
    if (ram[a] & 64 && (!(ram[a + 47] & 1) || u16(ram, a + 46) > 60)) continue;
    if (far) {
      const away = ((s16(ram, a + 6) + s16(ram, a + 14) - camera) << 16) >> 16;
      if (ram[a + 1] & 1 || (away >= -32 && away <= 288)) continue;
    }
    pieces.push(...bodyOf(ram, rom, a));
  }
  return pieces;
}

const boxed = (x: number, y: number, size: number, tile: number): Piece => ({
  x,
  y,
  width: 8 * (1 + ((size >> 2) & 3)),
  height: 8 * (1 + (size & 3)),
  tile,
});

/** Posts and rails of the ground that hide whoever passes behind them ($2094): those with somebody there. */
export function posts(ram: Uint8Array, people: Piece[]): Piece[] {
  const front: Piece[] = [];
  if (ram[0x2005] === 255 || !(u16(ram, 0x2000) | u16(ram, 0x2002))) return front;
  for (let a = 0x2000; a < 0x2800 && u16(ram, a) !== 0xffff; a += 8) {
    const post = boxed(8 * u16(ram, a), 8 * u16(ram, a + 2), ram[a + 6], u16(ram, a + 4) & 0x79ff);
    const { x, y, width, height } = post;
    if (people.some((p) => p.x < x + width && x < p.x + p.width && p.y < y + height && y < p.y + p.height)) front.push(post);
  }
  return front;
}

/** Areas with candles in their walls: where each one's list of seven columns stands. */
const CANDLES: Record<number, number> = { 35: 0x4038, 36: 0x4046, 41: 0x4054, 44: 0x4062, 45: 0x4070, 46: 0x407e, 50: 0x408c };

/**
 * Everything the sides may need, front first, in room pixels: what the game has just put in its own
 * list for the coming picture (it cuts the list only when it hands it to the video chip), things
 * standing further off than it looks, and the few pieces it lays straight into the sprite table.
 */
function sidePieces(g: Genesis, id: number, at: Place): Piece[] {
  const { ram, rom } = g;
  const pieces: Piece[] = [];
  // Where the far picture has no scenery the game forgets the list's end once it is used ($44F8);
  // there every thing is worked out from its record.
  const scenery = ram[0x3807] !== 255;
  const end = Math.min(u32(ram, 0xe19c) & 65535, 0xe19c);
  for (let a = 0xdf1c; a < end; a += 8)
    pieces.push(boxed(at.x + s16(ram, a) - 160, at.y + s16(ram, a + 2) - 160, ram[a + 6], u16(ram, a + 4)));
  pieces.push(...objects(g, scenery));
  pieces.unshift(...posts(ram, pieces));
  // Scenery of the far picture ($44EC).
  if (scenery)
    for (let a = 0x3802; a < 0x4002 && !(ram[a] & 128); a += 8)
      pieces.push(
        boxed(
          at.x + 8 * (s16(ram, a) - s16(ram, 0xe23e)) - (ram[0xd8c7] & 7),
          at.y + 8 * (s16(ram, a + 2) - s16(ram, 0xe240)) - (ram[0xdc4b] & 7),
          ram[a + 6],
          (u16(ram, a + 4) + 0x100) & 0x7fff,
        ),
      );
  // The glow of the candles, every other one a frame ($3F64).
  const candles = CANDLES[id];
  if (candles) for (let i = ram[0xe1f6] & 1; i < 7; i += 2) pieces.push(boxed(8 * u16(rom, candles + 2 * i), at.y + 72, 10, 0x6080));
  // The columns of the last halls ($4102).
  if (id === 130)
    for (let x = at.x - 432 - (ram[0xd8c7] & 63); x < at.x + 700; x += 64)
      pieces.push(boxed(x, at.y + 16, 14, 0x6150), boxed(x + 8, at.y + 40, 7, 0x615c), boxed(x + 8, at.y + 72, 7, 0x615c));
  return pieces;
}

/** A place past the ends of a picture, folded back into it. */
function folded(x: number, from: number, to: number): number {
  const width = to - from;
  const at = (((x - from) % (2 * width)) + 2 * width) % (2 * width);
  return from + (at < width ? at : 2 * width - 1 - at);
}

// Use the renderer's own tile, priority and palette readers.
export class Lines extends WideRenderer {
  /** For the tests: draw the console's own opening the same way, to hold the two against each other. */
  static whole = false;
  static draw(r: Lines, g: Genesis, y: number, far: Far, at: Place, pieces: Piece[], edges: boolean) {
    const { left, pixels, outWidth: width } = r;
    const row = y * width;
    const inset = Math.max(0, Math.ceil((width - r.seenWidth) / 2));
    if (inset >= left) return;
    const middle = row + left;
    if (y >= 176) {
      if (edges) {
        pixels.copyWithin(row + inset, middle, middle + 208);
        pixels.copyWithin(row + width - inset - 112, middle + 208, middle + 320);
        pixels.fill(r.black, row + inset + 208, row + width - inset - 112);
      }
      return;
    }
    if (y < 16) return;
    pixels.copyWithin(row + inset, middle, middle + 32);
    pixels.copyWithin(row + width - inset - 32, middle + 288, middle + 320);
    if (y < 32 || y >= 160) {
      for (let i = inset + 32; i < left + 32; i++) {
        pixels[row + i] = pixels[middle + 32 + (i & 31)];
        pixels[row + width - 1 - i] = pixels[middle + 287 - (i & 31)];
      }
      return;
    }
    const { ram } = g;
    const { vram, vsram } = g.vdp;
    const line = scrollAt(g, y);
    const camera = at.ground + 32 - s16(vram, line);
    const back = s16(vram, line + 2);
    const minX = 8 * u16(ram, 0xe246);
    const limit = 256 + 8 * u16(ram, 0xe242);
    const shift = u16(ram, 0xe27a);
    const py = (y + vsram[0]) & 511;
    const cy = py >> 3;
    const fy = py & 7;
    const by = (y + vsram[1]) & 511;
    const bcy = by >> 3;
    const bfy = by & 7;
    const dark = unlit(ram);
    const back0 = g.vdp.reg[7] & 63;
    // Lights are drawn with the video chip's shadow and highlight.
    const shades = (g.vdp.reg[12] & 8) !== 0;
    const fixed = far.kind === "map" && bcy < far.top;
    const ends = far.kind === "ends" && (!far.still || back === 32) ? far.end : 0;
    const from = 8 * (u16(ram, 0xe246) >> 1);
    const to = 8 * ((u16(ram, 0xe242) >> 1) + 32);
    const active = pieces.filter((p) => y - 32 + at.y >= p.y && y - 32 + at.y < p.y + p.height);
    for (let i = inset + 32; i < width - inset - 32; i++) {
      if (i === left + 32 && !Lines.whole) i += 256;
      const screen = i - left - 32;
      const x = screen + camera;
      if (x < minX || x >= limit) {
        pixels[row + i] = r.black;
        continue;
      }
      const a = dark ? 0 : foreground(ram, x >> 3, cy, shift);
      let bx: number;
      let b: number;
      if (far.kind === "map") {
        // Only one screen of the distant sky was painted.
        bx = fixed ? folded(screen, 0, 256) : folded(screen + at.distance + 32 - back, from, to);
        b = u16(ram, 0x2802 + (bcy & 15) * 256 + ((bx >> 3) & 127) * 2) & 0xf9ff;
      } else {
        bx = 32 + (far.kind === "copies" ? screen & 255 : screen) - back;
        if (ends) bx = folded(bx, 0, ends);
        b = u16(vram, 0xe000 + (bcy & 63) * 128 + ((bx >> 3) & 63) * 2);
      }
      const pa = a && r.tilePixel(a, x & 7, fy);
      const pb = r.tilePixel(b, bx & 7, bfy);
      const ca = (pa && pa | ((a >> 9) & 0x30)) | ((a >> 8) & 128);
      const cb = (pb && pb | ((b >> 9) & 0x30)) | ((b >> 8) & 128);
      let sprite = 0;
      for (const piece of active) {
        // The console draws people from the newest camera, a little ahead of the ground.
        let dx = screen + at.x - piece.x;
        let dy = y - 32 + at.y - piece.y;
        if (dx < 0 || dx >= piece.width) continue;
        const tile = piece.tile;
        if (tile & 0x800) dx = piece.width - 1 - dx;
        if (tile & 0x1000) dy = piece.height - 1 - dy;
        const entry = (tile & 0x7ff) + (dx >> 3) * (piece.height >> 3) + (dy >> 3);
        const pen = r.tilePixel(entry, dx & 7, dy & 7);
        if (pen) {
          sprite = pen | ((tile >> 9) & 0x30) | ((tile >> 8) & 128);
          break;
        }
      }
      const index = shades ? r.shIndex(sprite, ca, cb, back0) : r.front(sprite, ca, cb);
      pixels[row + i] = r.rgb[index < 0 ? back0 : index];
    }
  }
}

export function wideView(g: Genesis): WideViewRules {
  const renderer = wideRenderer(g);
  let id = -1;
  let held = 0;
  let far: Far = { kind: "plane" };
  const at: Place = { ground: 0, distance: 0, x: 0, y: 0 };
  let pieces: Piece[] = [];
  const view: WideViewRules = {
    viewWidth: 320,
    viewHeight: 224,
    movesPanels: true,
    panelsAtEdges: true,
    forceConsole: false,
    scene: "console",
    beforeFrame() {
      if (!renderer) return false;
      const now = !view.forceConsole && view.viewWidth > 320 ? room(g) : -1;
      // Now and then the game has not finished its turn when the picture is due, and is nowhere we
      // know: the last picture stays for those few frames, or its size would jump.
      const late = now >= 0 && now === id && !playing(g) && held < 4 && groundShown(g, at);
      held = late ? held + 1 : 0;
      if (!late) {
        const last = id;
        id = now >= 0 && playing(g) && settled(g) ? now : -1;
        if (id >= 0) {
          at.ground = entry(g.ram, 0xe23a, 0xd8c4);
          at.distance = entry(g.ram, 0xe23e, 0xd8c6);
          if (!groundShown(g, at)) id = -1;
        }
        // Until the game's new list is ready for the video chip the old one is shown again, and so
        // are our pieces.
        if (id >= 0 && (g.ram[0xe1f0] & 8 || last !== id)) {
          far = farPicture(g.rom, id);
          at.x = at.ground + s16(g.ram, 0xd8c4);
          at.y = u16(g.ram, 0xdc48);
          pieces = sidePieces(g, id, at);
        }
      }
      view.scene = id < 0 ? "console" : SCENES[id] || "area";
      renderer.around = "none";
      const extra = id < 0 ? 0 : view.viewWidth - 320;
      return renderer.setView(extra >> 1, extra - (extra >> 1), 0, 0);
    },
  };
  if (renderer) {
    const draw = renderer.renderLine.bind(renderer);
    let visible = false;
    renderer.renderLine = (y) => {
      draw(y);
      if (y === 0) visible = id >= 0 && !isDark(g);
      if (visible && g.vdp.reg[1] & 64) Lines.draw(renderer, g, y, far, at, pieces, view.panelsAtEdges);
    };
  }
  return view;
}
