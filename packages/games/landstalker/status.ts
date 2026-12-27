// Current room only. See the US disassembly (code/include/ram.inc), Player_X,
// Player_HeightmapOffset and g_HeightMap. The player points at the actual floor
// word underfoot. Refuse mismatched coordinates during a change of room.
import { u16 } from "../shared/bytes.ts";
import { charOf } from "./gamestyle.ts";
import { ROOM } from "./wideview.ts";
import { BAG, CHEST, ITEM, ROOMS, areaOf, chestOpen, flag } from "./world.ts";
import type { World } from "./world.ts";

const FLOOR = 0xd192;
const SIDE = 74;
/** The first word of the status strip: in play, and while the game keeps the strip empty (the opening's scenes). */
export const STRIP = 0x1c00;
export const STRIP_IN_PLAY = 0x66b4;
export const STRIP_EMPTY = 0xe6b4;
/** The room, the player's cell and health when all of them agree: play in a room, not a change of room; `scenes`: the opening's too. */
function inRoom(ram: Uint8Array, scenes = false) {
  const x = ram[0x5400],
    y = ram[0x5401],
    room = u16(ram, ROOM);
  const ptr = u16(ram, 0x5428);
  const health = ram[0x543e] + 1,
    max = ram[0x547e] + 1;
  // The upper-left HUD tile has priority in the opening's scenes. The normal
  // strip begins with the same tile without priority, including at the cave.
  const strip = u16(ram, STRIP);
  if (strip !== STRIP_IN_PLAY && !(scenes && strip === STRIP_EMPTY)) return null;
  if (!room || x >= SIDE || y >= SIDE || ptr !== FLOOR + 2 * (y * SIDE + x) || health > max || max === 256) return null;
  return { x, y, room, health, max };
}
export function roomView(ram: Uint8Array) {
  const here = inRoom(ram, true);
  if (!here) return null;
  const { x, y, room, health, max } = here;
  const rows: string[] = [];
  for (let row = 0; row < SIDE; row++) {
    let line = "";
    for (let col = 0; col < SIDE; col++) {
      const cell = ram[FLOOR + 2 * (row * SIDE + col)];
      line += cell & 0x40 ? " " : (cell & 15).toString(16);
    }
    rows.push(line);
  }
  return {
    guide: guide(ram, room),
    room,
    x,
    y,
    health,
    max,
    gold: u16(ram, 0x120e),
    rows,
    ground: groundUnder(ram).under,
    things: roomThings(ram),
  };
}
export type RoomView = ReturnType<typeof roomView>;

// Same axes as the screen. Keep the plan flat so a high ledge never hides a lower one.
export function diamond(x: number, y: number) {
  return { u: x - y, v: x + y };
}
export function roomPlan(view: NonNullable<RoomView>) {
  const points = [];
  for (const [y, row] of view.rows.entries())
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== " ") points.push({ ...diamond(x, y), level: Number.parseInt(row[x], 16) });
    }
  const player = diamond(view.x, view.y);
  const us = [player.u, ...points.map((p) => p.u)],
    vs = [player.v, ...points.map((p) => p.v)];
  const left = Math.min(...us),
    top = Math.min(...vs);
  return { points, player, left, top, width: 2 * (Math.max(...us) - left) + 6, height: Math.max(...vs) - top + 4 };
}

// Direction of travel on the outbound trip, not a story flag. These are
// the last floor cells at the doors or the take-off for the raft.
// See bot/village.ts and the room crossing checks in test/village.test.ts.
const waypoints: Record<number, [number, number, string]> = {
  149: [17, 31, "Use the gap down-left. Jump up the narrow steps."],
  151: [18, 22, "Pass beside the chest and jump up the steps."],
  153: [18, 34, "Cross the trenches. Turn down-left at the high corner."],
  155: [26, 33, "Follow the lower left passage."],
  157: [24, 25, "Carry the box up two steps. Drop it against the ledge and jump on it."],
  144: [13, 15, "Run up-right and jump at the end."],
  146: [29, 31, "Follow the high path down-right, then turn down-left."],
  159: [25, 49, "Run down-left and jump for the raft."],
};
function guide(ram: Uint8Array, room: number) {
  const goal = waypoints[room];
  if (!goal) return null;
  const [x, y, hint] = goal;
  const col = ram[0x5480],
    row = ram[0x5481],
    type = ram[0x54bb];
  const name = room === 151 && type === 18 ? "Chest" : room === 157 && type === 22 ? "Box" : null;
  const item =
    name && col < SIDE && row < SIDE && u16(ram, 0x54a8) === FLOOR + 2 * (row * SIDE + col) ? { name, ...diamond(col, row) } : null;
  return { target: diamond(x, y), hint, item };
}

