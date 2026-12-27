// What Cannon Fodder keeps of the phase being played, read from work RAM: the pointer, the view, the
// squad, every man, vehicle and door, the aims and the ground. Pure, and it only looks.
//
// Places are the game's own map pixels, 16 to a square. The console's picture shows them from its
// 32nd pixel on; the first 48 are the game's own bar.
import { s16, u16, u32 } from "../shared/bytes.ts";

/** The game's screens, by the number it keeps of the one it runs (times 16). */
const SCREEN = 0x1b74;
const NEXT_SCREEN = 0x1b72;
export const SCREENS = { phase: 1, briefing: 2, hill: 5, load: 13 } as const;
/** Set while the directions move the pointer: in play, and not in the bar opened with Start. */
const POINTER_LIVE = 0x1c88;
/** The routine run each frame: this one, with the pointer not live, is the bar opened with Start. */
const EACH_FRAME = 0x1b76;
const BAR_ROUTINE = 0x3b84;
/** Frames the pointer still glides to the next thing on the bar. */
const GLIDE = 0x1c70;
/** A Sega Mouse was found at power-on: the pad is not read then. */
const MOUSE = 0x1c8c;

/** The buttons as the game keeps them, a byte each that is not 0 while it is down. */
const HELD = { Up: 0x1b7e, Down: 0x1b80, Left: 0x1b82, Right: 0x1b84, B: 0x1b86, C: 0x1b88, A: 0x1b8a, Start: 0x1b8c } as const;
export type Button = keyof typeof HELD;

const POINTER_X = 0x2da2;
const POINTER_Y = 0x2da4;
const WENT_X = 0x2da6;
const WENT_Y = 0x2da8;
const SPEED_X = 0x2daa;
const SPEED_Y = 0x2dac;
const HELD_FOR = 0x1c8d;
/** The pointer's tip is this far right of the place the game keeps, in the console's picture. */
export const TIP = 16;
export const POINTER = { left: 0x21, right: 0x12c, top: 4, bottom: 0xdf } as const;

const VIEW_X = 0x285a;
const VIEW_Y = 0x285e;
/** The console's picture: where the map's left edge would be with the view at 0, and where the bar ends. */
export const FIELD_X = 32;
export const BAR_W = 48;
export const SCREEN_W = 320;
export const SCREEN_H = 224;

/** A press of A the game has not acted on (-1), or has (1) while the button stays down. */
const PRESS_A = 0x2826;
const FIRING = 0x2824;
/** A grenade or a rocket was asked for and has not left yet. */
const THROW_ASKED = 0x282a;
const SQUAD = 0x2906;
const LEADER = 0x2904;
/** The vehicle the squad works, as an address; 0 on foot. */
const VEHICLE = 0x2e9e;
const MEN_IN_SQUAD = 0x2990;
/** Per squad: 3 for rockets, 1 for grenades; how many it has of each. */
const WEAPON = 0x29f4;
const GRENADES = 0x3910;
const ROCKETS = 0x3916;
/** Per squad: game steps in which another order is added to the last one instead of taking its place. */
const ORDER_FRESH = 0x37a2;
const ENDED = 0x3082;
/** The aims, a word each, set or not: in the order the briefing's lines have in the cartridge. */
const AIMS = 0x2ff8;
const HOSTAGES_LEFT = 0x3924;
const LEADER_CAUGHT = 0x300c;
const PHASE = 0x1d66;

const THINGS = 0x41f4;
const THING_BYTES = 0x76;
/** The last two of the game's 45 are its own marks over the squad. */
const THING_COUNT = 43;
const NOWHERE = -0x8000;

const MAP = 0x9628;
const CELLS = 0x962e;
export const SQUARE = 16;

/** The number of the screen the game runs. */
export const screen = (r: Uint8Array): number => (u16(r, SCREEN) >> 4) & 15;
/** In a phase, with the bar shut and the pointer the player's. */
export const inPlay = (r: Uint8Array) =>
  screen(r) === SCREENS.phase && r[POINTER_LIVE] !== 0 && s16(r, NEXT_SCREEN) < 0 && !u16(r, ENDED) && !mouse(r);
