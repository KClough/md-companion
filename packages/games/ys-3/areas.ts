// The 140 areas of Ys III as the cartridge lists them: where each way on leads, which chests stand where,
// what each is called here, and the shortest way from one to another. Read only, from the player's own
// cartridge and work RAM. It names places of the story.

import { s16, u16, u32 } from "../shared/bytes.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch, cramBrightnessSum, cramPaletteRgb } from "../shared/artmap.ts";
import { isDark } from "../shared/fog.ts";
import { AREAS, bodyOf, farPicture, foreground, playing, unlit } from "./wideview.ts";

export const AREA_COUNT = 140;
/** Two bytes an area: where its ways on are listed, 12 bytes each, ended by a byte with bit 7. */
const WAYS = 0x4800;
/** Four bytes an area: the routine that puts its people, foes and chests there. */
const THINGS_OF = 0xdf2a;
/** Four bytes a kind of thing: its routine. */
const KIND = 0xf72a;
/** The routine all chests end in, and one byte a thing Adol may own (bit 7). */
const CHEST = 0xfd46;
const OWNED = 0xe2b6;

export const flag = (ram: Uint8Array, at: number, bit: number): boolean => (ram[at]! & (1 << bit)) !== 0;
export const has = (ram: Uint8Array, thing: number): boolean => (ram[OWNED + thing]! & 0x80) !== 0;

export interface Way {
  from: number;
  to: number;
  /** Where the sign stands, in pixels of the area. */
  x: number;
  y: number;
  /** A fall that cannot be climbed back. */
  fall: boolean;
  /** False while something in the story still bars it. */
  open?: (ram: Uint8Array) => boolean;
}

/** Ways the program sends on by a number of its own ($1376), and what each waits for ($47AC). */
const SPECIAL: Record<number, { to: number; open?: (ram: Uint8Array) => boolean }> = {
  1: { to: 25, open: (r) => flag(r, 0xe2ec, 2) },
  2: { to: 26, open: (r) => has(r, 25) },
  3: { to: 79 },
  4: { to: 78 },
  5: { to: 109, open: (r) => has(r, 31) },
  6: { to: 105, open: (r) => flag(r, 0xe2f0, 3) },
};
/** Ways barred inside an area until something is done there. */
const BARRED: Record<string, (ram: Uint8Array) => boolean> = {
  "55-56": (r) => flag(r, 0xe2ed, 3) || has(r, 27),
  "72-78": (r) => flag(r, 0xe2ef, 3) || has(r, 29),
  "100-101": (r) => flag(r, 0xe2f0, 4) || has(r, 30),
  "111-112": (r) => flag(r, 0xe2e9, 6),
  "112-113": (r) => has(r, 32),
};
/** The travel map from the bridge: the first area of each place, and the bit of $E2E7 that puts it there. */
const TRAVEL: [to: number, bit: number][] = [
  [2, 1],
  [34, 2],
  [64, 3],
  [83, 4],
  [122, 5],
];
/** The end of the bridge that opens the travel map. */
const TRAVEL_SPOT = { x: 456, y: 96 };

/** The numbers of the cartridge's areas that are one place shown with another list of things. */
const SAME: Record<number, number> = { 77: 78, 80: 79 };

