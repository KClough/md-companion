// A second, separate drawing of Monster World IV's two layers, for checking the wide view's sides
// pixel by pixel. It shares no code with the wide view: it reads the layer records, block maps and
// metatiles from work RAM as the RAM notes describe them, the tile pictures and scroll values from
// video memory, and puts the two planes together by the console's priority order. Sprites are not
// drawn: pixels under any sprite's rectangle are left out, and so is every place where neither room
// goes on, as there is nothing to compare with. Not a test file itself.

import type { Genesis } from "../../../machine/src/genesis.ts";

const word = (bytes: Uint8Array, at: number) => (bytes[at] << 8) | bytes[at + 1];

/** What a picture is made from, taken before the frame is run: the frame is drawn from these. */
export interface Before {
  ram: Uint8Array;
  vram: Uint8Array;
  reg: Uint8Array;
  vsram: number[];
}
export function before(m: Genesis): Before {
  return {
    ram: m.ram.slice(),
    vram: m.vdp.vram.slice(),
    reg: Uint8Array.from(m.vdp.reg),
    vsram: [m.vdp.vsram[0] & 0x3ff, m.vdp.vsram[1] & 0x3ff],
  };
}

interface Layer {
  blocks: number;
  stride: number;
  wide: number;
  high: number;
  cameraX: number;
  cameraY: number;
  wraps: boolean;
}
/** The record of layer 0 (foreground) or 1 (background), whatever its status byte says. */
function layer(ram: Uint8Array, n: number): Layer {
  const at = n * 4;
  return {
    blocks: word(ram, 0xc724 + at),
    stride: 8 << ram[0xc717 + at],
    wide: word(ram, 0xc72e + at) - 0x1000 + 1,
    high: word(ram, 0xc730 + at) - 0x1000 + 1,
    cameraX: word(ram, 0xc73a + at) - 0x1000,
    cameraY: word(ram, 0xc746 + at) - 0x1000,
    wraps: n === 1 && (ram[0xc716 + at] & 3) !== 0,
  };
}

/** The name-table entry at a pixel of a layer's own world, or -1 outside the layer. */
function entryAt(ram: Uint8Array, l: Layer, x: number, y: number): number {
  if (l.wraps) x = ((x % l.wide) + l.wide) % l.wide;
  if (x < 0 || y < 0 || x >= l.wide || y >= l.high) return -1;
  const block = word(ram, (l.blocks + ((y >> 4) * l.stride + (x >> 4)) * 2) & 0xffff);
  const quarter = ((y >> 3) & 1) * 2 + ((x >> 3) & 1);
  return word(ram, 0x4000 + (block & 0x3ff) * 8 + quarter * 2) | (block & 0x8000);
}

/** Cells by which the game's circle, read once a frame, may lie beside the one in the picture. */
const SLACK = 3;

/**
 * The game's own circle at a lit door, followed from frame to frame by its words in work RAM: the
 * centre ($CC4A, $CC4C) and the radius ($CC44). It says which room may be shown past a wall.
 */
export class Circle {
  private readonly opening: boolean;
  private last = -1;
  private started = false;
  private x = 0;
  private y = 0;
  private radius = 0;
  /** The farthest cell of the console's picture from the centre: a closing circle is seen only from there on. */
  private reach = 0;
  private over = false;

  /** `opening`: a door taken with Up, whose circle grows; else one that closes. */
  constructor(opening: boolean) {
    this.opening = opening;
  }

  /** Once before every frame of the door. */
  next(ram: Uint8Array): void {
    const radius = word(ram, 0xcc44) / 8;
    const changed = this.last >= 0 && radius !== this.last;
    this.last = radius;
    if (changed && ram[0xc716] === 0x80) this.started = true;
    if (!this.started) return;
    this.x = ((word(ram, 0xcc4a) - 0x1000) >> 3) - 0.5;
    this.y = ((word(ram, 0xcc4c) - 0x1000) >> 3) - 0.5;
    // Past the console's picture an opening circle goes on at its own rate, a cell a frame.
    this.radius = changed || !this.opening ? radius : this.radius + 1;
    this.over = !this.opening && ram[0xc716] === 0xc0;
    const left = (word(ram, 0xc73a) - 0x1000) >> 3;
    const top = ((word(ram, 0xc746) - 0x1000) >> 3) + 4;
    this.reach = Math.hypot(Math.max(this.x - left, left + 31 - this.x), Math.max(this.y - top, top + 23 - this.y));
  }