/** In a phase, with the bar opened by Start. */
export const barOpen = (r: Uint8Array) => screen(r) === SCREENS.phase && !r[POINTER_LIVE] && u32(r, EACH_FRAME) === BAR_ROUTINE;
export const inPhase = (r: Uint8Array) => screen(r) === SCREENS.phase;
export const mouse = (r: Uint8Array) => r[MOUSE] !== 0;
export const gliding = (r: Uint8Array) => u16(r, GLIDE) !== 0;
/** The game has seen this button go down and not up again. */
export const down = (r: Uint8Array, button: Button) => r[HELD[button]] !== 0;

export interface Place {
  x: number;
  y: number;
}
export const pointer = (r: Uint8Array): Place => ({ x: s16(r, POINTER_X), y: s16(r, POINTER_Y) });
export const view = (r: Uint8Array): Place => ({ x: s16(r, VIEW_X), y: s16(r, VIEW_Y) });
/** The map's place under a pixel of the console's picture. */
export const onMap = (r: Uint8Array, x: number, y: number): Place => {
  const v = view(r);
  return { x: x - FIELD_X + v.x, y: y + v.y };
};
/** The pointer's place for its tip on a place of the map. */
export const pointerFor = (r: Uint8Array, at: Place): Place => {
  const v = view(r);
  return { x: at.x - v.x + FIELD_X - TIP, y: at.y - v.y };
};
export const clampPointer = (p: Place): Place => ({
  x: Math.max(POINTER.left, Math.min(POINTER.right, p.x)),
  y: Math.max(POINTER.top, Math.min(POINTER.bottom, p.y)),
});

/**
 * How far the pointer goes in the next frame with these directions held (-1, 0 or 1 each way): 2
 * pixels, and 2 more every eighth frame a way stays the same, up to 12. One count serves both ways.
 */
export function pointerStep(r: Uint8Array, x: number, y: number): Place {
  let count = (r[HELD_FOR] - 1) & 255;
  const step = (want: number, went: number, speed: number) => {
    if (want !== went) {
      count = 0;
      return want;
    }
    if (count & 7) return speed;
    const more = want + speed;
    return Math.abs(more) <= 12 ? more : speed;
  };
  const dx = step(x * 2, s16(r, WENT_X), s16(r, SPEED_X));
  return { x: dx, y: step(y * 2, s16(r, WENT_Y), s16(r, SPEED_Y)) };
}

export const waitingPress = (r: Uint8Array) => s16(r, PRESS_A) < 0;
export const pressTaken = (r: Uint8Array) => s16(r, PRESS_A) > 0;
export const firing = (r: Uint8Array) => u16(r, FIRING) !== 0;
export const throwAsked = (r: Uint8Array) => u16(r, THROW_ASKED) !== 0;

/** The squad under the player's command, 0 to 2; -1 with none left. */
export const squad = (r: Uint8Array) => s16(r, SQUAD);
/** Another order now would be added to the last one, as the game's way to lay a path. */
export const orderFresh = (r: Uint8Array) => squad(r) >= 0 && u16(r, ORDER_FRESH + squad(r) * 2) !== 0;
export const inVehicle = (r: Uint8Array) => u32(r, VEHICLE) !== 0;
export type Heavy = "grenade" | "rocket";
export const weapon = (r: Uint8Array): Heavy => (u16(r, WEAPON + Math.max(0, squad(r)) * 2) === 3 ? "rocket" : "grenade");
export const countOf = (r: Uint8Array, kind: Heavy) => (squad(r) < 0 ? 0 : u16(r, (kind === "rocket" ? ROCKETS : GRENADES) + squad(r) * 2));
/** What B with A throws: the weapon chosen, or the other one when that one is used up. */
export const heavy = (r: Uint8Array): Heavy | null => {
  const chosen = weapon(r),
    other = chosen === "rocket" ? "grenade" : "rocket";
  return countOf(r, chosen) ? chosen : countOf(r, other) ? other : null;
};

