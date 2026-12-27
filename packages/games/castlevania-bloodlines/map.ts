// The whole part of a stage as one picture in the game's own art, where the hunter is on it, the ways out, and what the
// candles and walls hold; and what the pages show besides. The game keeps the part's layout in work RAM: a byte a block
// of 4 x 4 cells at $7000, in pages of 128 (8 across in a part that goes sideways, 16 across in one that climbs), and
// the blocks' cells at $5000, 32 bytes each ($AD2A, $AE3E). The far plane is taken as it stands on the chip.

import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { type Arms, arms, choosing, type Guardian, guardians, type Hunter, objects, RAM } from "./facts.ts";
import { hasSpriteLayout } from "./sprites.ts";
import { type Status, status } from "./status.ts";

const LAYOUT = 0x7000;
const LAYOUT_END = 0x7800;
const BLOCKS = 0x5000;
const MINUS_X = 0x9222;
const CAMERA_Y = 0x9236;
/** Ways gone since the part's own zero: x, and minus y. */
const GONE_X = 0x9220;
const GONE_Y = 0x9234;
const FAR_Y = 0x927e;
/** High byte not 0: the front plane moves on its own; low byte not 0: the part climbs. */
const MOVES = 0x9262;
const LIMITS = 0x9258;
const PLAYER = 0xb300;
/** The colours above the water: the chip's own at the end of a picture are those under it. */
const COLOURS = 0xf880;
/** The window over the top of the picture. */
const WINDOW = 32;
/** Which way in was taken, and the list of them: 44 bytes each, the part second, its camera limits' place at +8. */
const WAY_IN = 0xfb2a;
const WAYS_IN = 0x9418;
const LIMIT_LIST = 0xa250;

const plausible = (rom: Uint8Array) => hasSpriteLayout(rom);

/** The part on the map, in dots of its own layout: what the camera can show, less the window. */
export interface Part {
  room: number;
  x: number;
  y: number;
  width: number;
  height: number;
  climbs: boolean;
}
/** Null for a part that has no map: it turns or folds on its own (3-5, 3-7 and 6-4). */
export function part(ram: Uint8Array, rom: Uint8Array): Part | null {
  if (ram[MOVES]! & 0x80) return null;
  const room = ram[RAM.room]!;
  let [from, at] = [ram, LIMITS];
  // A guardian's fight narrows the camera's limits; the way in still has those of the whole part.
  const way = WAYS_IN + u16(ram, WAY_IN) * 44;
  if (way + 44 < rom.length && rom[way + 1] === room) [from, at] = [rom, LIMIT_LIST + u16(rom, way + 8)];
  const [right, left, top, bottom] = [0, 2, 4, 6].map((n) => s16(from, at + n)) as [number, number, number, number];
  const [x, end] = [-left, -right];
  if (x < 0 || end < x || end > 3776 || top < 0 || bottom < top || bottom > 2600) return null;
  return { room, x, y: top + WINDOW, width: end - x + 320, height: bottom - top + 224 - WINDOW, climbs: ram[MOVES + 1] !== 0 };
}

/** The front plane's cell at a place of the layout, as the game itself looks it up. */
export function layoutCell(ram: Uint8Array, climbs: boolean, x: number, y: number): number {
  const [bx, by] = [x >> 2, y >> 2];
  const at = LAYOUT + (climbs ? (by >> 3) * 128 + (by & 7) * 16 + (bx & 15) : (bx >> 3) * 128 + (by & 15) * 8 + (bx & 7));
  if (at >= LAYOUT_END) return 0;
  return u16(ram, BLOCKS + ram[at]! * 32 + (y & 3) * 8 + (x & 3) * 2);
}

/** The share of the cells in the picture that the chip shows as the layout has them. */
function agreement(m: Genesis, p: Part): number {
  const [x0, y0] = [(-s16(m.ram, MINUS_X) + 7) >> 3, (s16(m.ram, CAMERA_Y) + WINDOW + 7) >> 3];
  let same = 0;
  let all = 0;
  for (let y = y0; y < y0 + 23; y++)
    for (let x = x0; x < x0 + 39; x++) {
      all++;
      if (layoutCell(m.ram, p.climbs, x, y) === u16(m.vdp.vram, 0xc000 + (y & 63) * 128 + (x & 63) * 2)) same++;
    }
  return same / all;
}

/** Parts whose far plane is painted 40 cells wide on a ring of 64: the rest of the ring is empty. */
const NARROW_FAR = new Set([0x11, 0x17, 0x21]);

