// US revision 0. See squidfeatures/ps4disasm, Win_ShopBuyList, Win_SellItemList,
// UpdateEquipment and UpdateCharModStats. The menu's cached stats can be stale
// after gaining levels. Start both sides with the four base attributes instead.
import { s8, u16, u32 } from "../shared/bytes.ts";
import { modeOf, partyOf, RECORD, RECORD_BYTES, routineOf } from "./bot/read.ts";
import { MODE_MAP } from "./map.ts";
import { gearTraits } from "./abilities.ts";
import { letter, memberName } from "./panels.ts";
import { itemAt } from "./romdata.ts";
import type { ListPlace } from "../shared/rowhelper.ts";

const DATA = 0x2a8e28;
const NAMES = 0x2aafb4;
const BAG = 0xf410;
const stats = ["STR", "MNT", "AGI", "DEX", "ATK", "DEF", "MDF"];
const kinds = ["Item", "Weapon", "Weapon", "Two-handed", "Two-handed", "Shield", "Head", "Body"];
// What each item does, in our own words, from the Phantasy Star Wiki's "Items in Phantasy Star IV"
// table (phantasystar.fandom.com) and, for the guild-job items, the Hunter's Guild page of the
// Noxium Elysium fan site (rykros.github.io). Genesis version.
const effects: Record<number, string> = {
  125: "Restore about 48 HP",
  126: "Restore about 96 HP",
  127: "Restore about 320 HP",
  128: "Cure poison",
  129: "Cure paralysis",
  130: "Revive a fallen ally, not an android",
  131: "Restore about 128 HP to the party",
  132: "Teleport to a town",
  133: "Leave a dungeon",
  134: "Fully revive a fallen ally, not an android",
  144: "Fully revive a fallen android",
  145: "Lures Rocky the dog home (guild job)",
  147: "Cures the missing student (guild job)",
};

/** The panel backgrounds a gain or loss is drawn on: the built-in theme's (#141821) and the window blue the Game theme takes from the shops' palette (0,34,102). */
const BACKGROUNDS = [
  [20, 24, 33],
  [0, 34, 102],
];
const luminance = (rgb: ArrayLike<number>) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const c = rgb[i] / 255;
    return sum + weight * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);

/**
 * The game's own colour for a gain ("good") or a loss ("bad"), or undefined when it would not read,
 * so the panel's built-in green and red apply. The palette entries change with the scene (in battle
 * the same entries hold a dull green and black). Kept only when clearly green (G at least 60 over R
 * and over B) or clearly red (R at least 60 over G and 40 over B), and at least 3:1 contrast (the
 * usual floor for large text) against both backgrounds above. The Krup shop's green 34,204,34 is
 * about 6.9:1 on the window blue and its red 238,34,102 about 3.6:1; the battle green 68,102,68 is
 * about 2.3:1.
 */
export function shopShade(rgb: ArrayLike<number>, want: "good" | "bad"): string | undefined {
  const [r, g, b] = [rgb[0], rgb[1], rgb[2]];
  const hue = want === "good" ? g - r >= 60 && g - b >= 60 : r - g >= 60 && r - b >= 40;
  const light = luminance(rgb) + 0.05;
  const readable = BACKGROUNDS.every((back) => light / (luminance(back) + 0.05) >= 3);
  return hue && readable ? `rgb(${r},${g},${b})` : undefined;
}

export interface Change {
  stat: string;
  now: number;
  after: number;
  difference: number;
}
export interface Comparison {
  name: string;
  canUse: boolean;
  equipped: boolean;
  slot: string;
  replaces: string[];
  changes: Change[];
  best: boolean;
}
export interface ShopView {
  colours?: { good?: string; bad?: string };
  id: number;
  name: string;
  kind: string;
  price: number;
  meseta: number;
  affordable: boolean;
  carried: number;
  worn: number;
  selling: boolean;
  effect: string;
  /** Gear: what it does beyond its figures ("Hits all enemies"). */
  traits?: string;
  members: Comparison[];
}

