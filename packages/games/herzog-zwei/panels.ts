// Herzog Zwei's battle, read from work RAM for the Status and Map panels. Pure.
//
// Every address and record layout comes from the public hz-engine port's symbol file (hz.sym,
// made from a disassembly of this exact US/Europe ROM) and its record notes (game.h); each one
// used here was checked on the running game. Work RAM is the
// machine's 64 KB, so an address is its low 16 bits.

import { u16 } from "../shared/bytes.ts";

/** v_mech1 / v_mech2: the two players' mechs, $100 bytes each (player 1 is the player). */
export const MECHS = [0x8b94, 0x8c94] as const;
/** v_units1 / v_units2: each side's 50 unit records of $50 bytes. */
export const UNIT_LISTS = [0x8d94, 0x9d34] as const;
export const UNIT_SIZE = 0x50;
export const SIDE_UNITS = 50;
/** v_outposts: 16 records of 8 bytes, then v_hq: player 1's HQ, then player 2's. */
export const POSTS = 0x89b4;
export const POST_SIZE = 8;
export const OUTPOSTS = 16;
/** v_camera1: the top left of player 1's view in world pixels (x, then y). */
export const CAMERA = 0x8a66;
/** The one-player view under the 32-pixel HUD strip (mech_screen_y counts the strip: measured). */
export const VIEW = { width: 320, height: 192 } as const;
/** v_map: the battlefield (0-7). */
export const MAP_NUMBER = 0xf926;
/** v_unpack_buf in play: the map's layout, 64 x 64 words (low 9 bits a block, bits 10-13 an outpost's index). */
export const LAYOUT = 0x5000;
/** v_map_blocks: 4 x 4 name-table words a block. */
export const BLOCKS = 0x0000;
/** v_unit_count: player 1's units in the high byte, player 2's in the low. */
export const UNIT_COUNT = 0xdbfc;
/** v_game_type: negative in the attract demo. */
export const GAME_TYPE = 0xf924;

/** The map: 64 x 64 squares of 32 pixels (2048 x 2048 world pixels). */
export const SQUARES = 64;
export const SQUARE_PIXELS = 32;
export const WORLD = SQUARES * SQUARE_PIXELS;

// Mech and unit record offsets (hz.sym, game.h).
const FLAGS = 0x00;
const TYPE = 0x01;
const ORDER = 0x02;
const HP = 0x0a;
const X = 0x10;
const Y = 0x12;
const MISSILES = 0x18;
const AMMO = 0x19;
const FUEL = 0x1a;
const FORM = 0x2c;
const MENU_TYPE = 0x4a;
const MENU_ORDER = 0x4c;
const PROD_STATE = 0x4f;
const MONEY = 0x54;
const PROD_TYPE = 0x5e;
const PROD_ORDER = 0x5f;
/** Frames until a unit being built is ready. */
const PROD_LEFT = 0x60;
/** Frames left of the game's own warning that this side's HQ is being shot at. */
const HQ_ALARM = 0x6c;

/** obj_flags bits (game.h MECH_* and UNIT_*). */
const ACTIVE = 0x80;
const MENU_OPEN = 0x40;
const DESTROYED = 0x20;
const TEAM2 = 0x10;
const CARRIED = 0x08;
/** Post flags (game.h POST_*): used, an HQ, owned, player 2's. */
const POST_USED = 0x80;
const POST_HQ = 0x40;
const POST_OWNED = 0x02;
const POST_TEAM2 = 0x01;

/** The game's own maxima (the port's hud.c: KIDOU's HP 256, ammo 96, fuel 1556; HQs start at 1024). */
export const MAX = { armour: 256, ammo: 96, fuel: 1556, hq: 1024 } as const;
/** The money word is a tenth of what the game shows: 1052 in RAM is "10520G" on the order menu. */
export const MONEY_SHOWN = 10;

/** Unit types (obj_type) by the game's own model codes, as the port's game.h names them. */
export const UNIT_NAMES: Record<number, string> = {
  0: "AMR-51D",
  1: "TAX-52",
  2: "SAM-42",
  3: "ST-57U",
  4: "SUPPLY",
  5: "GRM-34A",
  8: "INFANTRY",
  9: "FWA",
};
/** The orders the menu sells (obj_order), in plain words from the port's game.h. */
export const ORDER_NAMES: Record<number, string> = {
  1: "Stand and aim",
  2: "Patrol",
  3: "Take outposts",
  5: "Guard",
  9: "Capture",
  10: "Attack HQ",
  15: "Supply",
};

export function unitName(type: number): string {
  return UNIT_NAMES[type] ?? `type ${type}`;
}
export function orderName(order: number): string {
  return ORDER_NAMES[order] ?? `order ${order}`;
}

