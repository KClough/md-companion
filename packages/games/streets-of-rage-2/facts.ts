// Streets of Rage 2: the fighters' moves and what the street holds, for the second screen. The harm of each move is what
// it took from a foe in the running game; the tables it comes from ($4940, $D558) are the same in both releases.
// Reads work RAM only.
import { s16, u16 } from "../shared/bytes.ts";

/** What the game is doing: $18 the choice of fighters, $14 the street. The top bit is set once a scene has begun. */
export const SCENE_NOW = 0xfc02;
export const sceneNow = (ram: Uint8Array): number => u16(ram, SCENE_NOW) & 0x7fff;
export const CHOICE = 0x18;
export const STREET = 0x14;

/** The players' objects, and where the foes and the things on the ground begin. */
export const PLAYERS = [0xef00, 0xf000] as const;
const FOES = { at: 0xf100, count: 6, step: 0x100 };
const THINGS = { at: 0xf700, count: 6, step: 0x80 };
const CAMERA = 0xfc22;
/** One full bar of strength; a foe may have more bars behind it. */
export const BAR = 104;
/** What a special takes from the fighter's own strength. */
export const PRICE = 8;

// biome-ignore format: the moves in the order of the page
export type MoveId =
  | "blow" | "row" | "charge" | "dash" | "back" | "special" | "forward"
  | "jump" | "jumpForward" | "jumpDown" | "knee" | "hold" | "throw" | "behind";

/** How a move is made. A word in braces is one of the console's buttons, named as the player has it. */
export const MOVES: readonly { id: MoveId; name: string; press: string }[] = [
  { id: "blow", name: "One blow", press: "{B}" },
  { id: "row", name: "Four in a row", press: "{B} again and again" },
  { id: "charge", name: "Charged blow", press: "Hold {B}, let go" },
  { id: "dash", name: "Dash blow", press: "Forward twice, {B}" },
  { id: "back", name: "Hit behind you", press: "" },
  { id: "special", name: "Special", press: "{A}" },
  { id: "forward", name: "Forward special", press: "Forward and {A}" },
  { id: "jump", name: "Jump straight up", press: "{C}, then {B}" },
  { id: "jumpForward", name: "Jump forward", press: "Forward and {C}, {B}" },
  { id: "jumpDown", name: "Jump, strike down", press: "{C}, Down and {B}" },
  { id: "knee", name: "Held: strike", press: "Forward and {B}" },
  { id: "hold", name: "Held: slam", press: "{B}" },
  { id: "throw", name: "Held: throw back", press: "Back and {B}" },
  { id: "behind", name: "From behind: slam", press: "{C} over, then {B}" },
];

export interface Fighter {
  name: string;
  /** Steps in a second, in the picture's pixels; how high a jump goes; how far the first blow reaches. */
  walk: number;
  jump: number;
  reach: number;
  harm: Record<MoveId, number>;
}

/** By the number the game gives them. */
// biome-ignore format: one line of figures a fighter
export const FIGHTERS: readonly Fighter[] = [
  {
    name: "Max", walk: 60, jump: 48, reach: 56,
    harm: { blow: 8, row: 40, charge: 24, dash: 16, back: 24, special: 24, forward: 46, jump: 32, jumpForward: 12, jumpDown: 16, knee: 10, hold: 80, throw: 34, behind: 62 },
  },
  {
    name: "Axel", walk: 75, jump: 48, reach: 64,
    harm: { blow: 6, row: 30, charge: 36, dash: 48, back: 20, special: 16, forward: 74, jump: 10, jumpForward: 8, jumpDown: 12, knee: 8, hold: 22, throw: 24, behind: 28 },
  },
  {
    name: "Blaze", walk: 90, jump: 53, reach: 56,
    harm: { blow: 4, row: 30, charge: 24, dash: 40, back: 8, special: 24, forward: 44, jump: 24, jumpForward: 8, jumpDown: 12, knee: 8, hold: 32, throw: 28, behind: 32 },
  },
  {
    name: "Skate", walk: 97, jump: 53, reach: 38,
    harm: { blow: 4, row: 28, charge: 12, dash: 40, back: 24, special: 16, forward: 64, jump: 24, jumpForward: 16, jumpDown: 24, knee: 6, hold: 6, throw: 40, behind: 48 },
  },
];

export const fighterOf = (ram: Uint8Array, base: number): number => (u16(ram, base + 0x0c) >> 1) & 3;

/**
 * The most a kind of foe takes with one blow of its own, and how far its longest one reaches, by the number of its
 * kind. Weapons in its hands and throws come on top. A kind that is not here is shown without.
 */
const KINDS: Record<number, { hit: number; reach: number }> = {
  4: { hit: 8, reach: 44 },
  5: { hit: 8, reach: 44 },
  6: { hit: 16, reach: 88 },
  7: { hit: 16, reach: 64 },
  8: { hit: 32, reach: 170 },
  9: { hit: 8, reach: 58 },
  10: { hit: 16, reach: 74 },
  11: { hit: 16, reach: 56 },
  12: { hit: 24, reach: 84 },
  13: { hit: 12, reach: 88 },
  15: { hit: 12, reach: 72 },
  16: { hit: 20, reach: 50 },
  17: { hit: 16, reach: 88 },
  18: { hit: 16, reach: 112 },
  19: { hit: 32, reach: 84 },
  22: { hit: 8, reach: 30 },
  24: { hit: 28, reach: 52 },
  25: { hit: 16, reach: 88 },
  26: { hit: 16, reach: 56 },
  27: { hit: 16, reach: 56 },
};
/** The kinds that end a stage or hold it up. */
const GUARDIANS = new Set([6, 7, 12, 17, 18, 19, 24, 25, 29]);