// The ground straight under Nigel, worked out the way the game does when he falls (the public
// disassembly, code/gamelogic/gravity.asm, GetDropDistance): the higher of the tallest floor under
// his box that is not above him, and the top of anything standing under his box that he is above.
// The game keeps its own copy of the floor part, but leaves it alone while he rises, so on the way
// up it still holds the floor he left: the floor grid is read here in every frame instead.
const FULL_BRIGHTNESS = 0xfe00;
const PLAYER = 0x5400;
const RECORD = 0x80;
const RECORDS = 16;
const HEIGHT = 0x12;
const BOX = 0x18; // four words: his box on the floor, x from and to, then y from and to
const TOP = 0x54; // the top of a box
export function groundUnder(ram: Uint8Array) {
  const z = u16(ram, PLAYER + HEIGHT);
  const [x0, x1, y0, y1] = [0, 2, 4, 6].map((i) => u16(ram, PLAYER + BOX + i));
  let floor = 0;
  for (let row = y0 >> 4; row <= y1 >> 4 && row < SIDE; row++)
    for (let col = x0 >> 4; col <= x1 >> 4 && col < SIDE; col++) {
      const height = (ram[FLOOR + 2 * (row * SIDE + col)] & 15) * 16;
      if (height > floor && height <= z) floor = height;
    }
  let under = floor;
  for (let n = 1; n < RECORDS; n++) {
    const e = PLAYER + n * RECORD;
    if (ram[e] & 0x80) break; // the end of the room's list
    if (ram[e + 8] !== 0) continue; // hidden, or held by Nigel
    if (x0 > u16(ram, e + BOX + 2) || x1 < u16(ram, e + BOX) || y0 > u16(ram, e + BOX + 6) || y1 < u16(ram, e + BOX + 4)) continue;
    const top = u16(ram, e + TOP);
    if (z > top) under = Math.max(under, top + 1);
  }
  return { z, under, floor };
}

/** How high a jump rises: the sum of the game's twelve steps up. One level of floor is 16. */
export const JUMP_RISE = 28;
/** What a floor or a thing's top is to Nigel on the ground he is over: level with it, within one jump up, too high, or lower. */
export function stepKind(height: number, ground: number): "level" | "step" | "wall" | "drop" {
  if (height === ground) return "level";
  if (height < ground) return "drop";
  return height - ground <= JUMP_RISE ? "step" : "wall";
}

/**
 * The things standing in the room (boxes, chests, platforms, people, monsters), from the room's own
 * list: each one's box on the floor in cells, to a quarter cell, and the height of its top. Hidden
 * ones and the one Nigel carries are left out, as the game leaves them out of what can be stood on.
 */
export function roomThings(ram: Uint8Array) {
  const things: { x0: number; x1: number; y0: number; y1: number; top: number }[] = [];
  const cell = (units: number) => Math.round(units / 4) / 4;
  for (let n = 1; n < RECORDS; n++) {
    const e = PLAYER + n * RECORD;
    if (ram[e] & 0x80) break;
    if (ram[e + 8] !== 0) continue;
    things.push({
      x0: cell(u16(ram, e + BOX)),
      x1: cell(u16(ram, e + BOX + 2) + 1),
      y0: cell(u16(ram, e + BOX + 4)),
      y1: cell(u16(ram, e + BOX + 6) + 1),
      top: u16(ram, e + TOP) + 1,
    });
  }
  return things;
}

/**
 * Where the ground straight under Nigel is on the console's picture while he is in the air, or null
 * on the ground, on a ladder and outside play. The game keeps his place on the picture (his feet,
 * one pixel up for each unit of height); the ground is that many pixels below.
 */