// The same windows are reused by other menus. Also require a live shop routine,
// its window group and an initialized list. The shop map alone outlives the list.
export function shopCursor(ram: Uint8Array): number {
  if (modeOf(ram) !== MODE_MAP || routineOf(ram) !== 24 || u32(ram, 0xec94) !== 0x69448 || !(ram[0xec9b] & 1)) return 0;
  const win = u16(ram, 0xec90);
  const row = ram[0xeca0];
  if (ram[0xec9f] === 0) {
    // Buy windows 7 through 12 fit six items down to one.
    if (win < 7 || row >= 13 - win || row >= u16(ram, 0xe3f4)) return 0;
    return (win << 16) | row;
  }
  if (ram[0xec9f] !== 1) return 0;
  // Win_SellItemList shifts the whole set of eight windows one tile right per page.
  const page = u16(ram, 0xe3e2);
  const lastPage = u16(ram, 0xe3e6);
  const rows = page === lastPage ? u16(ram, 0xe3e4) + 1 : 8;
  if (page > lastPage || lastPage >= 5 || rows > 8 || row >= rows || win !== 21 + 8 * page - rows) return 0;
  return (win << 16) | (page << 8) | row;
}

/**
 * The highlighted row and its list's window, in pixels of the console's picture. The window group
 * ($EC94) is a table of 8 bytes a window, indexed by the window word: the width and height inside the
 * frame in tiles, the column and row of the frame's top-left tile, then a long (the code at $433CC
 * reads the corner from bytes 2 and 3). The buy list's window is chosen by the stock's length and the
 * sell list's by the rows on the page; either way a row is every second tile row from the first inside
 * the frame. Checked against the drawn picture at Krup's two counters, Mile's weapons and Krup's sell
 * list, all with the camera on the 8-pixel grid.
 */
export function shopPlace(ram: Uint8Array, rom: Uint8Array | null): ListPlace | null {
  const cursor = shopCursor(ram);
  if (!cursor || !rom) return null;
  const at = u32(ram, 0xec94) + 8 * (cursor >>> 16);
  if (at + 4 > rom.length) return null;
  const [width, height, x, y] = rom.subarray(at, at + 4);
  const row = cursor & 255;
  if (2 * row + 1 > height || x + width + 2 > 40 || y + height + 2 > 28) return null;
  return {
    row: { x: 8 * (x + 1), y: 8 * (y + 1 + 2 * row), width: 8 * width, height: 8 },
    list: { x: 8 * x, y: 8 * y, width: 8 * (width + 2), height: 8 * (height + 2) },
  };
}

const record = (id: number) => DATA + (id - 1) * 22;

function itemName(rom: Uint8Array, id: number): string {
  if (!id) return "Empty";
  let at = NAMES;
  for (let n = 1; n <= id; n++) {
    let name = "";
    for (let i = 0; i <= 10; i++) {
      const code = rom[at++];
      if (code === 0xfe) break;
      if (i === 10) return "";
      if (n === id) name += letter(code);
    }
    if (n === id) return name.trim();
  }
  return "";
}

/** Strength, mental, agility, dexterity, attack, defence and magic defence with the gear in `slots` on, worked out as the game does. */
export function figures(rom: Uint8Array, ram: Uint8Array, base: number, slots: number[]): number[] {
  const values = [0x18, 0x1b, 0x1e, 0x21, 0x18, 0x1e, 0x1b].map((offset) => ram[base + offset]);
  for (const id of slots) {
    if (!id) continue;
    const bonus = (offset: number) => s8(rom, record(id) + 11 + offset);
    for (let i = 0; i < 4; i++) values[i] = (values[i] + bonus(i)) & 255;
    values[4] += bonus(0) + bonus(4);
    values[5] += bonus(2) + bonus(5);
    values[6] += bonus(1) + bonus(6);
  }
  return values;
}

/** Which worn pieces a new one of kind `type` takes the place of: its own slot, and a hand it empties (-1: none). */
function fits(rom: Uint8Array, slots: readonly number[], type: number): { target: number; clear: number } {
  const target = type === 7 ? 3 : type === 6 ? 2 : type === 5 ? 1 : 0;
  const two = (kind: number) => kind === 3 || kind === 4;
  const clear = two(type) ? 1 : type === 5 && slots[0] && two(rom[record(slots[0]) + 10]) ? 0 : -1;
  return { target, clear };
}

/**
 * What wearing item `id` changes for `member`. `next` are the four worn pieces the game itself is about to
 * set (its Equip menu, once a hand is chosen, or a piece taken off with `id` 0); without it the piece goes
 * where the game puts it first: a weapon in the right hand, even when two are worn.
 */