/** What a thing on the map is to the player. */
export type Kind =
  | "man"
  | "enemy"
  | "building"
  | "vehicle"
  | "enemyVehicle"
  | "civilian"
  | "hostage"
  | "tent"
  | "grenades"
  | "rockets"
  | "bonus";
export interface Thing {
  /** Its place in the game's list. */
  at: number;
  type: number;
  kind: Kind;
  /** The left of its picture and its feet; `up` is how far it is in the air. */
  x: number;
  y: number;
  up: number;
  squad: number;
}
/** The game's numbers for its things: from public notes on the game, checked against its pictures and its own counts. */
const KINDS: Partial<Record<number, Kind>> = {
  0: "man",
  5: "enemy",
  // The one with a rocket launcher.
  0x24: "enemy",
  0x14: "building",
  0x19: "building",
  0x58: "building",
  0x64: "building",
  0x6c: "building",
  0x6d: "building",
  0x6e: "building",
  0x25: "grenades",
  0x26: "rockets",
  0x3d: "civilian",
  0x3e: "civilian",
  // He throws spears, but to shoot him is to shoot a civilian.
  0x46: "civilian",
  0x48: "hostage",
  // The enemy leader who is to be brought in alive: the game counts him with the hostages.
  0x6a: "hostage",
  0x49: "tent",
  0x3f: "vehicle",
  0x40: "vehicle",
  0x41: "vehicle",
  0x4e: "vehicle",
  0x4f: "vehicle",
  0x31: "vehicle",
  0x32: "vehicle",
  0x33: "vehicle",
  0x34: "vehicle",
  0x65: "vehicle",
  0x66: "vehicle",
  0x67: "vehicle",
  0x68: "vehicle",
  0x28: "enemyVehicle",
  0x2a: "enemyVehicle",
  0x2b: "enemyVehicle",
  0x2c: "enemyVehicle",
  0x45: "enemyVehicle",
  0x50: "enemyVehicle",
  0x51: "enemyVehicle",
  0x52: "enemyVehicle",
  0x54: "enemyVehicle",
  0x55: "enemyVehicle",
  0x69: "enemyVehicle",
  0x6b: "enemyVehicle",
  0x5d: "bonus",
  0x5e: "bonus",
  0x5f: "bonus",
  0x60: "bonus",
  0x62: "bonus",
};
const WORDS: [string, number[]][] = [
  ["Jeep", [0x3f, 0x40, 0x50, 0x51, 0x52]],
  ["Tank", [0x41, 0x45]],
  ["Gun", [0x4e, 0x4f, 0x54, 0x55, 0x69]],
];
/** A vehicle or a gun in a word; every other one of them is a helicopter. */
export const vehicleWord = (type: number) => WORDS.find(([, types]) => types.includes(type))?.[0] ?? "Heli";
const STATE = 0x38;
const DOOR_SHUT = 5;
const GONE = 7;
const FALLEN = 0x32;