/** The outpost block in the layout (Map_ScanOutposts): its index in bits 10-13. */
const OUTPOST_BLOCK = 0xa5;

/**
 * A battle is on: player 1's mech record is in use and the layout buffer holds the map the
 * outpost records name (each outpost's square is the outpost block with its own index). The title
 * and option screens unpack their pictures into the same buffer, so this fails there.
 */
export function inBattle(ram: Uint8Array): boolean {
  if ((ram[MECHS[0] + FLAGS] & ACTIVE) === 0) return false;
  let outposts = 0;
  for (let i = 0; i < OUTPOSTS; i++) {
    const at = POSTS + i * POST_SIZE;
    if (!(ram[at] & POST_USED)) continue;
    const x = u16(ram, at + 4);
    const y = u16(ram, at + 6);
    if (x >= WORLD || y >= WORLD) return false;
    const square = u16(ram, LAYOUT + ((y >> 5) * SQUARES + (x >> 5)) * 2);
    if ((square & 0x1ff) !== OUTPOST_BLOCK || ((square >> 10) & 15) !== i) return false;
    outposts++;
  }
  return outposts > 0;
}

/** The name-table word of 8 x 8 cell (cellX, cellY) of the map (0-255 each), through its block, as the game draws it (Map_DrawBlockRect). */
export function mapCell(ram: Uint8Array, cellX: number, cellY: number): number {
  const block = u16(ram, LAYOUT + (((cellY >> 2) & 63) * SQUARES + ((cellX >> 2) & 63)) * 2) & 0x1ff;
  // Palette line 0, no priority (the game's own mask, which also drops its bit-13 flag).
  return u16(ram, BLOCKS + block * 32 + ((cellY & 3) * 4 + (cellX & 3)) * 2) & 0x19ff;
}

export type Form = "robot" | "jet";
export type Production = "none" | "building" | "ready" | "short";

export interface SideView {
  /** Armour (obj_hp), out of MAX.armour; 0 while destroyed. */
  armour: number;
  ammo: number;
  /** Energy: the fuel word, out of MAX.fuel. */
  fuel: number;
  /** As the game shows it (G). */
  money: number;
  form: Form;
  destroyed: boolean;
  hq: number;
  /** Outposts held (not counting the HQ). */
  bases: number;
  units: number;
  production: Production;
  /** The unit on order and its order, for anything but "none". */
  building: { type: string; order: string } | null;
  /** Seconds until a unit being built is ready, 0 otherwise. */
  seconds: number;
  /** The last unit ordered and its order, as numbers; kept after it is collected; null before the first (order 0). */
  last: { type: number; order: number } | null;
  /** The mech's place in world pixels. */
  x: number;
  y: number;
}

export interface Post {
  x: number;
  y: number;
  hq: boolean;
  /** 0 neutral, 1 player 1, 2 player 2. */
  owner: 0 | 1 | 2;
  /** Men of either side in an outpost: the fourth takes it, and each of one side throws one of the other out. */
  men: [number, number];
  /** Yours, and the other side is at it: its men are in, its units near, or the HQ is being shot at. */
  attacked: boolean;
}

export interface Unit {
  /** Its place in the game's lists, 0-49 yours, 50-99 theirs. */
  slot: number;
  x: number;
  y: number;
  side: 1 | 2;
  type: number;
  order: number;
  carried: boolean;
  armour: number;
  fuel: number;
  ammo: number;
  missiles: number;
}

export interface HzViews {
  on: boolean;
  /** The attract demo, not a game. */
  demo: boolean;
  sides: [SideView, SideView] | null;
  /** The unit player 1's jet carries, or null. */
  carried: { type: string; order: string } | null;
  posts: Post[];
  units: Unit[];
  /** Player 1's view in world pixels (VIEW in size). */
  camera: { x: number; y: number } | null;
  /** What the player's order menu stands on while it is open to buy (not to re-order a carried unit), or null. */
  menu: { type: number; order: number } | null;
  /** The battlefield's number (v_map). */
  map: number;
}

export const OFF: HzViews = { on: false, demo: false, sides: null, carried: null, posts: [], units: [], camera: null, menu: null, map: 0 };

function owner(flags: number): 0 | 1 | 2 {
  return flags & POST_OWNED ? (flags & POST_TEAM2 ? 2 : 1) : 0;
}

/** A unit of the other side this near a base of yours, in pixels on either axis, is at it (4 squares; the HQ is larger). */
const AT_BASE = 128;
const AT_HQ = 192;

