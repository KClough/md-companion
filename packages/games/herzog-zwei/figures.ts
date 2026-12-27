// What Herzog Zwei's units can do and what their orders really are, for the Buy, Map and Status
// panels: the figures from the game's own tables, the rest from its code. Pure.
//
// The tables lie at the same place in both cartridges: UnitStats $5DC00 ($20 bytes a type: price +$08,
// armour +$0A, size +$0C, shots +$0D, fuel +$0E, speed +$11, fuel a step +$13, a shot's speed +$14, life
// +$15, wait +$16 and harm +$17, sight +$18, time to build +$19, missiles +$1A and the wait between two
// +$1D, orders +$1E) and OrderInfo $5DE20. How the game uses them, each read in its code and tried on
// the running game with units put down for it:
// - A unit thinks every 12 frames, and fires on every fourth thought, or the eighth when its wait is
//   longer than four (in front of the other HQ on every second one): 48 or 96 frames between shots.
//   A missile follows the last after its own wait.
// - A shot takes its harm off the armour; what falls below nought is destroyed, so 64 armour stands
//   four shots of 16 and goes at the fifth. The gun turret fires two shots at a time.
// - A unit moves speed / 8 pixels every second frame on open ground, and each new 8-pixel step costs its fuel.
// - A shot flies speed / 8 pixels a frame for its life; a unit looks for foes `sight` squares round it.
// - A missile only ever flies at the other side's mech, in either form, from 256 pixels.
// - A shot at an HQ takes half its harm. The computer's shots harm half as much again (type C, or in
//   types A and B once it is hard pressed) or twice as much (type D), and its HQ then loses a
//   quarter or a half less.

import { u16 } from "../shared/bytes.ts";
import { MAX, MECHS, SQUARE_PIXELS, UNIT_NAMES } from "./panels.ts";

const UNIT_STATS = 0x5dc00;
const DIFFICULTY = 0xf84b;
const BOOST = 0xf92e;
const FRAMES = 60;
const THINK = 12;

/** What each unit is, as its picture shows. */
export const UNIT_KINDS: Record<number, string> = {
  0: "Armoured car",
  1: "Tank",
  2: "Missile tank",
  3: "Gunboat",
  4: "Truck",
  5: "Gun turret",
  8: "One man on foot",
  9: "Motorbike",
};
/** Three letters at most, for a column's head. */
export const UNIT_SHORT: Record<number, string> = { 0: "AMR", 1: "TAX", 2: "SAM", 3: "ST", 4: "SUP", 5: "GRM", 8: "INF", 9: "FWA" };
export const INFANTRY = 8;
const SUPPLY = 4;
/** Men a base takes. */
export const MEN = 4;

export interface Figures {
  type: number;
  armour: number;
  /** Harm of one firing, 0 for none; the frames between two; how many there are; how far, in squares. */
  gun: { harm: number; every: number; count: number; reach: number } | null;
  missile: { harm: number; every: number; count: number; reach: number } | null;
  /** Pixels a second on open ground. */
  speed: number;
  /** Squares on a full tank at most; null: needs no fuel. */
  drives: number | null;
  fuel: number;
  shots: number;
  missiles: number;
  /** Seconds to build. */
  build: number;
}

export function figures(rom: Uint8Array): Figures[] {
  if (rom.length < UNIT_STATS + 0x200) return [];
  return Object.keys(UNIT_NAMES).map((key) => {
    const type = Number(key);
    const at = UNIT_STATS + type * 0x20;
    const b = (o: number) => rom[at + o]!;
    const twin = type === 5 ? 2 : 1;
    const speed = (b(0x11) * 32 * (FRAMES / 2)) / 256;
    const use = b(0x13);
    const flies = (b(0x14) * 32 * b(0x15)) / 256;
    return {
      type,
      armour: u16(rom, at + 0x0a),
      gun: flies
        ? {
            harm: b(0x17) * twin,
            every: (b(0x16) > 4 ? 8 : 4) * THINK,
            count: Math.floor(b(0x0d) / twin),
            reach: Math.min(b(0x18), Math.floor(flies / SQUARE_PIXELS)),
          }
        : null,
      missile: b(0x1a) ? { harm: Math.min(255, b(0x17) * 3), every: Math.ceil(b(0x1d) / 4) * 4 * THINK, count: b(0x1a), reach: 8 } : null,
      speed,
      drives: use ? Math.floor((Math.floor(u16(rom, at + 0x0e) / use) * 8) / SQUARE_PIXELS) : null,
      fuel: u16(rom, at + 0x0e),
      shots: b(0x0d),
      missiles: b(0x1a),
      build: (b(0x19) * 128) / FRAMES,
    };
  });
}

/** How much more the computer's shots harm now, and how much of yours its HQ feels: 1 and 1 between two players. */
export interface Edge {
  harm: number;
  hq: number;
}
export function computersEdge(ram: Uint8Array): Edge {
  if (!isComputer(ram) || ram[MECHS[0]]! & 1) return { harm: 1, hq: 1 };
  const type = ram[DIFFICULTY]!;
  if (type === 2) return { harm: 1.5, hq: 0.75 };
  if (type > 2) return { harm: 2, hq: 0.5 };
  return u16(ram, BOOST) & 0x8000 ? { harm: 1.5, hq: 0.75 } : { harm: 1, hq: 1 };
}
/** The other side is played by the computer (bit 0 of its mech's flags). */
export const isComputer = (ram: Uint8Array): boolean => (ram[MECHS[1]]! & 1) !== 0;

