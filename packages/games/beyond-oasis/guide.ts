// What stands on the pages beside the map: the way to the next step, the foes in the room, what each weapon
// and move takes from them, and the spirit gems. Read from work RAM and the player's own ROM.
//
// Harm comes from the game's own hit tables and was measured on foes in the running game: the knife, the
// swords, the arrows and the bombs, and what the hearts taken from beaten foes add to a blow.

import { u16 } from "../shared/bytes.ts";
import { LOCKS, PLACES, areaOf, flagSet, isGem, nearestChest, roomId, wayTo } from "./atlas.ts";
import type { Door, Flag, Rooms, Way } from "./atlas.ts";
import { OBJECTS, OBJECT_BYTES, OBJECT_COUNT, ROOM, SPIRITS, STONES, WEAPONS, WEAPON_CHOSEN, X, Y, nameOf, nextStep } from "./panels.ts";

/** What a tap has opened, kept between sessions; all of it waits for the first tap. */
export interface Guide {
  /** Chests, keys, locks, switches and the spirits' places on the area's map. */
  signs: boolean;
  /** The way to the next step of the story. */
  way: boolean;
  /** How a guardian is beaten. */
  boss: boolean;
  /** Where the gems lie. */
  gems: boolean;
}
export const QUIET: Guide = { signs: false, way: false, boss: false, gems: false };

/** Hearts taken from beaten foes: $FF19E8 + $96, 1 at the start, 200 at most. */
const HEARTS = OBJECTS + 0x96;
/** From how many hearts on a blow by hand takes how much more. */
const STRONGER = [
  [10, 1],
  [20, 2],
  [30, 3],
  [40, 4],
  [50, 5],
  [100, 7],
  [200, 11],
];
export const heartBonus = (hearts: number): number => STRONGER.reduce((sum, [from, more]) => (hearts >= from ? more : sum), 0);

/** The least and the most one hit takes with each weapon, by item number; bow and bombs do not grow with the hearts. */
const HARM: Record<number, [number, number]> = {
  1: [1, 1],
  2: [5, 5],
  3: [6, 6],
  4: [6, 10],
  5: [8, 8],
  6: [3, 3],
  7: [4, 4],
  8: [5, 5],
  9: [5, 5],
  10: [6, 7],
  11: [7, 9],
  12: [8, 8],
};
const byHand = (id: number) => id >= 1 && id <= 5;
const harmOf = (id: number, bonus: number): [number, number] => {
  const [least, most] = HARM[id] ?? [1, 1];
  return byHand(id) ? [least + bonus, most + bonus] : [least, most];
};
const span = ([least, most]: [number, number]) => (least === most ? String(least) : `${least} to ${most}`);

// ---- the way

export interface WayView {
  goal: string;
  /** The way there in words, a line each; empty when the step is done in this room. */
  way: string[];
}
/** Where on its room's edge a door lies, in words. */
export function sideOf(d: Door): string {
  const p = PLACES.get(d.from);
  if (!p) return "";
  const x = (d.x - p.part[0]) / (p.part[2] - p.part[0]);
  const y = (d.y - p.part[1]) / (p.part[3] - p.part[1]);
  return `${y < 0.34 ? "north" : y > 0.7 ? "south" : ""}${x < 0.3 ? "west" : x > 0.7 ? "east" : ""}` || "middle";
}
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function wayWords(rooms: Rooms, ram: Uint8Array, names: string[], from: number, way: Way | null): string[] {
  if (!way) return ["The way from here is not on the map."];
  const [first] = way.doors;
  if (!first) return ["It is done in this room."];
  const out = [first.fall ? "Fall through the hole here." : `Take the way out in the ${sideOf(first)}${first.duck ? ", crouching" : ""}.`];
  const last = way.doors.at(-1)!;
  const end = areaOf(last.to);
  if (way.doors.length > 1) out.push(`${count(way.doors.length, "room")} on${end && end !== areaOf(from) ? `, in ${end}` : ""}.`);
  if (way.lock) {
    const chest = nearestChest(rooms, ram, from, way.lock.key);
    const key = nameOf(names, way.lock.key);
    const at = chest && (chest.room === from ? "in this room" : `in ${areaOf(chest.room)}, ${roomName(chest.room)}`);
    out.push(`A door on the way needs a ${key}.${at ? ` The nearest lies ${at}.` : ""}`);
  }
  return out;
}
/** A room by the number the Map's tab shows. */
export const roomName = (room: number): string =>
  `room ${(room >> 8).toString(16)}-${(room & 0xff).toString(16).padStart(2, "0")}`.toUpperCase().replace("ROOM", "room");