  /** Which rooms the picture may show at a place: 1 the old one, 2 the new one, 3 either. `wide`, `high`: the new room's size. */
  rooms(x: number, y: number, wide: number, high: number): number {
    if (!this.started) return 1;
    if (this.over) return 2;
    if (!this.opening) {
      if (this.radius > this.reach - SLACK - 1) return 3;
      const far = Math.hypot((x >> 3) - this.x, (y >> 3) - this.y);
      return (far <= this.radius + SLACK ? 1 : 0) | (far >= this.radius - SLACK ? 2 : 0);
    }
    let far = Math.hypot((x >> 3) - this.x, (y >> 3) - this.y);
    // Past the new room's wall or floor all turns black at once, when the circle reaches it.
    if (x >= wide) far = Math.min(far, (wide >> 3) - this.x);
    if (y >= high) far = Math.min(far, (high >> 3) - this.y);
    return (far >= this.radius - SLACK ? 1 : 0) | (far <= this.radius + SLACK ? 2 : 0);
  }
}

/** The palette entry (0 to 63) of one pixel of a tile, or 0 for a see-through pixel. */
function texel(vram: Uint8Array, entry: number, x: number, y: number): number {
  const px = entry & 0x0800 ? 7 - (x & 7) : x & 7;
  const py = entry & 0x1000 ? 7 - (y & 7) : y & 7;
  const pair = vram[(entry & 0x7ff) * 32 + py * 4 + (px >> 1)];
  const colour = px & 1 ? pair & 15 : pair >> 4;
  return colour ? ((entry >> 13) & 3) * 16 + colour : 0;
}

/** Rectangles of every sprite in the list of one copy of video memory, in the console picture's own coordinates. */
function spriteBoxes(vram: Uint8Array, reg: Uint8Array): [number, number, number, number][] {
  const table = (reg[5] & 0x7f) << 9;
  const boxes: [number, number, number, number][] = [];
  let index = 0;
  for (let n = 0; n < 80; n++) {
    const at = table + index * 8;
    const y = (word(vram, at) & 0x3ff) - 128;
    const x = (word(vram, at + 6) & 0x1ff) - 128;
    const size = vram[at + 2] & 15;
    boxes.push([x, y, x + ((size >> 2) + 1) * 8, y + ((size & 3) + 1) * 8]);
    index = vram[at + 3] & 0x7f;
    if (index === 0) break;
  }
  return boxes;
}

export interface SideCheck {
  /** Pixels beside the console's picture that were compared. */
  checked: number;
  /** Of those, pixels that are neither the old room's picture nor the new one's. */
  wrong: number;
  /** Pixels that can only be the old room's, and only the new one's. */
  old: number;
  fresh: number;
  /** Pixels left out: under a sprite's rectangle, or outside a layer. */
  skipped: number;
  /** The first few wrong pixels, as places in the wide picture. */
  where: [number, number][];
}

/**
 * Compares the part of a wide picture that lies beside (and above and below) the console's own
 * with the two layers drawn here, each from `now` or from `old`: work RAM of the room being left
 * (a door sets the priority bit of its foreground cells, so that reading counts too), or of
 * several rooms when a second door begins before the first one's wipe has crossed the sides.
 * The top 32 lines of the picture hold the status panels and are not compared. The game sends
 * its moving tiles and the background's scroll at some line of the frame, and the wide view
 * reads the room's blocks while the frame is drawn, so a pixel may show each of those as it was
 * before the frame or as it is after it.
 * Where one of the two rooms has ended and the other goes on, the picture is black or the other
 * room's by the game's own circle (`circle`). Without it black is no room's there, and a place past
 * the new room is left out.
 */