export function jumpShadow(ram: Uint8Array): { x: number; y: number } | null {
  if (!inRoom(ram)) return null;
  const action = u16(ram, 0x542c);
  // The game's own words for this frame: falling or jumping (its action word, or a count of frames
  // risen or fallen; the action word alone is blank for a frame as a fall begins), and not climbing.
  if (action & 0x1000) return null;
  // A scene the game plays by itself (it feeds its own presses to the pad): the player is not steering.
  if (u16(ram, 0x12de) !== 0) return null;
  // The picture is fading in or out (the game's own brightness is not at its full value): Nigel
  // hangs where he is until it is up, as on arriving over the raft.
  if (u16(ram, 0x0f50) !== FULL_BRIGHTNESS) return null;
  if ((action & 0x30) === 0 && ((ram[PLAYER + 0x20] | ram[PLAYER + 0x21]) & 0x1f) === 0) return null;
  const sx = u16(ram, PLAYER + 0x0e),
    sy = u16(ram, PLAYER + 0x10);
  const { z, under } = groundUnder(ram);
  if (!sx || z <= under) return null;
  return { x: sx - 128, y: sy - 128 + (z - under) };
}

/** The Map's two views: the room turned as the game shows it, or a plain grid from straight above. */
export type MapLook = "tilted" | "top";
/**
 * Which way the game's four diagonals run on the view from above. Its grid is the room's own:
 * columns run down-right on the game's picture and rows run down-left, so the top of the map is
 * up-right in the game. That turn puts each of the game's four ways on one side of the map, and
 * it is the one where a pad whose Up walks up-right moves Nigel up the map.
 */
export const MAP_COMPASS = { top: "up-right", right: "down-right", bottom: "down-left", left: "up-left" } as const;

/** The marks in each view's own units: the ring's radius and line, half the item's square, Nigel's dot and its edge, a thing's outline. */
export const MAP_MARKS = {
  tilted: { ring: 2, ringLine: 0.7, item: 1, player: 1.5, playerLine: 0.55, thingLine: 0.35 },
  top: { ring: 0.8, ringLine: 0.25, item: 0.35, player: 0.5, playerLine: 0.18, thingLine: 0.12 },
};

/**
 * Where everything on the Map goes, in canvas units, for either view. A place in the room is a
 * column and a row counted in cells (a cell's middle at a half). Tilted puts it at twice
 * (column - row) across and (column + row) down, one cell a diamond four wide and two tall, which
 * is how the Map has always been drawn; from above it stays at (column, row), one cell a unit square.
 */
export function mapLayout(view: NonNullable<RoomView>, look: MapLook) {
  const at = (x: number, y: number) => (look === "top" ? [x, y] : [2 * (x - y), x + y - 1]);
  const cells: { level: number; at: number[][] }[] = [];
  for (const [y, row] of view.rows.entries())
    for (let x = 0; x < row.length; x++) {
      if (row[x] === " ") continue;
      cells.push({ level: Number.parseInt(row[x], 16), at: [at(x, y + 1), at(x, y), at(x + 1, y), at(x + 1, y + 1)] });
    }
  const things = view.things.map((t) => ({ top: t.top, at: [at(t.x0, t.y0), at(t.x1, t.y0), at(t.x1, t.y1), at(t.x0, t.y1)] }));
  const middle = (x: number, y: number) => at(x + 0.5, y + 0.5);
  // The way onward and the marked item are kept on the tilted plan's own lines: back to column and row.
  const cell = (p: { u: number; v: number }) => middle((p.u + p.v) / 2, (p.v - p.u) / 2);
  const player = middle(view.x, view.y);
  const target = view.guide ? cell(view.guide.target) : null;
  const item = view.guide?.item ? cell(view.guide.item) : null;
  let frame: { left: number; top: number; width: number; height: number };
  if (look === "tilted") {
    const plan = roomPlan(view);
    frame = { left: plan.left * 2 - 3, top: plan.top - 2, width: plan.width, height: plan.height };
  } else {
    const xs = [...cells.flatMap((c) => c.at.map((p) => p[0])), view.x, view.x + 1];
    const ys = [...cells.flatMap((c) => c.at.map((p) => p[1])), view.y, view.y + 1];
    const left = Math.min(...xs) - 1;
    const top = Math.min(...ys) - 1;
    frame = { left, top, width: Math.max(...xs) + 1 - left, height: Math.max(...ys) + 1 - top };
  }
  return { cells, things, player, target, item, frame, sizes: MAP_MARKS[look] };
}

