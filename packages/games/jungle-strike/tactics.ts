// Jungle Strike's facts for what the Strike games' tables say (../desert-strike/tactics.ts): how many shots
// each weapon needs for each enemy and what its shots take off you, the danger zones, how long the
// fuel lasts and how far the next drum is, what each mission counts, what loses the campaign, the
// co-pilots' and the vehicles' figures, and the campaign codes met so far. Pure; reads only.
//
// Where each comes from (68000 addresses in the ROM):
// - A kind's record: +4 armour, +6 its class (names: longs at $E4662), +$E side (bit 3 yours, bit 4 the
//   enemy's), +$1E, +$22, +$26 its weapons. A weapon's type: +4 ticks between shots, +8 damage,
//   +$C how far it is fired from, +$22 its name. A hit takes the damage off at $42960.
// - Danger zones: a byte for each square of 512 pixels, twice (the longs at $FF2848 and $FF284C, the
//   row's length at $FF2850), looked up under the enemy that would fire ($44E84). While it stands in
//   one, its shots of 20 or more take double, come twice as fast ($44BAC) and, by the first map, from
//   twice as far ($44F0C); your shots take a quarter off anything armed ($4298C). What makes a zone
//   takes it away again once shot or picked up (event $26 of its placement, run at $3F7C2).
// - Missions: event $1A of a placement adds to a mission's count ($44A30): on $12 or $16 it was shot,
//   on $2A the winch took it.
// - Losing the campaign: a list for each campaign at $E6BBC, how many are left to lose at $FF110E.
// - Fuel: 2 is taken when the clock at $FF1288 passes a multiple of 256 ($3C610, $3C62C), sometimes
//   not when the game is busy, so the time given is the least it lasts.
// - Co-pilots: words at $7E6D6 (reach), $7E6E0 (winch) and $7E6EA (halvings of the reload).
// - Vehicles: records of $5A bytes from $EBFA8: the kind's placement, seats at +8.

import { s16, s8, u16, u32 } from "../shared/bytes.ts";
import { cellsOf, gunsOf, inRom, text } from "../desert-strike/tactics.ts";
import type { CrewMember, Craft, Effect, TacticsFacts } from "../desert-strike/tactics.ts";
import { plainName, remembered } from "../desert-strike/panels.ts";
import { JUNGLE_OBJECTS } from "./module.ts";

const CLASS_NAMES = 0xe4662;
const VEHICLES = 0xebfa8;
const VEHICLE_SIZE = 0x5a;
const COPILOT_TEXT = 0x7ec48;