export interface Foe {
  /** Its place in the game's list, and a mark that tells one foe there from the next. */
  slot: number;
  who: string;
  name: string;
  left: number;
  guardian: boolean;
  hit: number;
  reach: number;
}

const inPicture = (ram: Uint8Array, base: number): boolean => {
  const x = s16(ram, base + 0x20) + s16(ram, CAMERA);
  return x > -32 && x < 352;
};

/** "BIG-BEN " as "Big-Ben". */
function nameAt(ram: Uint8Array, at: number): string {
  const words = String.fromCharCode(...ram.subarray(at, at + 8)).trim();
  if (!/^[A-Z0-9 .-]+$/.test(words)) return "";
  return words.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase());
}

/** Everybody on the screen who still stands, in the game's order. */
export function foesOf(ram: Uint8Array): Foe[] {
  const out: Foe[] = [];
  for (let slot = 0; slot < FOES.count; slot++) {
    const base = FOES.at + slot * FOES.step;
    const own = s16(ram, base + 0x80);
    const bars = u16(ram, base + 0x82);
    const kind = u16(ram, base + 0x0c) >> 1;
    if (!u16(ram, base) || own <= 0 || own > BAR || bars > 8 || kind < 4 || !inPicture(ram, base)) continue;
    const name = nameAt(ram, base + 0x78);
    if (!name) continue;
    const { hit, reach } = KINDS[kind] ?? { hit: 0, reach: 0 };
    out.push({
      slot,
      who: `${kind} ${name}`,
      name,
      left: own + bars * BAR,
      guardian: GUARDIANS.has(kind) || bars > 0 || name === "Jet",
      hit,
      reach,
    });
  }
  return out;
}

/** The weapons by their kind: what a blow with one takes, for every fighter alike. A grenade is thrown. */
export const WEAPONS: Record<number, { name: string; harm: number }> = {
  0x3c: { name: "Knife", harm: 16 },
  0x3e: { name: "Pipe", harm: 24 },
  0x42: { name: "Sword", harm: 38 },
  0x44: { name: "Kunai", harm: 16 },
  0x46: { name: "Grenade", harm: 0 },
};
/** Often behind the scenery, so it is a secret. */
export const LIFE = "One more life";
const FINDS: Record<number, string> = {
  0x8c: "1000 points",
  0x8e: "5000 points",
  0x90: LIFE,
  0x92: "Food: 32 strength",
  0x94: "Food: all strength",
};

export interface Weapon {
  name: string;
  harm: number;
  /** How often it may still fall to the ground and stay. */
  falls: number;
}
const weaponAt = (ram: Uint8Array, base: number): Weapon | null => {
  const kind = WEAPONS[u16(ram, base + 0x0c)];
  return kind ? { ...kind, falls: Math.max(0, s16(ram, base + 0x72)) } : null;
};

/** The weapon in a player's hands, or null. */
export function inHand(ram: Uint8Array, player: number): Weapon | null {
  if (!(ram[player + 0x32] & 1)) return null;
  const thing = u16(ram, player + 0x36);
  const n = (thing - THINGS.at) / THINGS.step;
  return Number.isInteger(n) && n >= 0 && n < THINGS.count ? weaponAt(ram, thing) : null;
}

export interface Find {
  /** Which third of the screen it lies in: some lie behind the scenery. */
  where: "left" | "middle" | "right";
  what: Weapon | string;
}
/** What lies in the picture to be picked up. */
export function onGround(ram: Uint8Array): Find[] {
  const out: Find[] = [];
  for (let n = 0; n < THINGS.count; n++) {
    const base = THINGS.at + n * THINGS.step;
    // Bit 7 of $49: it can be touched. Bit 0 of $32: somebody has it.
    if (!u16(ram, base) || !(ram[base + 0x49] & 0x80) || ram[base + 0x32] & 1 || !inPicture(ram, base)) continue;
    const what = FINDS[u16(ram, base + 0x0c)] ?? weaponAt(ram, base);
    const x = s16(ram, base + 0x20) + s16(ram, CAMERA);
    if (what) out.push({ where: x < 107 ? "left" : x < 214 ? "middle" : "right", what });
  }
  return out;
}

const bcd = (ram: Uint8Array, at: number): number => Number([0, 1, 2].map((i) => ram[at + i].toString(16).padStart(2, "0")).join(""));
/** Points missing to the next life, or null once the game gives no more. */
export function toNextLife(ram: Uint8Array, player: number): number | null {
  // The low two bits say nothing; 0 above them ends the game's list of lives.
  if (!(ram[player + 0xb3] & 0xfc)) return null;
  return Math.max(0, bcd(ram, player + 0xb0) - bcd(ram, player + 0x96));
}