// ---- What Nigel carries, wears and meets. The rules are the game's own code (US cartridge): the sword's
// blow at $01657E, harm at $0165D0, the armours' shares at $00770E, the ring that fills the sword's bar at
// $017870, the boots at $006446. Hearts are kept as 256 parts each.

/** Items by the game's own number. */
export const THINGS = { eke: 0, broadSword: 58, noBreast: 59, plainBoots: 60, lifeStock: 62, nothing: 63 } as const;
const HEART = 256;
/** A blow or a hit takes up to 95/256 more than its least. */
const LUCK = 95 / 256;
/** How many of an item the bag holds. The game keeps one more than that, and 0 for never had. */
export function held(ram: Uint8Array, item: number): number {
  const two = ram[BAG + (item >> 1)]!;
  return Math.max(0, (item & 1 ? two >> 4 : two & 15) - 1);
}

/** An item's name as the cartridge has it, or its number in words when there is none. */
export function itemName(w: World, item: number): string {
  let at = w.p.names;
  for (let n = 0; n < item; n++) at += 1 + w.rom[at]!;
  // A space where the line may break, and a break inside a word: the French letters moved both.
  const french = w.p.names !== 0x29732;
  const [space, soft, hyphen] = french ? [0x79, 0x78, 0x7a] : [0x6a, 0x69, 0x6b];
  let out = "";
  const codes = w.rom.subarray(at + 1, at + 1 + w.rom[at]!);
  codes.forEach((c, i) => {
    if (c === space || c === 0) out += " ";
    else if (c === hyphen) out += (codes[i + 1] ?? 0) >= 0x25 ? "" : "-";
    else if (c !== soft) out += charOf(c);
  });
  return out;
}

const SWORD = 0x114e;
interface GearFact {
  item: number;
  /** Its one figure, short enough for a column. */
  figure: string;
  does: string;
}
export const SWORDS: GearFact[] = [
  { item: 58, figure: "x1", does: "No magic: every blow is the plain one." },
  { item: 1, figure: "x1.75", does: "Fire on the blade while the bar is full." },
  { item: 3, figure: "x2", does: "The strongest single blow, with a full bar." },
  { item: 2, figure: "x1.5", does: "With a full bar it throws a whirl of ice across the room." },
  { item: 4, figure: "x1.25", does: "With a full bar it shakes the room and hits every foe in sight." },
];
/** What an armour lets through, of 256 parts, and in words: the game's letters have no percent sign. */
const THROUGH: Record<number, number> = { 9: 0xe6, 10: 0xcc, 11: 0xb3, 12: 0x80 };
const through = (item: number) => `x${Math.round(((THROUGH[item] ?? 256) / 256) * 10) / 10}`;
export const ARMOURS: GearFact[] = [59, 9, 10, 11, 12].map((item) => ({
  item,
  figure: through(item),
  does: item === 59 ? "Lets all harm through." : "The share of all harm that gets through to you.",
}));
export const BOOTS: GearFact[] = [
  { item: 60, figure: "nothing", does: "Nothing special." },
  { item: 7, figure: "+1 heart", does: "Heal one heart every 256 steps you walk." },
  { item: 5, figure: "lava", does: "Lava does not hurt. Without them it takes 5 hearts a time, less with armour." },
  { item: 6, figure: "spikes", does: "Spikes in the floor do not hurt. Without them they take 1 heart a time." },
  { item: 8, figure: "ice", does: "No sliding on ice." },
];
export const RINGS: GearFact[] = [
  { item: 13, figure: "no poison", does: "Keeps off poison and paralysis." },
  { item: 14, figure: "no curse", does: "Keeps off confusion and curses." },
  { item: 15, figure: "bar x2", does: "The sword's bar fills twice as fast." },
  { item: 16, figure: "bar x3", does: "The sword's bar fills three times as fast." },
];