export function readWay(rooms: Rooms, ram: Uint8Array): { way: Way | null; to: number | null } {
  const { to } = nextStep(ram);
  return { to, way: to === null ? null : wayTo(rooms, ram, roomId(u16(ram, ROOM)), to) };
}

// ---- foes

/** Our names for the foes. A foe's record says what a plain hit of its takes; where it does not, the most seen. */
const FOES: Record<number, { name: string; harm?: number }> = {
  0x22: { name: "Ogre" },
  0x24: { name: "Dragon", harm: 20 },
  0x26: { name: "Foe" },
  0x28: { name: "Knight" },
  0x2c: { name: "Plop" },
  0x30: { name: "Crab", harm: 20 },
  0x36: { name: "Small bug" },
  0x38: { name: "Soldier" },
  0x58: { name: "Spider" },
  0x68: { name: "Zombie" },
  0x6c: { name: "Snake" },
  0x6e: { name: "Gun turret" },
  0x70: { name: "Rider" },
  0x72: { name: "Gargoyle" },
  0x74: { name: "Worm" },
  0x76: { name: "Bat", harm: 1 },
  0x80: { name: "Fish", harm: 3 },
  0x82: { name: "Spark", harm: 8 },
  0x84: { name: "Foe" },
  0x86: { name: "Mage" },
  0x88: { name: "Red mage" },
  0x8a: { name: "Great worm" },
  0x8c: { name: "Stone titan", harm: 50 },
  0x8e: { name: "Beast man" },
  0x90: { name: "Silver Armlet", harm: 50 },
  0x92: { name: "Flame", harm: 16 },
  0x9c: { name: "Swamp monster", harm: 16 },
  0x9e: { name: "Its hand", harm: 16 },
  0xa2: { name: "Mage", harm: 20 },
  0xa4: { name: "Foe" },
  0xa8: { name: "Serpent" },
  0xb4: { name: "The eyes" },
  0xb6: { name: "False chest", harm: 10 },
  0xb8: { name: "Agito" },
};
/** Guardians by room: how each is beaten, in our words. */
const GUARDIANS: Record<number, string[]> = {
  0x0105: ["Cut its claw first: its grip costs most.", "Step back when it rises to stamp, then strike again."],
  0x0205: ["Strike the hands as they come up at the sides, and the head whenever it shows.", "Dytto's storm hits them all."],
  0x0401: ["Stand still until one swoops and lands, step aside and strike.", "Take them one at a time."],
  0x050a: ["Strike when it stands still or has bounced off a wall, then step back.", "Run when it jumps: rocks fall."],
  0x0704: ["Run when it breathes in, and do not jump.", "Only the small snake in its mouth can be hurt."],
  0x0804: ["Shoot it from afar with the best bow.", "Use a sword when the head comes close. Efreet is no help."],
  0x0a00: ["As before: strike when it stands still, step back.", "Mind the spikes in the floor."],
  0x0a0f: ["Shoot from afar with a bow.", "Cut the green smoke with the knife until it is gone."],
  0x0b0f: [
    "Send the armlet's light at a side eye: the middle one opens.",
    "One blow with a strong sword, then again. Keep out of its beam.",
  ],
  0x0c14: ["Beat the strongest of the foes it calls first.", "It moves about: keep a strong sword and Dytto ready."],
  0x0c15: [
    "Beat the serpents at the sides first: until then the head takes no harm.",
    "HYPER bombs or the best arrows, then blows on the head.",
  ],
};

export interface FoeRow {
  name: string;
  count: number;
  hp: number;
  most: number;
  /** Blows it still takes with the weapon in hand: fewest and most. */
  blows: string;
  /** What one of its hits takes, "" when that is not known. */
  harm: string;
  guardian: boolean;
}
export interface FoesView {
  rows: FoeRow[];
  weapon: string;
  harm: string;
  hp: number;
  hpMax: number;
  /** How the guardian of this room is beaten; null in a room without one. */
  how: string[] | null;
}