export function watch(m: Genesis, feed: WatchFeed): GameWatch {
  if (!plausible(m.rom)) return { afterFrame() {}, reset() {} };
  // The machine with the colours above the water in place of the chip's own.
  const cram = new Uint16Array(64);
  const reg = m.vdp.reg.slice();
  const vdp = { vram: m.vdp.vram, reg, cram };
  const dry = {
    vdp,
    ram: m.ram,
    rom: m.rom,
    get frame() {
      return m.frame;
    },
  } as unknown as Genesis;
  let now: Part | null = null;
  const inner = artMapWatch(
    {
      areaSize: () => now && [now.width, now.height],
      areaKey: () => (now ? `${now.room.toString(16)}-${now.x}` : ""),
      inPlay: () => now !== null && u16(m.ram, RAM.scene) === 4,
      prepare: () => now !== null && agreement(m, now) > 0.8,
      cell(_rom, ram, layer, x, y) {
        const p = now!;
        const [cx, cy] = [(p.x >> 3) + x, (p.y >> 3) + y];
        if (layer === 0) return layoutCell(ram, p.climbs, cx, cy);
        const row = cy + ((s16(ram, FAR_Y) - s16(ram, CAMERA_Y)) >> 3);
        const column = NARROW_FAR.has(p.room) ? cx % 40 : cx & 63;
        return u16(m.vdp.vram, 0xe000 + (row & 63) * 128 + column * 2);
      },
      dark: () => isDark(m),
    },
    { rowsPerFrame: 8 },
  )(dry, feed);
  return {
    afterFrame() {
      now = part(m.ram, m.rom);
      for (let i = 0; i < 64; i++) cram[i] = u16(m.ram, COLOURS + i * 2) & 0xeee;
      vdp.vram = m.vdp.vram;
      // Two parts turn the chip's shadow on for the water below, down the picture: the land itself has none.
      reg.set(m.vdp.reg);
      reg[12]! &= ~8;
      inner.afterFrame();
    },
    reset: () => inner.reset(),
  };
}

// --- What lies about -------------------------------------------------------------------------------------------------

/** The signs on the map and what the key says of them. */
export const SIGNS = {
  ">": "Way out",
  S: "Stairs",
  J: "John's way",
  E: "Eric's way",
  "1": "Life",
  M: "Meat, half your health",
  "20": "20 jewels",
  C: "Clears the screen",
  N: "No harm for 13 seconds",
  W: "Sacred water",
  A: "Axe",
  B: "Boomerang",
} as const;
export type Sign = keyof typeof SIGNS;
export interface Mark {
  sign: Sign;
  x: number;
  y: number;
  /** In a wall that breaks, not in a candle. */
  wall?: boolean;
}

/** What an item is, by the game's own number for it ($175E0). */
const ITEMS: Record<number, Sign> = { 6: "M", 7: "C", 8: "1", 9: "N", 10: "W", 11: "A", 12: "B", 13: "20" };
const CANDLE = 0x77;
const LISTS = 0x4ba3c;
const LIST_END = 0x7fff;
/** A bit for each thing of the part's list that has been made, cleared again when it is left behind whole. */
const MADE = 0x96a6;
const WALLS = 0x1748e;
const WALLS_OPEN = 0xa090;
const EXITS = 0x121ae;
const EXIT_LISTS = 0x12236;
/** The two parts with one way out for each hunter: the upper is Eric's, the lower John's. */
const TWO_WAYS = new Set([0x16, 0x2d]);

export function marks(ram: Uint8Array, rom: Uint8Array, p: Part): Mark[] {
  const out: Mark[] = [];
  const exits = EXIT_LISTS + u16(rom, EXITS + p.room * 2);
  const count = u16(rom, exits);
  if (count < 8)
    for (let i = 0; i <= count; i++) {
      const at = exits + 2 + i * 12;
      const [x, y] = [u16(rom, at) + (u16(rom, at + 4) >> 1), u16(rom, at + 2) + (rom[at + 6]! >> 1)];
      // A way with no place is taken by itself, when a guardian has fallen.
      if (x === 0 && y === 0) continue;
      const own = TWO_WAYS.has(p.room) ? (y < 256 ? "E" : "J") : null;
      out.push({ sign: own ?? (rom[at + 8] ? "S" : ">"), x, y });
    }

  const zeroX = -s16(ram, MINUS_X) - s16(ram, GONE_X);
  const zeroY = s16(ram, CAMERA_Y) + s16(ram, GONE_Y);
  const list = LISTS + u16(rom, LISTS + p.room * 2);
  const there = new Set<number>();
  for (const at of objects(ram)) if (ram[at + 0x4c]) there.add(ram[at + 0x4c]!);
  for (let i = 0; i < 100; i++) {
    const at = list + i * 8;
    const along = s16(rom, at);
    if (along === LIST_END) break;
    if (rom[at + 2] !== CANDLE) continue;
    const sign = ITEMS[rom[at + 3]! >> 4];
    const flags = rom[at + 7]!;
    if (!sign || ((flags >> 3) & 3) > u16(ram, RAM.difficulty)) continue;
    const n = i + 1;
    if (ram[MADE + (n >> 3)]! & (1 << (n & 7)) && !there.has(n)) continue;
    // Listed by where the picture's far edge meets it; with the top bit it comes in from behind.
    const from = along - (flags & 0x80 ? (p.climbs ? 0x120 : 0x180) : 0);
    const across = s16(rom, at + 4);
    out.push({ sign, x: zeroX + (p.climbs ? across : from), y: zeroY + (p.climbs ? from : across) });
  }

  const walls = WALLS + u16(rom, WALLS + u16(ram, 0x90ec) * 2);
  const last = u16(rom, walls);
  if (last < 8)
    for (let i = 0; i <= last; i++) {
      const at = walls + 2 + i * 8;
      const sign = ITEMS[rom[at + 1]!];
      if (rom[at] !== p.room || !sign || ram[WALLS_OPEN + i]) continue;
      // Its place is a cell of the front plane, a ring of 512 dots; the word before it says how far along.
      const cell = u16(rom, at + 6) - 0xc000;
      const [ringX, ringY] = [((cell & 126) >> 1) * 8 + 8, (cell >> 7) * 8 + 8];
      const near = u16(rom, at + 4);
      const wrap = (ring: number, mid: number) => ring + Math.round((mid - ring) / 512) * 512;
      const [x, y] = p.climbs ? [ringX, wrap(ringY, near)] : [wrap(ringX, near), ringY];
      out.push({ sign, x, y, wall: true });
    }
  return out.filter((k) => k.x >= p.x - 24 && k.x <= p.x + p.width + 24 && k.y >= p.y - 40 && k.y <= p.y + p.height + 40);
}

