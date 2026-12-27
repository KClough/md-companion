// Buck Rogers: Countdown to Doomsday: what the journal can say, in our own words. It holds spoilers;
// a line reaches the player only once the running game has set the mark beside it. Pure.
//
// The game's scripts keep their story in work RAM: a bit or a byte is set as a scene plays and is
// tested before the scene could play again. Which mark belongs to which scene was read from the
// scripts, unpacked by the game's own loader, and each was then seen to happen in play.
// A scene that has not been seen has no line here; the areas entered, the
// fights and the team's own news are told everywhere. A line says only what is true whichever way
// the player answered.

import { AREA, DECK, FLOOR, PORT, SITE } from "./facts.ts";

/** Whether an area is walked square by square, and what to call it. */
export interface AreaFacts {
  name: string;
  /** False in space and in the wilderness, where there is no floor plan. */
  plan: boolean;
  /** The area is a different place at each visit (a boarded ship), so its map starts again. */
  fresh?: true;
}

const AREAS: Record<number, AreaFacts> = {
  0x10: { name: "Chicagorg spaceport", plan: true },
  0x11: { name: "Salvation III", plan: true },
  0x20: { name: "Derelict ship", plan: true },
  0x21: { name: "Derelict ship", plan: true },
  0x22: { name: "The team's rocket", plan: false },
  0x23: { name: "Mined asteroid", plan: true },
  0x30: { name: "RAM asteroid base", plan: true },
  0x31: { name: "RAM asteroid base, lower level", plan: true },
  0x32: { name: "Talon's cruiser", plan: true },
  0x34: { name: "Boarded ship", plan: true, fresh: true },
  0x40: { name: "Martian desert", plan: false },
  0x41: { name: "Desert runner village", plan: true },
  0x42: { name: "Gradivus Mons", plan: true },
  0x43: { name: "Asteroid site", plan: true },
  0x50: { name: "Venusian lowlands", plan: false },
  0x51: { name: "Lowlander village", plan: true },
  0x52: { name: "RAM base on Venus", plan: true },
  0x53: { name: "Tunnels under Venus", plan: true },
  0x60: { name: "Mariposa Three", plan: true },
  0x61: { name: "Mariposa Three, inner ring", plan: true },
  0x62: { name: "Mariposa Three, the weapon", plan: true },
  0x63: { name: "Spaceport", plan: true },
};

const PORTS = [
  "Hielo",
  "New Elysium",
  "Tycho",
  "Pavonis",
  "Ceres",
  "Vesta",
  "Fortuna",
  "Pallas",
  "Psyche",
  "Juno",
  "Hygeia",
  "Aurora",
  "Thule",
];
const SITES: Record<number, string> = {
  9: "Rendezvous near Juno",
  10: "Listening post near Hygeia",
  11: "Talon's base near Aurora",
  12: "Thule prison",
};

export interface Place {
  /** The map it is drawn on: the same key is the same floor plan. */
  key: string;
  title: string;
  plan: boolean;
  fresh: boolean;
}

const hex = (n: number): string => n.toString(16);

/** The place the party is in. `part` tells apart the decks and caves that share one map. */
export function placeOf(ram: Uint8Array, map: number, part: string): Place | null {
  const area = ram[AREA];
  const facts = AREAS[area];
  if (!facts) return null;
  let title = facts.name;
  let key = hex(map);
  if (area === 0x20 || area === 0x21) title += `, deck ${ram[DECK]}`;
  else if (area === 0x52 && ram[FLOOR] >= 1 && ram[FLOOR] <= 4) title += `, floor ${ram[FLOOR]}`;
  else if (area === 0x63) {
    title = PORTS[ram[PORT]] ?? title;
    key += `p${ram[PORT]}`;
  } else if (area === 0x43) {
    title = SITES[ram[SITE]] ?? title;
    key += `s${ram[SITE]}`;
  }
  return { key: `${key}:${part}`, title, plan: facts.plan, fresh: facts.fresh === true };
}

export interface Mark {
  id: string;
  /** Work RAM, and the bits that say so. */
  at: number;
  bits: number;
  /** Only while this area is loaded (its marks are cleared or used again elsewhere). */
  area?: number;
  say: string;
}

const mark = (id: string, at: number, bits: number, say: string, area?: number): Mark => ({
  id,
  at,
  bits,
  say,
  ...(area === undefined ? {} : { area }),
});

export const MARKS: readonly Mark[] = [
  // Chicagorg: the area's own marks, cleared when it is left.
  mark("officer", 0x97f7, 0x01, "A dying officer said the missile defences are down and must be switched back on.", 0x10),
  mark("transports", 0x97f7, 0x04, "RAM transports landed Terrine troops on the tarmac.", 0x10),
  mark("wounded-officer", 0x97f7, 0x40, "A wounded officer said the manual missile controls are in the east.", 0x10),
  mark("ward", 0x97f8, 0x08, "Found the ward full of wounded.", 0x10),
];

export const markSet = (ram: Uint8Array, m: Mark): boolean => (m.area === undefined || ram[AREA] === m.area) && (ram[m.at] & m.bits) !== 0;

/** What going from one area to another says that no mark does. */
export function crossing(from: number, to: number): string | null {
  if (from === 0x10 && to === 0x11)
    return "Saved the missile defences. RAM's attack on Chicagorg failed, and the team was taken to Salvation III.";
  return null;
}