const lists = new WeakMap<Uint8Array, Way[][]>();
/** Every way on, by the area it leaves. */
export function waysOf(rom: Uint8Array): Way[][] {
  const known = lists.get(rom);
  if (known) return known;
  const raw: { from: number; to: number; box: number[]; land: { x: number; y: number }; fall: boolean; special: number }[] = [];
  for (let from = 0; from < AREA_COUNT; from++)
    for (let p = u16(rom, WAYS + 2 * from), n = 0; n < 12 && !(rom[p]! & 128); n++, p += 12) {
      const special = rom[p + 5] === 255 ? rom[p + 6]! : -1;
      const to = special < 0 ? rom[p + 5]! : (SPECIAL[special]?.to ?? -1);
      if (to < 0) continue; // the travel map
      const land = special < 0 ? { x: rom[p + 6]! + 8 * rom[p + 8]!, y: rom[p + 7]! + 8 * rom[p + 9]! } : { x: -1, y: -1 };
      raw.push({ from, to, box: [...rom.subarray(p + 1, p + 5)], land, fall: rom[p] === 4, special });
    }
  const out: Way[][] = Array.from({ length: AREA_COUNT }, () => []);
  for (const w of raw) {
    if (out[w.from]!.some((o) => o.to === w.to && Math.abs(o.x - 8 * w.box[0]!) < 24 && !w.fall)) continue;
    const [x, y, width, height] = w.box as [number, number, number, number];
    // Whoever comes back by the same way lands beside it: that says at which height of the edge it is.
    const beside = raw
      .filter((b) => b.to === w.from && b.from === w.to && b.land.x >= 0)
      .map((b) => b.land)
      .sort((a, b) => Math.abs(a.x - 8 * x) - Math.abs(b.x - 8 * x))
      .find((l) => l.y >= 8 * y && l.y <= 8 * (y + height) + 8 && Math.abs(l.x - 8 * x) < 64);
    out[w.from]!.push({
      from: w.from,
      to: w.to,
      x: 8 * x + 4 * width,
      y:
        height >= 5
          ? (beside ? beside.y : 8 * Math.min(y + height, y + 14)) - 14
          : 8 * y + 4 * height - (height === 1 && y > 2 && y < 15 ? 8 : 0),
      fall: w.fall,
      open: SPECIAL[w.special]?.open ?? BARRED[`${w.from}-${w.to}`],
    });
  }
  for (const [to, bit] of TRAVEL) out[0]!.push({ from: 0, to, ...TRAVEL_SPOT, fall: false, open: (r) => flag(r, 0xe2e7, bit) });
  lists.set(rom, out);
  return out;
}

export interface Route {
  /** The way to take out of this area. */
  next: Way;
  /** How many ways in all. */
  steps: number;
}
/** The shortest way over the areas to the nearest of `goals`, through what is open now; null when there is none or Adol is there. */
export function route(rom: Uint8Array, ram: Uint8Array, from: number, goals: readonly number[]): Route | null {
  const ways = waysOf(rom);
  const start = SAME[from] ?? from;
  if (goals.includes(start) || !ways[start]) return null;
  const seen = new Set([start]);
  let edge: Route[] = [];
  for (const w of ways[start]!) if (!w.open || w.open(ram)) edge.push({ next: w, steps: 1 });
  const at = new Map<Route, number>(edge.map((e) => [e, e.next.to]));
  while (edge.length) {
    const further: Route[] = [];
    for (const e of edge) {
      const here = at.get(e)!;
      if (goals.includes(here)) return e;
      if (seen.has(here)) continue;
      seen.add(here);
      for (const w of ways[here]!)
        if (!seen.has(w.to) && (!w.open || w.open(ram))) {
          const step = { next: e.next, steps: e.steps + 1 };
          at.set(step, w.to);
          further.push(step);
        }
    }
    edge = further;
  }
  return null;
}

/** Chests by area: the thing inside and where it stands. The area's own routine is searched for the lists it may use. */
export interface Chest {
  thing: number;
  x: number;
  y: number;
}
/** The miners' lamp stone: the one thing after the names the comparison knows. */
export const CRYSTAL = 36;
const CHEST_ROOMS = [6, 14, 17, 19, 20, 42, 97, 102, 113, 114];
const chestLists = new WeakMap<Uint8Array, Map<number, Chest[]>>();
export function chestsOf(rom: Uint8Array): Map<number, Chest[]> {
  let out = chestLists.get(rom);
  if (out) return out;
  chestLists.set(rom, (out = new Map()));
  // A chest's routine: move.b (owned byte),d7 and one or two branches to the one they share.
  const thingOf = (kind: number) => {
    const p = u32(rom, KIND + 4 * kind);
    if (p + 8 > rom.length || u16(rom, p) !== 0x1e38) return -1;
    let at = p + 4;
    for (let n = 0; n < 2 && rom[at] === 0x60; n++) at += 2 + (rom[at + 1] ? (rom[at + 1]! << 24) >> 24 : s16(rom, at + 2));
    const thing = u16(rom, p + 2) - OWNED;
    return at === CHEST && thing >= 0 && thing <= CRYSTAL ? thing : -1;
  };
  for (const area of CHEST_ROOMS) {
    const found: Chest[] = [];
    const start = u32(rom, THINGS_OF + 4 * area);
    for (let p = start; p < start + 24 && !found.length; p += 2) {
      if (u16(rom, p) !== 0x43f9) continue; // lea (list).l,a1
      let q = u32(rom, p + 2) + 8;
      const count = u16(rom, q);
      q += 2;
      for (let i = 0; i < count && i < 16; i++) {
        const thing = thingOf(u16(rom, q + 4));
        if (thing >= 0 && !found.some((c) => c.thing === thing)) found.push({ thing, x: u16(rom, q + 6), y: u16(rom, q + 8) });
        q += rom[q + 2]! & 128 ? 18 : 30;
      }
    }
    if (found.length) out.set(area, found);
  }
  return out;
}