export function readFoes(ram: Uint8Array, names: string[]): FoesView {
  const id = ram[WEAPONS + ram[WEAPON_CHOSEN] * 2] || 1;
  const harm = harmOf(id, heartBonus(u16(ram, HEARTS)));
  const how = GUARDIANS[roomId(u16(ram, ROOM))] ?? null;
  const rows: FoeRow[] = [];
  for (let i = 4; i < OBJECT_COUNT; i++) {
    const at = OBJECTS + i * OBJECT_BYTES;
    const type = u16(ram, at);
    const hp = u16(ram, at + 0x8a);
    const known = FOES[type];
    // A foe that is beaten or not up yet has no strength.
    if (!known || !hp || hp > 1000) continue;
    const least = Math.ceil(hp / harm[1]);
    const most = Math.ceil(hp / harm[0]);
    const row: FoeRow = {
      name: known.name,
      count: 1,
      hp,
      most: Math.max(hp, u16(ram, at + 0x88)),
      blows: least === most ? String(least) : `${least} to ${most}`,
      harm: String(u16(ram, at + 0x90) || known.harm || ""),
      guardian: !!how && u16(ram, at + 0x88) >= 50,
    };
    const same = rows.find((r) => r.name === row.name && r.hp === row.hp && r.harm === row.harm);
    if (same) same.count++;
    else rows.push(row);
  }
  rows.sort((a, b) => b.most - a.most);
  return { rows, weapon: nameOf(names, id), harm: span(harm), hp: u16(ram, OBJECTS + 0x8a), hpMax: u16(ram, OBJECTS + 0x88), how };
}

// ---- weapons and moves

export interface ArmsRow {
  /** The item's number; 1 is the knife. */
  id: number;
  name: string;
  /** Uses left over all of its kind; null without end, 0 none held. */
  uses: number | null;
  harm: string;
  held: boolean;
  inHand: boolean;
}
export interface MoveRow {
  /** The presses, with {A} {B} {C} for the buttons. */
  press: string;
  does: string;
  harm: string;
}
export interface ArmsView {
  rows: ArmsRow[];
  /** A weapon lying in the room: what it would take, against the one in hand. */
  near: { name: string; uses: number; harm: string; now: string } | null;
  moves: MoveRow[];
  hearts: number;
  bonus: number;
  /** Hearts at which a blow takes more again, and how much; null at the end. */
  next: { at: number; bonus: number } | null;
}

/** The knife's moves, tried by the buttons on the running game; each harm is the game's for that move. */
const KNIFE: [press: string, does: string, harm: number, last?: number][] = [
  ["{B}", "Stab", 1],
  ["Hold {B}, let go", "Strong stab", 4],
  ["{B} fast", "Flurry, a hit each", 1, 2],
  ["Run, {B}", "Running stab", 5],
  ["Forward x3, {B}", "Lunge", 3, 2],
  ["Back, forward, {B}", "Leap over", 3, 6],
  ["Full circle, {B}", "Spin", 3],
  ["{C}, {B}", "Kick in the air", 2],
];
/** The swords' moves, for the plain one; the others add to it. */
const SWORD: typeof KNIFE = [
  ["{B}, {B}", "Two cuts", 5, 5],
  ["{C}, {B}", "Cut in the air", 5],
  ["Run, {C}, {B}", "Leaping cut", 6],
  ["Circle, back, forward, {B}", "Whirl, last cut", 2, 4],
];

/** Things lying about: eight records of $5A from $FF2ABC, kind 8, the item at +$32 and its uses at +$52. */
const LYING = 0x2abc;
const LYING_BYTES = 0x5a;

export function readArms(ram: Uint8Array, names: string[]): ArmsView {
  const hearts = u16(ram, HEARTS);
  const bonus = heartBonus(hearts);
  const chosen = ram[WEAPON_CHOSEN];
  const hand = ram[WEAPONS + chosen * 2] || 1;
  const rows: ArmsRow[] = [];
  for (let id = 1; id <= 12; id++) {
    let uses: number | null = 0;
    let held = false;
    for (let i = 0; i < 8; i++)
      if (ram[WEAPONS + i * 2] === id) {
        held = true;
        const left = ram[WEAPONS + i * 2 + 1];
        uses = uses === null || left === 0xff ? null : uses + left;
      }
    rows.push({ id, name: nameOf(names, id), uses, harm: span(harmOf(id, bonus)), held, inHand: id === hand });
  }
  let near: ArmsView["near"] = null;
  let nearest = Infinity;
  for (let i = 0; i < 8; i++) {
    const at = LYING + i * LYING_BYTES;
    const id = u16(ram, at + 0x32);
    if (u16(ram, at) !== 8 || !(id in HARM)) continue;
    const far = Math.abs(u16(ram, at + X) - u16(ram, OBJECTS + X)) + Math.abs(u16(ram, at + Y) - u16(ram, OBJECTS + Y));
    if (far >= nearest) continue;
    nearest = far;
    near = { name: nameOf(names, id), uses: ram[at + 0x52], harm: span(harmOf(id, bonus)), now: span(harmOf(hand, bonus)) };
  }
  // BROAD, DEATH and OMEGA add to every cut what they add to the first.
  const [less, more] = hand >= 2 && hand <= 5 ? HARM[hand].map((v) => v - 5) : [0, 0];
  const moves = byHand(hand)
    ? (hand === 1 ? KNIFE : SWORD).map(([press, does, a, b]) => {
        const first = span([a + less + bonus, a + more + bonus]);
        return { press, does, harm: b === undefined || b === a ? first : `${first}, ${span([b + less + bonus, b + more + bonus])}` };
      })
    : [];
  const next = STRONGER.find(([at]) => at > hearts);
  return { rows, near, moves, hearts, bonus, next: next ? { at: next[0], bonus: next[1] } : null };
}