/** The used posts: outposts, then the two HQs. */
export function readPosts(ram: Uint8Array, units: readonly Unit[] = []): Post[] {
  const out: Post[] = [];
  for (let i = 0; i < OUTPOSTS + 2; i++) {
    const at = POSTS + i * POST_SIZE;
    const flags = ram[at];
    if (!(flags & POST_USED)) continue;
    const hq = (flags & POST_HQ) !== 0;
    const x = u16(ram, at + 4);
    const y = u16(ram, at + 6);
    const men: [number, number] = hq ? [0, 0] : [ram[at + 2], ram[at + 3]];
    const reach = hq ? AT_HQ : AT_BASE;
    const near = () => units.some((u) => u.side === 2 && !u.carried && Math.abs(u.x - x) <= reach && Math.abs(u.y - y) <= reach);
    const attacked = owner(flags) === 1 && (men[1] > 0 || (hq && ram[MECHS[0] + HQ_ALARM] > 0) || near());
    out.push({ x, y, hq, owner: owner(flags), men, attacked });
  }
  return out;
}

/** Every active unit of both sides. */
export function readUnits(ram: Uint8Array): Unit[] {
  const out: Unit[] = [];
  UNIT_LISTS.forEach((list, s) => {
    for (let i = 0; i < SIDE_UNITS; i++) {
      const at = list + i * UNIT_SIZE;
      const flags = ram[at];
      if (!(flags & ACTIVE)) continue;
      out.push({
        slot: s * SIDE_UNITS + i,
        x: u16(ram, at + X),
        y: u16(ram, at + Y),
        side: flags & TEAM2 ? 2 : s === 0 ? 1 : 2,
        type: ram[at + TYPE],
        order: ram[at + ORDER],
        carried: (flags & CARRIED) !== 0,
        // A burning wreck counts frames there.
        armour: flags & DESTROYED ? 0 : u16(ram, at + HP),
        fuel: u16(ram, at + FUEL),
        ammo: ram[at + AMMO],
        missiles: ram[at + MISSILES],
      });
    }
  });
  return out;
}

const PRODUCTION: Record<number, Production> = { 0: "none", 1: "building", 2: "ready", 0xff: "short" };

function side(ram: Uint8Array, p: 0 | 1, posts: Post[], units: Unit[]): SideView {
  const m = MECHS[p];
  const destroyed = (ram[m + FLAGS] & DESTROYED) !== 0;
  const production = PRODUCTION[ram[m + PROD_STATE]] ?? "none";
  const hqAt = POSTS + (OUTPOSTS + p) * POST_SIZE;
  return {
    // The HP word counts down from $180 while the wreck burns: no armour then.
    armour: destroyed ? 0 : u16(ram, m + HP),
    ammo: ram[m + AMMO],
    fuel: u16(ram, m + FUEL),
    money: u16(ram, m + MONEY) * MONEY_SHOWN,
    form: u16(ram, m + FORM) === 0 ? "robot" : "jet",
    destroyed,
    hq: u16(ram, hqAt + 2),
    bases: posts.filter((q) => !q.hq && q.owner === p + 1).length,
    units: units.filter((u) => u.side === p + 1).length,
    production,
    building: production === "none" ? null : { type: unitName(ram[m + PROD_TYPE]), order: orderName(ram[m + PROD_ORDER]) },
    seconds: production === "building" ? Math.ceil((u16(ram, m + PROD_LEFT) + 1) / 60) : 0,
    last: ram[m + PROD_ORDER] ? { type: ram[m + PROD_TYPE], order: ram[m + PROD_ORDER] } : null,
    x: u16(ram, m + X),
    y: u16(ram, m + Y),
  };
}

export function readViews(ram: Uint8Array): HzViews {
  if (!inBattle(ram)) return OFF;
  const units = readUnits(ram);
  const posts = readPosts(ram, units);
  const held = UNIT_LISTS[0];
  let carried: HzViews["carried"] = null;
  for (let i = 0; i < SIDE_UNITS && !carried; i++) {
    const at = held + i * UNIT_SIZE;
    if ((ram[at + FLAGS] & (ACTIVE | CARRIED)) === (ACTIVE | CARRIED))
      carried = { type: unitName(ram[at + TYPE]), order: orderName(ram[at + ORDER]) };
  }
  return {
    on: true,
    demo: (ram[GAME_TYPE] & 0x80) !== 0,
    sides: [side(ram, 0, posts, units), side(ram, 1, posts, units)],
    carried,
    posts,
    units,
    camera: { x: u16(ram, CAMERA), y: u16(ram, CAMERA + 2) },
    menu:
      (ram[MECHS[0] + FLAGS] & (MENU_OPEN | CARRIED)) === MENU_OPEN
        ? { type: ram[MECHS[0] + MENU_TYPE], order: ram[MECHS[0] + MENU_ORDER] }
        : null,
    map: u16(ram, MAP_NUMBER),
  };
}