/** Names as the two copies have them: the US cartridge's, or the fan retranslation's. */
export interface Names {
  town: string;
  mine: string;
  ruin: string;
  mountain: string;
  castle: string;
  island: string;
  mayor: string;
  mother: string;
  son: string;
  miner: string;
  host: string;
  duran: string;
  dragon: string;
  merland: string;
  king: string;
  demon: string;
}
const US: Names = {
  town: "Sarina",
  mine: "Tigre Mine",
  ruin: "Alcaino ruin",
  mountain: "Mt. Seko",
  castle: "Valestine Castle",
  island: "Demanicus Island",
  mayor: "Mayor Grady",
  mother: "Ada",
  son: "Roy",
  miner: "Harvey",
  host: "Jetai",
  duran: "Duran",
  dragon: "Giland",
  merland: "Merland",
  king: "King McGuire",
  demon: "Demanicus",
};
const FAN: Names = {
  town: "Redmont",
  mine: "Tigray Quarry",
  ruin: "Illburns Ruins",
  mountain: "Elderm Mountains",
  castle: "Valestein Castle",
  island: "Galbalan's Island",
  mayor: "Mayor Edgar",
  mother: "Aida",
  son: "Bob",
  miner: "Dewey",
  host: "Gardner",
  duran: "Dularn",
  dragon: "Guilen",
  merland: "Garland",
  king: "Lord McGuire",
  demon: "Galbalan",
};
/** Which copy it is by its own name for the ring of time. */
export const namesOf = (thingNames: readonly string[]): Names => (thingNames[17] === "Time Ring" ? US : FAN);

export function placeOf(area: number, n: Names): string {
  if (area < 2 || (area >= 28 && area <= 33) || area === 82) return n.town;
  if (area < 28) return n.mine;
  if (area < 64) return n.ruin;
  if (area < 82) return n.mountain;
  return area < 121 ? n.castle : n.island;
}
const AREA_NAMES: Record<number, string> = {
  0: "Bridge",
  1: "Street",
  2: "Hanging bridge",
  3: "First tunnel",
  4: "Shaft",
  5: "Lower tunnel",
  6: "Pendant cave",
  7: "Plank stairs",
  8: "Waterfall",
  9: "Foot of the falls",
  10: "Dome cave",
  11: "Brick room",
  12: "Guardian's hall",
  13: "Mayor's prison",
  14: "Locked door",
  15: "Old mine, entrance",
  16: "Old mine, shaft",
  17: "Crystal cave",
  18: "Old mine, gallery",
  19: "Tablet cave",
  20: "Armor cave",
  21: "Old mine, deep shaft",
  22: "Old mine, last cave",
  23: "Guardian's cave",
  24: "Storehouse door",
  25: "Behind the lock",
  26: "Storehouse",
  27: "Miner's cave",
  28: "Weapon shop",
  29: "Medicine shop",
  30: "Old woman's house",
  31: "Mayor's house",
  32: "Lodge",
  33: "Lodge",
  34: "Ruin, outside",
  35: "Candle hall",
  36: "Stair hall",
  37: "Walled garden",
  38: "Broken wall",
  39: "Slope, top",
  40: "Slope, foot",
  41: "Second hall",
  42: "Shield room",
  43: "Gallery",
  44: "Third hall",
  45: "Middle hall",
  46: "East hall",
  47: "Lava bridge",
  48: "Lava guardian",
  49: "Altar",
  50: "Hall by the altar",
  51: "Stairs out of the lava",
  52: "Lava pit",
  53: "Lava, west shelf",
  54: "Lava, first bank",
  55: "Lava flow",
  56: "Lava, long cave",
  57: "Lava, rock cave",
  58: "Lava, climb",
  59: "Lava, deep cave",
  60: "Lava, fire arcs",
  61: "Dragon's den",
  62: "Curtain hall",
  63: "Lava, high ledge",
  64: "Foothills",
  65: "Snow slope 1",
  66: "Snow slope 2",
  67: "Snow slope 3",
  68: "Snow slope 4",
  69: "Ice cave",
  70: "Frozen falls",
  71: "Hermit's cabin",
  72: "Stone statue",
  73: "Ridge 1",
  74: "Ridge 2",
  75: "Ridge 3",
  76: "Summit",
  77: "Second ice cave",
  78: "Second ice cave",
  79: "Ice guardian",
  80: "Ice guardian",
  83: "Shore",
  84: "Cellar",
  85: "Cellar, stairs",
  86: "Cellar, plants",
  87: "First hall",
  88: "Second hall",
  89: "Third hall",
  90: "Side hall",
  91: "Fourth hall",
  92: "Fork",
  93: "Upper hall",
  94: "Arcade",
  95: "Upper stairs",
  96: "Two stairs",
  97: "Shield hall",
  98: "Long hall",
  99: "Bracelet guardian",
  100: "Barrier",
  101: "Hall past the barrier",
  102: "Armor hall",
  103: "Castle yard",
  104: "Chapel",
  105: "Chapel stairs",
  106: "Dungeon, way in",
  107: "Dungeon, stairs",
  108: "Dungeon, plants",
  109: "Cells",
  110: "Dungeon, hall",
  111: "Key guardian",
  112: "Dungeon, barrier",
  113: "Clock tower 1",
  114: "Clock tower 2",
  115: "Clock tower 3",
  116: "Bell loft",
  117: "Bell arches",
  118: "Battlements",
  119: "Throne room",
  120: "Roof",
  121: "Sea",
  122: "Statue door",
  123: "Cave",
  124: "Dark cave 1",
  125: "Dark cave 2",
  126: "Dark cave 3",
  127: "Dark cave 4",
  128: "Dark cave 5",
  129: "Dark cave 6",
  130: "Red halls",
  131: "Moving steps",
  132: "Steps",
  133: "Last steps",
};
export const areaName = (area: number): string => AREA_NAMES[area] ?? "";