// ---- gems

export interface GemRow {
  spirit: string;
  count: number;
  now: string;
  /** What more gems bring, and from how many on; "" when there is nothing more. */
  next: string;
}
export interface GemsView {
  rows: GemRow[];
  /** The areas with gems not taken yet, and which, as numbers of the four kinds; the whole of it. */
  left: { area: string; kinds: number[] }[];
  total: number;
  found: number;
  /** The nearest one, once asked for. */
  nearest: string[] | null;
}
const GEMS_MOST = 15;
/** What a gem's level does, from the spirits' own routines. */
const DOES: ((n: number) => string)[] = [
  (n) => `Healing gives ${["an eighth", "a quarter", "half", "three quarters", "all"][(n + 1) >> 2]} of your health`,
  (n) => ((n + 1) >> 2 ? `His fire takes ${(n + 1) >> 2} more` : "His fire takes its plain harm"),
  (n) => (n >> 1 ? `His claw takes ${n >> 1} more` : "His claw takes its plain harm"),
  (n) => ((n + 1) >> 2 ? `Its bite takes ${(n + 1) >> 2} more` : "Its bite takes its plain harm"),
];
interface Gem {
  room: number;
  kind: number;
  flag: Flag;
  note?: string;
}
/** The Secret Pit's gems wait on these levels, and one lies on the Secret Crags: no room's list has them. */
const APART: Gem[] = [
  ...[0x65, 0x66, 0x67, 0x68].map((bit, kind) => ({ room: 0x1000, kind, flag: { bank: 1, bit } as Flag, note: `level ${60 + kind * 10}` })),
  { room: 0x1101, kind: 2, flag: { bank: 1, bit: 0x6c } },
];
/** Every gem whose place is known, by the chests of the rooms. */
export function gemList(rooms: Rooms): Gem[] {
  const out: Gem[] = [];
  for (const room of PLACES.keys())
    for (const t of rooms.things(room))
      if (t.type === 0x3c && isGem(t.item) && t.flag?.bank === 1 && !out.some((g) => g.flag.bit === t.flag!.bit))
        out.push({ room, kind: t.item - 0x12, flag: t.flag, note: t.later === "foes" ? "beat the foes first" : undefined });
  return [...out, ...APART];
}

export function readGems(rooms: Rooms, gems: Gem[], ram: Uint8Array, names: string[], where: boolean): GemsView {
  const rows = SPIRITS.map((spirit, i) => {
    const n = ram[STONES + i];
    const now = DOES[i](n);
    let next = "";
    for (let m = n + 1; m <= GEMS_MOST && !next; m++)
      if (DOES[i](m) !== now) next = `${DOES[i](m).replace(/^.*(gives|takes) /, "")} from ${m} on`;
    return { spirit, count: n, now, next };
  });
  const open = gems.filter((g) => !flagSet(ram, g.flag));
  const left: GemsView["left"] = [];
  for (const g of open) {
    const area = areaOf(g.room)!;
    const row = left.find((l) => l.area === area);
    if (row) row.kinds.push(g.kind);
    else left.push({ area, kinds: [g.kind] });
  }
  let nearest: string[] | null = null;
  if (where) {
    const from = roomId(u16(ram, ROOM));
    const best = open
      .map((gem) => ({ gem, way: wayTo(rooms, ram, from, gem.room) }))
      .filter((b): b is { gem: Gem; way: Way } => b.way !== null)
      .sort((a, b) => a.way.doors.length + (a.way.lock ? 6 : 0) - b.way.doors.length - (b.way.lock ? 6 : 0))[0];
    if (best) {
      const { gem, way } = best;
      const place = way.doors.length ? `${areaOf(gem.room)}, ${roomName(gem.room)}` : "this room";
      nearest = [`Nearest: ${SPIRITS[gem.kind]}'s, in ${place}${gem.note ? ` (${gem.note})` : ""}.`];
      if (way.doors.length) nearest.push(...wayWords(rooms, ram, names, from, way));
    }
  }
  for (const l of left) l.kinds.sort((a, b) => a - b);
  return { rows, left, total: gems.length, found: gems.length - open.length, nearest };
}

/** The game's own keys, for the area's map: how many of each are held. */
export const KEY_ITEMS = Object.values(LOCKS);