export function checkSides(
  m: Genesis,
  now: Before,
  old: Uint8Array | readonly Uint8Array[],
  rgb: Uint32Array,
  list = 8,
  circle: Circle | null = null,
): SideCheck {
  const r = m.renderer!;
  const out: SideCheck = { checked: 0, wrong: 0, old: 0, fresh: 0, skipped: 0, where: [] };
  const cols = now.reg[12] & 1 ? 320 : 256;
  const a = layer(now.ram, 0);
  const olds = (old instanceof Uint8Array ? [old] : old).map((ram) => ({ ram, a: layer(ram, 0), b: layer(ram, 1) }));
  const b = layer(now.ram, 1);
  // For a frame or two of a door the background's record is without its wrap bits, with the plane still scrolled as before.
  if ((now.ram[0xc71a] & 0x40) === 0 && olds.some((room) => room.b.wraps && room.b.blocks === b.blocks && room.b.stride === b.stride))
    b.wraps = true;
  // The game sends its sprite list at some line of the frame: the list before it and the list after it both count.
  const under = new Uint8Array(r.outWidth * r.outHeight);
  for (const [x0, y0, x1, y1] of [...spriteBoxes(now.vram, now.reg), ...spriteBoxes(m.vdp.vram, m.vdp.reg)])
    for (let y = Math.max(0, y0 + r.top); y < Math.min(r.outHeight, y1 + r.top); y++)
      under.fill(1, y * r.outWidth + Math.max(0, x0 + r.left), y * r.outWidth + Math.max(0, Math.min(r.outWidth, x1 + r.left)));
  const hTable = (now.reg[13] & 0x3f) << 10;
  const hMode = now.reg[11] & 3;
  const backdrop = now.reg[7] & 0x3f;
  const late = m.vdp.vram;
  // Tiles whose picture the game changed during the frame: only those are also read as they are after it.
  const redrawn = new Uint8Array(2048);
  for (let at = 0; at < 0x10000; at++) if (now.vram[at] !== late[at]) redrawn[at >> 5] = 1;
  // One pixel's candidates: foreground entries (the first `fresh` of them the new room's) and background entries.
  const fronts: number[] = [];
  const backs: number[] = [];
  const signed = (n: number, size: number) => ((n + size / 2) & (size - 1)) - size / 2;
  // How far each plane's scroll moved during the frame: the picture may show it either way.
  const moveAy = signed((m.vdp.vsram[0] & 0x3ff) - now.vsram[0], 1024);
  const moveBy = signed((m.vdp.vsram[1] & 0x3ff) - now.vsram[1], 1024);
  for (let oy = 32; oy < r.outHeight; oy++) {
    const line = oy - r.top;
    const scrollLine = Math.max(0, Math.min(223, line));
    const hRow = hMode === 0 ? 0 : hMode === 3 ? scrollLine : scrollLine & ~7;
    const ha = word(now.vram, hTable + hRow * 4) & 0x3ff;
    const hb = word(now.vram, hTable + hRow * 4 + 2) & 0x3ff;
    const moveAx = -signed((word(late, hTable + hRow * 4) & 0x3ff) - ha, 1024);
    const moveBx = -signed((word(late, hTable + hRow * 4 + 2) & 0x3ff) - hb, 1024);
    for (let ox = 0; ox < r.outWidth; ox++) {
      const sx = ox - r.left;
      if (sx >= 0 && sx < cols && line >= 0 && line < 224) continue;
      if (under[oy * r.outWidth + ox]) {
        out.skipped++;
        continue;
      }
      const shown = r.pixels[oy * r.outWidth + ox];
      const black = (shown & 0xffffff) === 0;
      let isNew = false;
      let isOld = false;
      let outside = false;
      // Each plane's scroll as before the frame or as after it, the one apart from the other; tiles
      // likewise; the new room's blocks likewise.
      const movedA = moveAx !== 0 || moveAy !== 0;
      const movedB = moveBx !== 0 || moveBy !== 0;
      for (let timing = 0; timing < 4 && !outside; timing++) {
        const lateA = (timing & 1) !== 0;
        const lateB = (timing & 2) !== 0;
        if ((lateA && !movedA) || (lateB && !movedB)) continue;
        const ax = a.cameraX + sx + (lateA ? moveAx : 0);
        const ay = a.cameraY + line + (lateA ? moveAy : 0);
        const pastNew = ax >= a.wide || ay >= a.high;
        if (ax < 0 || ay < 0 || (pastNew && !(circle && olds.some((room) => ax < room.a.wide && ay < room.a.high)))) {
          outside = true;
          break;
        }
        const may = circle ? circle.rooms(ax, ay, a.wide, a.high) : 0;
        if (pastNew && may & 2 && black) isNew = true;
        const bx = b.wraps ? sx - hb + (lateB ? moveBx : 0) : b.cameraX + sx + (lateB ? moveBx : 0);
        const by = b.cameraY + line + (lateB ? moveBy : 0);
        const eNew = pastNew ? 0 : entryAt(now.ram, a, ax, ay);
        const eNewLate = pastNew ? 0 : entryAt(m.ram, a, ax, ay);
        const eBack = entryAt(now.ram, b, bx, by);
        if (eBack < 0 || eNew < 0 || eNewLate < 0) {
          outside = true;
          break;
        }
        // The foreground: the new room's cell before the frame and after it, then each old room's
        // with its priority bit as it was and set. The background: the game's own blocks, or an
        // old room's at the same place.
        fronts.length = 0;
        backs.length = 0;
        if (!pastNew) fronts.push(eNew);
        if (eNewLate !== eNew) fronts.push(eNewLate);
        const fresh = fronts.length;
        backs.push(eBack);
        let again = redrawn[eNew & 0x7ff] | redrawn[eNewLate & 0x7ff] | redrawn[eBack & 0x7ff];
        for (const room of olds) {
          const ea = entryAt(room.ram, room.a, ax, ay);
          if (pastNew && !(may & 1)) continue; // the circle has reached the new room's wall: black only
          if (ea >= 0) {
            fronts.push(ea);
            if (!(ea & 0x8000)) fronts.push(ea | 0x8000);
            again |= redrawn[ea & 0x7ff];
          } else if (may & 1 && black) isOld = true; // past the walls of a smaller old room
          const eb = room.b.blocks === b.blocks && room.b.stride === b.stride ? entryAt(room.ram, b, bx, by) : -1;
          if (eb >= 0 && !backs.includes(eb)) {
            backs.push(eb);
            again |= redrawn[eb & 0x7ff];
          }
        }
        for (let pass = 0; pass <= again; pass++) {
          const tiles = pass ? late : now.vram;
          for (const eb of backs) {
            const pb = texel(tiles, eb, bx, by);
            for (let i = 0; i < fronts.length; i++) {
              const ea = fronts[i];
              const pa = texel(tiles, ea, ax, ay);
              const index = pa && (ea & 0x8000 || !(eb & 0x8000) || !pb) ? pa : pb || pa || backdrop;
              if (shown !== rgb[index]) continue;
              if (i < fresh) isNew = true;
              else isOld = true;
            }
          }
        }
      }
      if (outside) {
        out.skipped++;
        continue;
      }
      out.checked++;
      if (!isNew && !isOld) {
        if (out.wrong++ < list) out.where.push([ox, oy]);
      } else if (!isNew) out.old++;
      else if (!isOld) out.fresh++;
    }
  }
  return out;
}

/** How many pixels of the console's own picture, below its status bar, differ between a wide frame and the same frame on a console-sized machine. */
export function middleDiffers(wide: Genesis, plain: Genesis): number {
  const w = wide.renderer!;
  const p = plain.renderer!;
  let differ = 0;
  for (let y = 32; y < 224; y++)
    for (let x = 0; x < p.outWidth; x++) if (w.pixels[(y + w.top) * w.outWidth + x + w.left] !== p.pixels[y * p.outWidth + x]) differ++;
  return differ;
}