/** The area Adol is in and where, in its pixels; null outside play. `left` is where the picture of it begins. */
export function whereabouts(ram: Uint8Array): { area: number; x: number; y: number; left: number; width: number; height: number } | null {
  const area = u16(ram, 0xe236);
  if (area >= AREA_COUNT || !u16(ram, 0xe298)) return null;
  const column = u16(ram, 0xe23a);
  // One screen where the picture is locked, else from the first to the last the camera may reach.
  const still = (ram[0xe239]! & 16) !== 0;
  const from = still ? column : u16(ram, 0xe246);
  const to = still ? column : Math.max(from, u16(ram, 0xe242));
  if (to - from > 224) return null;
  const tall = u16(ram, 0xe27a) === 6;
  return {
    area,
    x: s16(ram, 0xe25c) + 8 * column + (u16(ram, 0xd8c4) & 7) - 8 * from,
    y: s16(ram, 0xe25e) + (tall ? u16(ram, 0xdc48) : 0),
    left: 8 * from,
    width: 8 * (to - from + 32),
    height: tall ? 512 : 128,
  };
}

/** A number for the ground as it stands: a wall that opens gives another. */
function groundSum(ram: Uint8Array): number {
  let sum = 0;
  for (let a = 0; a < 0x2000; a += 2) sum = (Math.imul(sum, 31) + (u16(ram, a) & 0xf9ff)) | 0;
  return sum >>> 0;
}

/** The area's picture in the game's own art, sent whenever Adol comes into one or its ground changes. */
export const areaWatch = artMapWatch(
  {
    areaSize: (_rom, ram) => {
      const at = whereabouts(ram);
      return at && [at.width, at.height];
    },
    areaKey: (_rom, ram) => areaKey(ram),
    layoutStamp: (_rom, ram) => u16(ram, 0xe236) * 0x10000 + (groundSum(ram) & 0xffff),
    inPlay: (g: Genesis) => {
      const id = u16(g.ram, 0xe236);
      return id < AREA_COUNT && playing(g) && u32(g.ram, 0xe22e) === u32(g.rom, AREAS + 36 * id) && !(g.ram[0xe1f3]! & 1);
    },
    // Hits flash the foes' colours, and the bars have their own: only the ground's two lines count.
    settleSum: (cram) => cramBrightnessSum(cram, 32),
    cell: (rom, ram, layer, x, y) => {
      const at = whereabouts(ram);
      if (!at) return 0;
      const column = x + at.left / 8;
      if (layer === 0) return unlit(ram) ? 0 : foreground(ram, column, y, at.height > 128 ? 6 : 8);
      const far = farPicture(rom, at.area);
      if (far.kind === "map") return u16(ram, 0x2802 + (y & 15) * 256 + ((y < far.top ? column & 31 : column) & 127) * 2) & 0xf9ff;
      let cell = far.kind === "copies" ? column & 31 : column & 63;
      let flip = 0;
      if (far.kind === "ends") {
        const wide = far.end / 8;
        const round = column % (2 * wide);
        [cell, flip] = round < wide ? [round, 0] : [2 * wide - 1 - round, 0x800];
      }
      // The game's own copy of the far plane, 32 rows; a taller one is shown twice.
      return u16(ram, 0xa8c4 + (far.kind === "copies" ? y & 15 : y & 31) * 128 + cell * 2) ^ flip;
    },
  },
  { rowsPerFrame: 2 },
);
/** A picture is told from another by its area, the screen of a house it is, and whether there is light. */
export function areaKey(ram: Uint8Array): string {
  const at = whereabouts(ram);
  return at ? `ys ${at.area} ${at.left} ${unlit(ram) ? "dark" : ""}${(groundSum(ram) & 0xffff).toString(36)}` : "";
}