export function compareGear(rom: Uint8Array, ram: Uint8Array, member: number, id: number, next?: readonly number[]): Comparison {
  const base = RECORD + member * RECORD_BYTES;
  const slots = Array.from(ram.subarray(base + 0x4c, base + 0x50));
  const at = record(id);
  const row: Comparison = {
    name: memberName(ram, member),
    canUse: !id || !!(u16(rom, at + 8) & (1 << member)),
    equipped: id > 0 && slots.includes(id),
    slot: "",
    replaces: [],
    changes: [],
    best: false,
  };
  if (!row.canUse) return row;
  const { target, clear } = fits(rom, slots, id ? rom[at + 10] : 0);
  const after = next ?? slots.map((piece, i) => (i === target ? id : i === clear ? 0 : piece));
  const moved = [0, 1, 2, 3].filter((i) => after[i] !== slots[i]);
  const put = id ? (moved.find((i) => after[i] === id) ?? target) : (moved[0] ?? 0);
  row.slot = put < 2 && id && [3, 4].includes(rom[at + 10]) ? "Both hands" : ["Right", "Left", "Head", "Body"][put];
  row.replaces = [put, ...moved.filter((i) => i !== put)].filter((i) => slots[i]).map((i) => itemName(rom, slots[i]));
  if (!row.replaces.length) row.replaces.push("Empty");
  const before = figures(rom, ram, base, slots);
  figures(rom, ram, base, [...after]).forEach((value, i) => {
    const difference = value - before[i];
    if (difference) row.changes.push({ stat: stats[i], now: before[i], after: value, difference });
  });
  return row;
}

/** Marks who gains most. A comparison hint, not a game rule. Doesn't count a strength bonus twice. */
export function markBest(members: Comparison[]): void {
  const gain = (m: Comparison) => m.changes.reduce((sum, c) => sum + (["ATK", "DEF", "MDF"].includes(c.stat) ? c.difference : 0), 0);
  const best = Math.max(0, ...members.map(gain));
  for (const m of members) m.best = best > 0 && gain(m) === best;
}

export function shopView(ram: Uint8Array, rom: Uint8Array | null): ShopView | null {
  const cursor = shopCursor(ram);
  // Check the cartridge revision and the two LEA operands in the price list code.
  if (!cursor || !rom || rom.length !== 0x300000 || u16(rom, 0x18c) !== 0x3030 || u32(rom, 0x650ea) !== NAMES || u32(rom, 0x65140) !== DATA)
    return null;
  const selling = ram[0xec9f] === 1;
  const row = cursor & 255;
  const list = u32(ram, 0xe3f0);
  const length = u16(ram, 0xe3f4);
  if (!selling && (list < 0x681a4 || list + length > 0x682a2 || length > 6 || rom[list + length] !== 255)) return null;
  const id = selling ? ram[BAG + 8 * ram[0xe3e3] + row] : rom[list + row];
  if (!id || id > 160) return null;
  const at = record(id);
  const type = rom[at + 10];
  const price = u16(rom, at + 20) >>> (selling ? 1 : 0);
  const name = itemName(rom, id);
  if (!name || (!selling && price !== u16(ram, 0xe3f8))) return null;
  const meseta = u32(ram, 0xf438);
  const members: Comparison[] = [];
  let worn = 0;
  const gear = type >= 1 && type <= 7 && id !== 0x8a;
  for (const member of partyOf(ram)) {
    const base = RECORD + member * RECORD_BYTES;
    const slots = Array.from(ram.subarray(base + 0x4c, base + 0x50));
    worn += slots.filter((piece) => piece === id).length;
    if (!gear) continue;
    const row = compareGear(rom, ram, member, id);
    if (selling) {
      row.replaces = [];
      row.changes = [];
      row.slot = "";
    }
    members.push(row);
  }
  markBest(members);
  const carried = ram.subarray(BAG, BAG + 40).filter((piece) => piece === id).length;
  return {
    id,
    name,
    kind: gear ? kinds[type] : "Item",
    price,
    meseta,
    affordable: price <= meseta,
    carried,
    worn,
    selling,
    effect: selling ? (type === 9 || !price ? "Cannot sell" : "Lose one from the bag") : gear ? "" : (effects[id] ?? ""),
    ...(gear && gearTraits(itemAt(rom, id)) ? { traits: gearTraits(itemAt(rom, id)) } : {}),
    members,
  };
}