export interface GearRow {
  name: string;
  figure: string;
  does: string;
  has: boolean;
  worn: boolean;
  /** 1 better than what is worn, -1 worse, 0 the same or not to be compared. */
  dir: number;
}
/** Where each piece lies, in the order the story passes them: rooms and chests from the cartridge's lists, the words ours. */
const LIES: [number, string][] = [
  [1, "a gift of Kado, up the hill past Gumi"],
  [9, "for sale at Mercator's shop"],
  [15, "in Helga's hut, high on the furniture"],
  [10, "in the Verla Mines, a corner of the great lava room"],
  [3, "in Verla's well, once the miners are free"],
  [13, "on a ledge outside Destel"],
  [7, "in Destel Well, after the Stone Warrior"],
  [2, "in the Lake Shrine, on the lowest floor"],
  [11, "in the Lake Shrine, past the turning gold statues"],
  [5, "under Massan, behind its two sacred trees"],
  [14, "in the mountain caves, behind a hidden way"],
  [6, "in King Nole's Labyrinth, the room of the ninjas"],
  [4, "in King Nole's Labyrinth, down the hole under the four trees"],
  [16, "in King Nole's Labyrinth, up the ladder near Ifrit"],
  [8, "in King Nole's Labyrinth, on one of the floating hands"],
  [12, "in King Nole's Labyrinth, behind the waterfall after Spinner"],
];
export interface GearView {
  groups: { title: string; note: string; rows: GearRow[] }[];
  /** Pieces not found yet and where they lie, the next one first. */
  missing: { name: string; where: string }[];
  /** Hearts a plain blow takes from a foe that has no guard of its own, now and with four more Life Stocks. */
  blow: [string, string];
}
const hearts = (parts: number) => String(Math.round((parts / HEART) * 10) / 10);
/** The least a plain blow takes, in parts of a heart: a quarter of the hearts Nigel can have, less the foe's defence. */
const blowOf = (maxHealth: number, defence: number) => Math.max(HEART, (maxHealth >> 2) - defence);

export function gearView(w: World, ram: Uint8Array): GearView {
  const rows = (facts: GearFact[], worn: number, plain: number): GearRow[] =>
    facts.map((f) => ({
      name: itemName(w, f.item),
      figure: f.figure,
      does: f.does,
      has: f.item === plain || held(ram, f.item) > 0,
      worn: worn === f.item || (worn === 0 && f.item === plain),
      dir: 0,
    }));
  // The order of the lists of swords and armours is not that of their worth: the figures are.
  const worth = (list: GearRow[], sign: number) => {
    const of = (r: GearRow) => Number.parseFloat(r.figure.replace("x", "")) * sign;
    const now = list.find((r) => r.worn);
    if (now) for (const r of list) r.dir = Math.sign(of(r) - of(now));
    return list;
  };
  const max = u16(ram, 0x547e);
  return {
    groups: [
      { title: "Swords", note: "blow with a full bar", rows: worth(rows(SWORDS, ram[SWORD]!, THINGS.broadSword), 1) },
      { title: "Armour", note: "harm let through", rows: worth(rows(ARMOURS, ram[SWORD + 1]!, THINGS.noBreast), -1) },
      { title: "Boots", note: "", rows: rows(BOOTS, ram[SWORD + 2]!, THINGS.plainBoots) },
      { title: "Rings", note: "", rows: rows(RINGS, ram[SWORD + 3]!, -1) },
    ],
    missing: LIES.filter(([item]) => !held(ram, item)).map(([item, where]) => ({ name: itemName(w, item), where })),
    blow: [hearts(blowOf(max, 0)), hearts(blowOf(max + 4 * HEART, 0))],
  };
}

/** EkeEke left, and the hearts one gives back: half of what Nigel can have, 10 at least. */
export function ekeView(ram: Uint8Array): { left: number; heals: number } {
  return { left: held(ram, THINGS.eke), heals: Math.max(10, (u16(ram, 0x547e) + 1) / 2 / HEART) };
}