export const FOE_EVENT = "ys_foe";
/** The largest a foe's small picture is, in its own dots; a larger foe is shown with every second or third dot. */
const PORTRAIT = 56;
/** A small picture of each kind of foe as it stands on the screen: sent once a kind, to tell the rows of the Foes page apart. */
function foeWatch(g: Genesis, sink: WatchFeed): GameWatch {
  /** By kind: how many dots the picture sent had. */
  let sent = new Map<number, number>();
  let frame = 0;
  return {
    reset: () => {
      sent = new Map();
    },
    afterFrame() {
      if (++frame % 20 || !playing(g) || isDark(g) || unlit(g.ram)) return;
      const { ram, rom } = g;
      for (let a = 0xe300; a <= 0xe882; a += 94) {
        const type = u16(ram, a + 4);
        // Not one beaten, struck just now (its colours flash) or without strength.
        if ((ram[a]! & 0xe0) !== 0x80 || (sent.has(type) && !(ram[a]! & 4)) || !u16(ram, a + 0x1e)) continue;
        const pieces = bodyOf(ram, rom, a);
        if (!pieces.length) continue;
        const x = Math.min(...pieces.map((p) => p.x));
        const y = Math.min(...pieces.map((p) => p.y));
        const width = Math.max(...pieces.map((p) => p.x + p.width)) - x;
        const height = Math.max(...pieces.map((p) => p.y + p.height)) - y;
        const step = Math.ceil(Math.max(width, height) / PORTRAIT);
        const [w, h] = [Math.ceil(width / step), Math.ceil(height / step)];
        const dots = new Uint8Array(w * h);
        for (const p of pieces.reverse())
          for (let j = 0; j < h; j++)
            for (let i = 0; i < w; i++) {
              let [px, py] = [i * step + x - p.x, j * step + y - p.y];
              if (px < 0 || py < 0 || px >= p.width || py >= p.height) continue;
              if (p.tile & 0x800) px = p.width - 1 - px;
              if (p.tile & 0x1000) py = p.height - 1 - py;
              const tile = (p.tile & 0x7ff) + (px >> 3) * (p.height / 8) + (py >> 3);
              const pair = g.vdp.vram[(tile * 32 + (py & 7) * 4 + ((px & 7) >> 1)) & 0xffff]!;
              const dot = px & 1 ? pair & 15 : pair >> 4;
              if (dot) dots[j * w + i] = ((p.tile >> 9) & 48) | dot;
            }
        // A guardian may come in folded up: a fuller picture of it takes the place of the first.
        const full = dots.reduce((sum, dot) => sum + (dot ? 1 : 0), 0) * step * step;
        if (full <= 1.2 * (sent.get(type) ?? 0)) continue;
        sent.set(type, full);
        const rgb = cramPaletteRgb(g.vdp.cram);
        const colours = Array.from({ length: 64 }, (_, c) => [0, 1, 2].map((n) => rgb[3 * c + n]!.toString(16).padStart(2, "0")).join(""));
        sink.push(FOE_EVENT, { type: String(type), width: String(w), height: String(h), colours: colours.join() }, dots);
      }
    },
  };
}

export function areasWatch(g: Genesis, sink: WatchFeed): GameWatch {
  const both = [areaWatch(g, sink), foeWatch(g, sink)];
  return {
    reset() {
      for (const w of both) w.reset();
    },
    afterFrame() {
      for (const w of both) w.afterFrame();
    },
  };
}