/** Shots that destroy `armour`: the one that takes it below nought. */
export const shotsFor = (armour: number, harm: number): number => Math.floor(armour / harm) + 1;

/** Shots `me` needs for `foe`, or null when it cannot; and who is left when both stand and fire: 1 me, -1 the foe, 0 too close to say. */
export function duel(me: Figures, foe: Figures, edge = 1): { shots: number | null; wins: number } {
  const need = (a: Figures, b: Figures, more: number) => {
    if (!a.gun) return null;
    const shots = shotsFor(b.armour, Math.floor(a.gun.harm * more));
    return shots <= a.gun.count ? { shots, time: (shots - 1) * a.gun.every } : null;
  };
  const mine = need(me, foe, 1);
  const theirs = need(foe, me, edge);
  // A truck shoots nobody but drives off when it is hit: neither wins.
  if (foe.type === SUPPLY) return { shots: mine?.shots ?? null, wins: 0 };
  const wins = !mine ? (theirs ? -1 : 0) : !theirs || theirs.time > mine.time * 1.5 ? 1 : mine.time > theirs.time * 1.5 ? -1 : 0;
  return { shots: mine?.shots ?? null, wins };
}

/** Shots for the other mech: a missile finds it anywhere, a gun only on foot. */
export function mechShots(me: Figures): number | null {
  const w = me.missile ?? me.gun;
  const shots = w ? shotsFor(MAX.armour, w.harm) : 0;
  return w && shots <= w.count ? shots : null;
}

/** What a full load takes off the other HQ at most. */
export const hqLoad = (me: Figures, edge: Edge): number => {
  if (!me.gun) return 0;
  const half = me.gun.harm >> 1;
  return me.gun.count * (edge.hq === 0.75 ? half - (half >> 2) : edge.hq === 0.5 ? half >> 1 : half);
};

const squares = (n: number) => `${n} square${n === 1 ? "" : "s"}`;

/** An order in plain words: what the unit does, when it stops and what it cannot do. */
export function orderWords(order: number, me: Figures, edge: Edge): string {
  const { gun, missile, type } = me;
  const seconds = me.drives === null ? 0 : Math.round((me.drives * SQUARE_PIXELS) / me.speed);
  const dry = seconds ? `Dry after ${seconds} seconds of driving at most. It never comes home to refuel.` : "Needs no fuel.";
  const fires = [
    gun ? `Shoots what comes within ${squares(gun.reach)}` : "",
    missile
      ? `${gun ? "and sends" : "Sends"} missiles at the other mech within ${squares(missile.reach)}${gun ? "" : ", at nothing else"}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  switch (order) {
    case 1:
      return `Stays where you put it down. ${fires}. Burns no fuel. Silent once its ${missile && !gun ? `${missile.count} missiles` : "shots"} are gone.`;
    case 2:
      return `Wanders within 2 squares of where you put it down${gun ? " and stops to shoot" : ""}. ${dry}`;
    case 3:
      return type === INFANTRY
        ? `Walks straight at the nearest base that is not yours and goes in: one of the ${MEN} men it takes, and gone from the field. Shoots on the way. Needs no fuel.`
        : `Drives to the nearest base that is not yours and waits beside it. Only Infantry can take it. Once it is yours it goes on to the next. ${dry}`;
    case 5:
      return `Stays where you put it down. A foe within 4 squares: it drives out, shoots and comes back to its place. Burns fuel only then.`;
    case 9:
      return `The same walk into the nearest base as Take outposts, for more money. It never stops for a foe, and holds a way round longer when something stands in front.`;
    case 10:
      return gun
        ? `Drives to the other HQ and fires at it. One full load takes ${hqLoad(me, edge)} of its ${MAX.hq} at most, then it sits there empty. ${me.drives === null ? "Needs no fuel." : `Drives ${squares(me.drives)} on one tank at most.`}`
        : `Drives to the other HQ but cannot harm it: its missiles only fly at the mech. Good beside others, a waste alone.`;
    case 15:
      return `Waits until a unit of yours within 6 squares has under a quarter of its fuel or shots, then drives there and fills it. Mends no armour, serves no boat. Needs no fuel.`;
  }
  return "";
}

/** Under a quarter, as the game's own Supply truck asks; `empty`: nothing left. */
export interface Short {
  fuel: "" | "low" | "empty";
  shots: "" | "low" | "empty";
}
export function shortOf(me: Figures, unit: { fuel: number; ammo: number; missiles: number }): Short {
  const of = (n: number, full: number) => (n === 0 ? "empty" : n < Math.floor(full / 4) ? "low" : "");
  const arms = [...(me.gun ? [of(unit.ammo, me.shots)] : []), ...(me.missile ? [of(unit.missiles, me.missiles)] : [])] as Short["shots"][];
  return {
    fuel: me.drives === null || me.speed === 0 ? "" : of(unit.fuel, me.fuel),
    // Empty only when nothing it fires is left; short when either runs low.
    shots: !arms.length || arms.every((a) => !a) ? "" : arms.every((a) => a === "empty") ? "empty" : "low",
  };
}