/** The families of foes, by the game's own numbers of them. */
const FOES: [number, number, string][] = [
  [0x04, 0x06, "Orc"],
  [0x07, 0x09, "Worm"],
  [0x17, 0x19, "Ninja"],
  [0x1a, 0x1c, "Lizard"],
  [0x1d, 0x1f, "Knight"],
  [0x20, 0x22, "Ghost"],
  [0x23, 0x25, "Mummy"],
  [0x26, 0x28, "Unicorn"],
  [0x29, 0x2b, "Skeleton"],
  [0x2c, 0x2e, "Mimic"],
  [0x36, 0x38, "Mushroom"],
  [0x39, 0x3b, "Giant"],
  [0x3c, 0x3e, "Bubble"],
  [0x6e, 0x70, "Duke"],
  [0x7c, 0x7c, "Mir"],
  [0x81, 0x83, "Bubble"],
  [0x85, 0x85, "Zak"],
  [0x88, 0x8a, "Reaper"],
  [0x8f, 0x91, "Ghost maker"],
  [0x92, 0x94, "Golem"],
  [0x95, 0x97, "Spectre"],
  [0x9d, 0x9d, "Spinner"],
  [0x9f, 0x9f, "Miro"],
  [0xa0, 0xa0, "Ifrit"],
  [0xa2, 0xa2, "Gola"],
  [0xa5, 0xa5, "Nole"],
  [0xa7, 0xa7, "Stone Warrior"],
  [0xaa, 0xaa, "Spinner"],
  [0xab, 0xab, "Gold Warrior"],
];
export interface FoeRow {
  name: string;
  count: number;
  /** Hearts left, of how many; blows that takes, at least and at most; hearts its hit takes at most. */
  left: string;
  blows: string;
  harm: string;
}
/** The foes in the room that can be beaten, the hardest to beat first; alike ones that are untouched share a row. */
export function foes(ram: Uint8Array): FoeRow[] {
  const max = u16(ram, 0x547e),
    guard = u16(ram, 0x547c);
  const rows = new Map<string, FoeRow & { sort: number }>();
  for (let n = 1; n < RECORDS; n++) {
    const e = PLAYER + n * RECORD;
    if (ram[e]! & 0x80) break;
    // Not hostile, put out of the room, or not to be hurt.
    if (!(ram[e + 0x0c]! & 0x80) || ram[e] === 0x7f) continue;
    const type = ram[e + 0x3b]!;
    const name = FOES.find(([a, b]) => type >= a && type <= b)?.[2];
    const life = u16(ram, e + 0x3e),
      full = u16(ram, e + 0x7e);
    if (!name || !life || life >= 0xff00) continue;
    const least = blowOf(max, u16(ram, e + 0x7c));
    const most = least + Math.floor(least / HEART) * 95;
    const [few, many] = [Math.ceil(life / most), Math.ceil(life / least)];
    const harm = (u16(ram, e + 0x3c) * guard) / HEART;
    const row = {
      name,
      count: 1,
      left: full > life ? `${hearts(life)} of ${hearts(full)}` : hearts(life),
      blows: few === many ? String(few) : `${few}-${many}`,
      harm: harm ? hearts(harm + Math.floor(harm / HEART) * LUCK * HEART) : "0",
      sort: life / least,
    };
    const key = [row.name, row.left, row.blows, row.harm].join("/");
    const same = rows.get(key);
    if (same) same.count++;
    else rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.sort - a.sort).map(({ sort: _, ...row }) => row);
}

/** What the things in shops do, by item. */
const DOES: Record<number, string> = {
  0: "Heals half your hearts, 10 at least. Friday uses one when you fall.",
  9: "",
  17: "Saves your game, once.",
  18: "Cures poison.",
  19: "Shakes the room and hits every foe in sight.",
  20: "The sword's bar fills in an instant, again and again, for a while.",
  21: "Cures confusion.",
  28: "Cures paralysis.",
  44: "A gamble: an illness, all hearts, or nine of one thing.",
  45: "Heals all your hearts.",
  46: "Cures poison, confusion and paralysis.",
  48: "Tells how far you are.",
  53: "Rings when a Life Stock is in the room. Kept for good.",
  54: "A gamble: all hearts and nine EkeEke, or a sliver of a heart and no EkeEke.",
  62: "One heart more for good, and four of them make every blow one heart stronger.",
};
export interface ShopRow {
  name: string;
  price: number;
  /** Gold left after it, below 0 for not enough. */
  after: number;
  held: string;
  does: string;
}
const priceIn = (w: World, room: number, item: number): number | null => {
  const base = w.base(room);
  for (let e = w.p.prices; !(w.rom[e]! & 0x80); e += 14)
    if (u16(w.rom, e) === base) return (u16(w.rom, w.p.items + item * 4 + 2) * w.rom[e + (item === THINGS.lifeStock ? 3 : 2)]!) >> 4;
  return null;
};
/** What stands for sale in the room, or null where nothing does. The live list says what is still there. */
export function shopView(w: World, ram: Uint8Array): ShopRow[] | null {
  const room = u16(ram, ROOM);
  const gold = u16(ram, 0x120e);
  const items = new Set<number>();
  for (let n = 1; n < RECORDS; n++) {
    const e = PLAYER + n * RECORD;
    if (ram[e]! & 0x80) break;
    if (ram[e] !== 0x7f && ram[e + 0x3b]! >= ITEM) items.add(ram[e + 0x3b]! - ITEM);
  }
  const rows = [...items].flatMap((item) => {
    const price = item in DOES ? priceIn(w, room, item) : null;
    if (price === null) return [];
    const most = w.rom[w.p.items + item * 4]! & 15;
    const row: ShopRow = {
      name: itemName(w, item),
      price,
      after: gold - price,
      held: item === THINGS.lifeStock ? `${ram[0x547e]! + 1}` : `${held(ram, item)} of ${most}`,
      does: DOES[item]!,
    };
    if (item === 9) row.does = `Harm let through: ${through(ram[SWORD + 1]!)} now, ${through(item)} after.`;
    return [row];
  });
  return rows.length ? rows : null;
}