/** One thing of the game's list; null for an empty place, a thing that is done with, or scenery. */
export function thing(r: Uint8Array, at: number): Thing | null {
  const p = THINGS + at * THING_BYTES;
  const x = s16(r, p);
  if (at < 0 || at >= THING_COUNT || x === NOWHERE || u16(r, p + 0x24)) return null;
  const type = u16(r, p + 0x18),
    kind = KINDS[type],
    state = u16(r, p + STATE);
  if (!kind) return null;
  // A building that is destroyed, or a door that never opens again: the game's own count leaves them out.
  if (kind === "building" && (state === GONE || ((type === 0x14 || type === 0x19) && state === DOOR_SHUT))) return null;
  // A man who was hit: the game plays his end in these states and then empties the place.
  if ((kind === "man" || kind === "enemy") && state > 0 && state < FALLEN) return null;
  return { at, type, kind, x, y: s16(r, p + 4), up: Math.max(0, s16(r, p + 0x1e)), squad: u16(r, p + 0x32) };
}
export function things(r: Uint8Array): Thing[] {
  const all: Thing[] = [];
  for (let i = 0; i < THING_COUNT; i++) {
    const one = thing(r, i);
    if (one) all.push(one);
  }
  return all;
}
/** The man the squad follows; in a vehicle, its place. */
export function leader(r: Uint8Array): Place | null {
  const offset = s16(r, LEADER);
  if (offset < 0 || squad(r) < 0 || offset % THING_BYTES || offset / THING_BYTES >= THING_COUNT) return null;
  const vehicle = u32(r, VEHICLE);
  const p = vehicle ? vehicle & 0xffff : THINGS + offset;
  return { x: s16(r, p), y: s16(r, p + 4) };
}
/** Where the leader was last told to go. */
export function leaderTarget(r: Uint8Array): Place {
  const p = THINGS + Math.max(0, s16(r, LEADER));
  return { x: s16(r, p + 0x26), y: s16(r, p + 0x28) };
}

/** The aims of the phase in the order the cartridge has them. */
export const AIM_NAMES = ["enemy", "buildings", "hostages", "civilians", "enemyLeader", "factory", "computer", "civilianHome"] as const;
export type Aim = (typeof AIM_NAMES)[number];
export const aims = (r: Uint8Array): Aim[] => AIM_NAMES.filter((_, i) => u16(r, AIMS + i * 2) !== 0);
/** What the game's own check for the end of the phase counts as enemies. */
const COUNTED = new Set([0x05, 0x24, 0x28, 0x2a, 0x2b, 0x2c, 0x45, 0x50, 0x51, 0x52, 0x54, 0x55, 0x69]);

export interface PhaseStatus {
  /** 1 to 72, and the mission's number. */
  phase: number;
  aims: Aim[];
  /** Enemies there now, buildings still to destroy and hostages still to bring home. */
  enemies: number;
  buildings: number;
  hostages: number;
  caught: boolean;
  men: number;
  squad: number;
  grenades: number;
  rockets: number;
  weapon: Heavy;
  vehicle: boolean;
}
export function status(r: Uint8Array): PhaseStatus {
  let enemies = 0,
    buildings = 0;
  for (let i = 0; i < THING_COUNT + 1; i++) {
    const p = THINGS + i * THING_BYTES;
    if (s16(r, p) < 0) continue;
    const type = u16(r, p + 0x18),
      state = u16(r, p + STATE);
    if (type === 0x14 || type === 0x19) buildings += Number(state !== DOOR_SHUT && state !== GONE);
    else if (KINDS[type] === "building") buildings += Number(state !== GONE);
    else if (COUNTED.has(type)) enemies++;
  }
  const now = squad(r);
  return {
    phase: u16(r, PHASE) + 1,
    aims: aims(r),
    enemies,
    buildings,
    hostages: u16(r, HOSTAGES_LEFT),
    caught: u16(r, LEADER_CAUGHT) !== 0,
    men: now < 0 ? 0 : r[MEN_IN_SQUAD + now],
    squad: now,
    grenades: countOf(r, "grenade"),
    rockets: countOf(r, "rocket"),
    weapon: weapon(r),
    vehicle: inVehicle(r),
  };
}
export interface MapShape {
  terrain: number;
  columns: number;
  rows: number;
}
/** The ground's shape; null when the numbers are no map. */
export function mapShape(r: Uint8Array): MapShape | null {
  const terrain = u16(r, MAP),
    columns = u16(r, MAP + 2),
    rows = u16(r, MAP + 4);
  return terrain < 5 && columns >= 17 && rows >= 14 && columns * rows * 2 <= 0x10000 - CELLS ? { terrain, columns, rows } : null;
}
/** The number of the square's picture, as the ground is now. */
export const cell = (r: Uint8Array, shape: MapShape, column: number, row: number) =>
  u16(r, CELLS + (row * shape.columns + column) * 2) & 0x3ff;