// --- What the pages show ---------------------------------------------------------------------------------------------

/** What the pages show only once asked, kept. */
export interface Shown {
  hidden: boolean;
  beaten: boolean;
}
const SHOWN_KEY = "castlevania-bloodlines-shown.bin";

export interface Whereabouts {
  /** On the map's picture, in its dots. */
  x: number;
  y: number;
  screenX: number;
  screenY: number;
}
export interface PanelView {
  gameStyle: GameStyleView | null;
  status: Status;
  at: Whereabouts | null;
  art: string;
  stored: boolean;
  /** On the map's picture. */
  marks: Mark[];
  arms: Arms;
  guardians: Guardian[];
  /** The hunter under the frame at the choice, else the one in play. */
  hunter: Hunter;
  choosing: boolean;
  shown: Shown;
  wants: string | null;
}

/** Frames of play after the choice, and after a guardian, in which the map comes forward. */
const TO_MAP = 300;

export async function observer(store: PanelStore, rom: Uint8Array, meter: string): Promise<PageObserver<PanelView>> {
  const empty = new Uint8Array(0x10000);
  let enemy = 0;
  let style: GameStyleView | null = null;
  let ram: Uint8Array = empty;
  let now: Part | null = null;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let frame = 0;
  /** Frame from which the map is wanted: -1 while a choice or a fight goes on. */
  let since = Number.NEGATIVE_INFINITY;
  let foes: Guardian[] = [];
  let choice: Hunter | null = null;
  const kept = await store.get(SHOWN_KEY).catch(() => null);
  let shown: Shown = { hidden: !!kept?.[0], beaten: !!kept?.[1] };
  return {
    act(action) {
      const asked = action as Partial<Shown> | null;
      if (typeof asked !== "object" || !asked) return;
      shown = { hidden: asked.hidden ?? shown.hidden, beaten: asked.beaten ?? shown.beaten };
      void store.set(SHOWN_KEY, Uint8Array.of(Number(shown.hidden), Number(shown.beaten))).catch(() => {});
    },
    take(at, taken, events) {
      if (taken) {
        frame = at;
        ram = taken;
        const on = status(ram).on;
        now = on && plausible(rom) ? part(ram, rom) : null;
        foes = on ? guardians(ram) : [];
        choice = on ? null : choosing(ram);
        if (choice !== null || foes.length) since = -1;
        else if (since === -1 && on) since = frame;
      }
      for (const e of events) {
        style = gameStyleFromEvent(e) ?? style;
        if (e.kind === meter) enemy = Number(e.fields.enemy);
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key! : "";
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey!;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
    },
    views() {
      const key = now && scene === `${now.room.toString(16)}-${now.x}` && built === scene ? art : "";
      const own = arms(ram);
      const [x, y] = [-s16(ram, MINUS_X) - (now?.x ?? 0), s16(ram, CAMERA_Y) - (now?.y ?? 0)];
      const seen = status(ram, enemy);
      return {
        gameStyle: style,
        status: seen,
        // Kept on the map: a hunter who has fallen out of the part lies far below it.
        at: now && {
          x: Math.max(0, Math.min(now.width - 1, x + s16(ram, PLAYER + 0x18))),
          y: Math.max(0, Math.min(now.height - 1, y + s16(ram, PLAYER + 0x1c) - 20)),
          screenX: x,
          screenY: y,
        },
        art: key,
        stored: !!key && stored === key,
        marks: now ? marks(ram, rom, now).map((k) => ({ ...k, x: k.x - now!.x, y: k.y - now!.y })) : [],
        arms: own,
        guardians: foes,
        hunter: choice ?? own.hunter,
        choosing: choice !== null,
        shown,
        wants: choice !== null ? "hunters" : foes.length ? "status" : seen.on && since >= 0 && frame - since < TO_MAP ? "map" : null,
      };
    },
  };
}