/** Every Life Stock that lies or is sold somewhere, from the cartridge alone. */
export interface Stock {
  room: number;
  x: number;
  y: number;
  /** Its chest's number, or -1 where it is sold. */
  chest: number;
  price: number | null;
  /** The flag that says it is sold, or -1 where the game keeps none. */
  sold: number;
}
export function stockList(w: World): Stock[] {
  const out: Stock[] = [];
  // A room as it is after some event keeps the chests of the room it stands for.
  for (let room = 0; room < ROOMS; room++)
    for (const t of w.things(room)) {
      const base = w.base(room);
      if (t.type === CHEST && w.inChest(t.chest) === THINGS.lifeStock && !out.some((o) => o.chest === t.chest))
        out.push({ room: base, x: t.x, y: t.y, chest: t.chest, price: null, sold: -1 });
      else if (t.type === ITEM + THINGS.lifeStock && !out.some((o) => o.room === base && o.price !== null))
        out.push({ room: base, x: t.x, y: t.y, chest: -1, price: priceIn(w, room, THINGS.lifeStock), sold: soldFlag(w, room) });
    }
  return out;
}
/** Whether Nigel has this one. */
export const stockFound = (ram: Uint8Array, s: Stock) => (s.chest >= 0 ? chestOpen(ram, s.chest) : s.sold >= 0 && flag(ram, s.sold));
function soldFlag(w: World, room: number): number {
  for (let e = w.p.stocks; !(w.rom[e]! & 0x80); e += 4) if (u16(w.rom, e) === room) return w.rom[e + 2]! * 8 + w.rom[e + 3]!;
  return -1;
}
export interface StocksView {
  hearts: number;
  found: number;
  total: number;
  areas: { name: string; found: number; total: number }[];
  shops: { place: string; price: number; sold: boolean; endless: boolean }[];
}
const SHOPS: Record<number, string> = {
  517: "Kelketo",
  526: "Greedly",
  596: "Massan",
  608: "Gumi's inn",
  615: "Ryuma",
  719: "Verla",
  733: "Destel",
  747: "Kazalt",
};
export function stocksView(all: Stock[], ram: Uint8Array): StocksView {
  const areas = new Map<string, { name: string; found: number; total: number }>();
  const chests = all.filter((s) => s.price === null);
  for (const s of chests) {
    const name = areaOf(s.room) ?? "Elsewhere";
    const a = areas.get(name) ?? { name, found: 0, total: 0 };
    a.total++;
    if (stockFound(ram, s)) a.found++;
    areas.set(name, a);
  }
  return {
    hearts: ram[0x547e]! + 1,
    found: chests.filter((s) => stockFound(ram, s)).length,
    total: chests.length,
    areas: [...areas.values()],
    shops: all
      .filter((s) => s.price !== null)
      // Kazalt's is the one the game keeps no mark for: it stands there again.
      .map((s) => ({ place: SHOPS[s.room] ?? "A shop", price: s.price!, sold: stockFound(ram, s), endless: s.room === 747 })),
  };
}