/** Capitals and spellings the game's shortened words need. */
const PROPER: [RegExp, string][] = [
  [/^Un /, "UN "],
  [/ akbar$/, " Akbar"],
  [/^Air force (1|one)$/, "Air Force One"],
  [/^Acar$/, "ACAR"],
  [/^Pows$/i, "POWs"],
  [/^POW's$/, "POWs"],
  [/^Missles?$/, "Missiles"],
  [/^Rocket$/, "Rockets"],
  [/^Ironbombs$/, "Iron bombs"],
  [/ bldg\.$/, " building"],
  [/^White house$/, "White House"],
  [/^Library of congress$/, "Library of Congress"],
  [/^Jefferson memorial$/, "Jefferson Memorial"],
  [/ expert$/, " expert"],
];
const properly = remembered((name) => PROPER.reduce((n, [from, to]) => n.replace(from, to), name));

/** A placement's events: runs of code, length, two bytes of what, and its figures, up to a 0. */
function eventsAt(rom: Uint8Array, at: number, row: number): Effect[] {
  const out: Effect[] = [];
  for (let n = 0; n < 40 && at + 16 < rom.length && rom[at]; n++) {
    const [code, length, table, what] = rom.subarray(at, at + 4);
    const b = at + 4;
    const pickup = code === 0x2a;
    if (table !== 6 && table !== 10) {
      if (what === 0x1a) out.push({ pickup, mission: { number: rom[b], add: s8(rom, b + 1) } });
      else if (what === 0x26 && row > 0 && u16(rom, b) !== 0) out.push({ pickup, ends: cellsOf(rom, b + 4) });
    }
    at += 2 + length;
  }
  return out;
}

/** The game's name for a class of thing, put plainly; the few it shortens or leaves vague are written out. */
const WRITTEN_OUT: Record<number, string> = {
  1: "Enemy gun",
  2: "Armoured car",
  9: "Enemy building",
  17: "Enemy commander",
  28: "Executive building",
  35: "Government building",
  49: "Washington Monument",
  64: "Bazooka soldier",
  72: "Car bomb",
  83: "The other vehicle",
};
function className(rom: Uint8Array, n: number, campaign: number): string {
  // In campaign 5 the class it calls plutonium is the explosives (its own words for losing them say so).
  if (campaign === 4 && n === 55) return "Explosives";
  if (WRITTEN_OUT[n]) return WRITTEN_OUT[n];
  const at = n > 0 && n < 86 ? u32(rom, CLASS_NAMES + n * 4) : 0;
  return inRom(rom, at) ? properly(plainName(text(rom, at))) : "";
}

const VEHICLE_NAMES: Record<number, string> = { 6: "Helicopter", 0x12: "Hovercraft", 0x16: "Motorbike", 0x1a: "Stealth jet" };

/** The four vehicles as the ROM lists them. */
export function vehicles(rom: Uint8Array): Craft[] {
  const out: Craft[] = [];
  for (let at = VEHICLES; at + VEHICLE_SIZE < rom.length && u32(rom, at) !== 0 && out.length < 8; at += VEHICLE_SIZE) {
    const kind = u32(rom, at);
    if (!inRom(rom, kind, 0x36)) break;
    const code = rom[kind + 0xc];
    const name = VEHICLE_NAMES[code] ?? "Vehicle";
    // The jet's rounds are never taken off ($3BFDA) and it burns no fuel ($3BFC4).
    out.push({ code, name, armour: u16(rom, kind + 4), seats: rom[at + 8], guns: gunsOf(rom, kind, properly), free: code === 0x1a });
  }
  return out;
}

/** The five co-pilots: name, how far from the usual reach they fire, how near the winch must be, and how many times as fast they reload. */
export function copilots(rom: Uint8Array): CrewMember[] {
  return [0, 1, 2, 3, 4].map((i) => {
    const at = u32(rom, COPILOT_TEXT + i * 4);
    const whole = inRom(rom, at) ? text(rom, at + 3) : "";
    return {
      name: whole.split(":")[0],
      reach: 200 + s16(rom, 0x7e6d6 + i * 2),
      winch: 0x17 + s16(rom, 0x7e6e0 + i * 2),
      rate: 1 << u16(rom, 0x7e6ea + i * 2),
    };
  });
}

const LETTERS = 0x38757;
const SHIFTED = 0x38771;
/** A code's campaign (from 1), or 0 when its letters are not a true code: each letter moved on by the ones before it, the last a sum of the rest ($388EC, $3886C, $3889E). */
export function codeCampaign(rom: Uint8Array, letters: string): number {
  if (letters.length !== 11) return 0;
  const plain = text(rom, LETTERS, 25);
  const moved = text(rom, SHIFTED, 25);
  const out: number[] = [];
  let sum = 0;
  for (const c of letters) {
    const n = moved.indexOf(c);
    if (n < 0) return 0;
    // The sum of the letters so far, each with one added, is what this one was moved on by.
    const was = (((n - sum - 1) % 25) + 25) % 25;
    out.push(was);
    sum += was + 1;
  }
  const total = out.slice(0, 10).reduce((a, n) => a + plain.charCodeAt(n) - 65, 0);
  return total % 25 === out[10] && out[0] < 9 ? out[0] + 1 : 0;
}

export const JUNGLE_TACTICS: TacticsFacts = {
  objects: JUNGLE_OBJECTS,
  campaign: 0x10b2,
  pointer: 0x29e8,
  position: 0x22,
  weapons: [0x34, 0x38, 0x3c],
  freeAt: 0x14,
  clock: 0x1288,
  burns: { at: 0x104a, bit: 0x20 },
  // Measured: 3.0 to 3.1.
  speed: 3,
  zones: { maps: [0x2848, 0x284c], row: 0x2850, header: 0x283c },
  progress: 0x10da,
  losses: { list: 0xe6bbc, left: 0x110e },
  nearBy: 400,
  // $44AF2.
  far: (dx, dy) => Math.max(dx, dy) + Math.min(dx, dy) / 2,
  className,
  kindNames: {},
  zonesFirst: true,
  properly,
  thingEffects: (rom, ram, t, row) => (t.flags & 0x8000 && !t.taken ? eventsAt(rom, u32(ram, t.at) + 0x1a, row) : []),
  structureEffects: (rom, ram, s, row) => (ram[s.at + 0x19] & 0x80 ? eventsAt(rom, u32(ram, s.at + 0xc) + 0x22, row) : []),
  isFuel: (t) => t.pickup === 1,
  isLanding: (t) => t.pickup === 6 || t.pickup === 7 || t.pickup === 15,
  mend: 0x13a2,
  copilots,
  crewChosen: 0x1098,
  crafts: vehicles,
  craftAt: 0x12e2,
  code: { at: 0x1088, length: 11, campaignOf: codeCampaign },
};
