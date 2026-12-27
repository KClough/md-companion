// Speedball 2: Brutal Deluxe: what work RAM and the cartridge say about the squad, the clubs, the
// transfer market and the match. Read from the US cartridge's own code; addresses are offsets in work
// RAM unless a name ends in _ROM. Pure.

import { s16, u16, u32, u8 } from "../shared/bytes.ts";

/** The eight figures in the order the game keeps and shows them. */
export const FIGURES = ["Aggression", "Attack", "Defence", "Speed", "Throwing", "Power", "Stamina", "Intelligence"] as const;
export const [AGR, ATT, DEF, SPD, THR, POW, STA, INT] = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** The squad's twelve places, in the squad table's order. */
export const PLACES = [
  "Goalkeeper",
  "Left defence",
  "Right defence",
  "Left midfield",
  "Right midfield",
  "Centre midfield",
  "Left wing",
  "Right wing",
  "Centre forward",
  "Substitute 1",
  "Substitute 2",
  "Substitute 3",
] as const;
export const GROUPS = ["Defence", "Midfield", "Attack", "Substitutes"] as const;

export const SQUAD_ROM = 0x2c8e8;
export const RIVAL_SQUAD_ROM = 0x2c918;
export const MARKET_ROM = 0x2c948;
const MARKET_MEN = 18;
/** Sixteen clubs' records, the player's (Brutal Deluxe) first. */
export const CLUBS = 0xe3c2;
const CLUB_SIZE = 0x40;
const CLUB_COUNT = 16;
/** The gym's eight buttons: x, y, tile, figure (0x48 the first), price of ten points a man. */
export const BUTTONS_ROM = 0x2ad5c;
const FIRST_FIGURE = 0x48;
/** A man bought on the market has a face above this one. */
const STAR_FACE = 0x45;

export const RAM = {
  mode: 0x96,
  switches: 0x9a,
  time: 0x9f,
  half: 0xa1,
  cameraX: 0xa8,
  cameraY: 0xaa,
  leftWall: 0xb6,
  steered: 0xbe,
  carrier: 0xd2,
  home: 0xda,
  away: 0xde,
  gymSquad: 0xea,
  gymClub: 0xee,
  purse: 0xfa,
  picked: 0xfe,
  least: 0x102,
  pool: 0x106,
  forSale: 0xd5c,
  button: 0xd94,
  key: 0xda2,
  who: 0xdae,
  row: 0xdb0,
  column: 0xdb2,
  whoKind: 0xdbc,
  power: 0xdc1,
  taker: 0xdc2,
  score: 0xdda,
  scoreAway: 0xddc,
  multiplier: 0xdee,
  multiplierAway: 0xdef,
  stars: 0x10c,
  starsAway: 0x10d,
  coin: 0xe36,
  ball: 0xd588,
  domes: 0xd880,
  coins: 0xd600,
  powers: 0xd6a0,
  armour: 0xd6f0,
} as const;

/** The kinds of game (RAM.mode). */
export const MODE = { knockout: 0, league: 1, cup: 2, twoPlayers: 5, practice: 6 } as const;

/** True for a cartridge whose tables stand where the checked one's do: anything else gets no figures. */
export function knownCartridge(rom: Uint8Array | null): boolean {
  if (!rom || rom.length < 0x74000) return false;
  return (
    u32(rom, SQUAD_ROM) === 0x00ffd108 &&
    u32(rom, MARKET_ROM) === 0x00ffd32c &&
    Array.from({ length: 8 }, (_, i) => u32(rom, BUTTONS_ROM + i * 4)).every(
      (at, i) => at > 0x2ab00 && at < 0x2ad00 && u16(rom, at + 6) === FIRST_FIGURE + i,
    )
  );
}

const inRam = (address: number) => (address >>> 16 === 0xff ? address & 0xffff : -1);

/** Text to its closing 0: capitals, with the digits kept after "Z". */
function textAt(bytes: Uint8Array, at: number): string {
  let out = "";
  for (let i = at; i < bytes.length && bytes[i] && out.length < 24; i++) {
    const c = bytes[i]!;
    out += c >= 0x5b && c <= 0x64 ? String(c - 0x5b) : c === 0x20 || (c >= 0x41 && c <= 0x5a) ? String.fromCharCode(c) : "";
  }
  return out
    .trim()
    .toLowerCase()
    .replace(/(^| )[a-z]/g, (s) => s.toUpperCase());
}

export interface Man {
  name: string;
  /** His eight figures, 100 to 250. */
  figures: number[];
  /** Bought on the market: he trains only back to these. */
  own: number[] | null;
}
const figuresAt = (ram: Uint8Array, at: number) => Array.from({ length: 8 }, (_, i) => u8(ram, at + 3 + i));

/** One man from his record (the squad's and the market's begin alike), or null when it is empty. */
function readMan(ram: Uint8Array, rom: Uint8Array, record: number, marketOwn: (face: number) => number[] | null): Man | null {
  const at = inRam(u32(ram, record));
  const name = u32(ram, record + 4);
  if (at < 0 || !name || name >= rom.length) return null;
  const face = u16(ram, record + 8);
  return { name: textAt(rom, name), figures: figuresAt(ram, at), own: face > STAR_FACE ? marketOwn(face) : null };
}

export interface Star extends Man {
  /** 0 defence, 1 midfield, 2 attack: he stands there or on the bench, nowhere else. */
  group: number;
  /** On the market now. */
  here: boolean;
}

export function readMarket(ram: Uint8Array, rom: Uint8Array): Star[] {
  const out: Star[] = [];
  for (let i = 0; i < MARKET_MEN; i++) {
    const record = inRam(u32(rom, MARKET_ROM + i * 4));
    const man = record < 0 ? null : readMan(ram, rom, record, () => null);
    if (!man) return [];
    const at = inRam(u32(ram, record));
    out.push({ ...man, own: man.figures, group: u8(ram, at + 2) - 1, here: u16(ram, record + 0x10) !== 0 });
  }
  return out;
}

export function readSquad(ram: Uint8Array, rom: Uint8Array, table = SQUAD_ROM): Man[] | null {
  const own = (face: number): number[] | null => {
    for (let i = 0; i < MARKET_MEN; i++) {
      const record = inRam(u32(rom, MARKET_ROM + i * 4));
      if (u16(ram, record + 8) === face) return figuresAt(ram, inRam(u32(ram, record)));
    }
    return null;
  };
  const men = Array.from({ length: 12 }, (_, i) => readMan(ram, rom, inRam(u32(rom, table + i * 4)), own));
  // Before a game is begun the records are empty.
  return men.every((m) => m?.figures.every((f) => f >= 100)) ? (men as Man[]) : null;
}

export interface Club {
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scored: number;
  against: number;
  points: number;
  /** 1 or 2, and the place in it from 1. */
  division: number;
  place: number;
  /** Defence, midfield, attack and substitutes: eight figures each. */
  groups: number[][];
  mine: boolean;
}

export function readClub(ram: Uint8Array, at: number): Club | null {
  const name = inRam(u32(ram, at));
  const place = u8(ram, at + 0x16);
  if (name < 0) return null;
  const word = (o: number) => u16(ram, at + o);
  return {
    name: textAt(ram, name + 2),
    played: word(0x08),
    won: word(0x0a),
    drawn: word(0x0c),
    lost: word(0x0e),
    scored: word(0x10),
    against: word(0x12),
    points: word(0x14),
    division: place > 8 ? 2 : 1,
    place: ((place - 1) & 7) + 1,
    groups: Array.from({ length: 4 }, (_, g) => Array.from({ length: 8 }, (_, i) => u8(ram, at + 0x18 + g * 8 + i))),
    mine: at === CLUBS,
  };
}

/** The player's division, first to last, or null when no season is on. */
export function readDivision(ram: Uint8Array): Club[] | null {
  if (u8(ram, RAM.mode) !== MODE.league) return null;
  const clubs = Array.from({ length: CLUB_COUNT }, (_, i) => readClub(ram, CLUBS + i * CLUB_SIZE));
  const mine = clubs[0];
  if (!mine || clubs.some((c) => !c)) return null;
  const table = (clubs as Club[]).filter((c) => c.division === mine.division).sort((a, b) => a.place - b.place);
  return table.length === 8 && table.every((c, i) => c.place === i + 1) ? table : null;
}

/** The club the player meets in the fixture at hand, or null when it is not the player's. */
export function readRival(ram: Uint8Array): Club | null {
  const [home, away] = [inRam(u32(ram, RAM.home)), inRam(u32(ram, RAM.away))];
  const at = home === CLUBS ? away : away === CLUBS ? home : -1;
  return at > CLUBS && at < CLUBS + CLUB_COUNT * CLUB_SIZE ? readClub(ram, at) : null;
}

/** The money: in the bank, what a match can still pay, and what a coin is worth. */
export interface Money {
  bank: number;
  /** Coins stop coming once this much is picked up in a match; what is left waits for the next one. */
  pool: number;
  picked: number;
  coin: number;
}
export const readMoney = (ram: Uint8Array): Money => ({
  bank: s16(ram, RAM.purse),
  pool: u16(ram, RAM.pool),
  picked: u16(ram, RAM.picked),
  coin: u16(ram, RAM.coin),
});

export interface Player {
  x: number;
  y: number;
  /** 0 to 128: at 0 the next knock carries him off. */
  energy: number;
  /** What his squad place would lose for good if he were carried off now, all eight figures together. */
  loses: number;
  steered: boolean;
  down: boolean;
}
export interface Lying {
  x: number;
  y: number;
  kind: "money" | "power" | "armour";
  /** What it does for the side that takes it. */
  name: string;
}
export interface Match {
  home: Player[];
  away: Player[];
  ball: { x: number; y: number };
  /** 0 the player's side has it, 1 the other, null nobody. */
  holder: 0 | 1 | null;
  score: [number, number];
  /** 0 to 2: points count as they are, half as many again, twice. */
  multiplier: [number, number];
  /** Five lights each, from the top of the wall down. */
  stars: [boolean[], boolean[]];
  /** True when the player's stars are on the left wall. */
  leftIsMine: boolean;
  time: number;
  half: number;
  lying: Lying[];
  /** The two domes: a throw that hits one scores. */
  domes: { x: number; y: number }[];
  camera: { x: number; y: number };
  /** The power-up working now, or "". */
  working: string;
  workingMine: boolean;
}

const HOME_MEN = 0xd928;
const AWAY_MEN = 0xdd2a;
const MAN_SIZE = 0x72;
export const PITCH = { width: 640, height: 1152 } as const;

/** The power-ups by their sprite, 0x37 the first, as the code behind each one acts. */
const POWERS = [
  "Other side stands still",
  "Other side's controls reversed",
  "Their figures all 100",
  "Your figures all 250",
  "Everybody's figures 250",
  "Their speed 100",
  "Ball to you",
  "Ball to your forward",
  "Your goal is shut",
  "Nobody can tackle you",
  "Full energy, one man",
  "They all fall down",
] as const;

/** The figure each of the eight pieces of armour raises, by its sprite, 0x50 the first. */
const ARMOUR = [ATT, DEF, SPD, THR, POW, STA, INT, AGR];
const armourName = (sprite: number) => {
  const name = FIGURES[ARMOUR[sprite - 0x50] ?? -1];
  return name && `${name} 250, one man`;
};

function readPlayer(ram: Uint8Array, at: number, steered: number): Player {
  const record = inRam(u32(ram, at + 0x5c));
  let loses = 0;
  for (let i = 0; i < 8 && record >= 0; i++) {
    // While a power-up works his own figure stands aside, eight bytes on.
    const now = u8(ram, at + 0x50 + i) || u8(ram, at + 0x48 + i);
    loses += Math.max(0, u8(ram, record + 3 + i) - Math.floor(now / 10) * 10);
  }
  return {
    x: u16(ram, at + 0x14),
    y: u16(ram, at + 0x16),
    energy: Math.min(128, u8(ram, at + 0x45)),
    loses,
    steered: at === steered,
    down: (u8(ram, at + 0x22) & 0x10) !== 0,
  };
}

export function readMatch(ram: Uint8Array): Match {
  const steered = u16(ram, RAM.steered + 2);
  const side = (from: number) => Array.from({ length: 9 }, (_, i) => readPlayer(ram, from + i * MAN_SIZE, steered));
  const carrier = u32(ram, RAM.carrier) & 0xffff;
  const manAt = (at: number, from: number) => at >= from && at < from + 9 * MAN_SIZE;
  const bits = (at: number) => Array.from({ length: 5 }, (_, i) => ((u8(ram, at) >> i) & 1) === 1);
  const lying: Lying[] = [];
  const look = (at: number, kind: Lying["kind"]) => {
    if (u8(ram, at + 0x22) & 0x80) return;
    const sprite = u16(ram, at + 0x20);
    const name = kind === "power" ? POWERS[sprite - 0x37] : kind === "armour" ? armourName(sprite) : "Money";
    if (name) lying.push({ x: u16(ram, at + 0x14), y: u16(ram, at + 0x16), kind, name });
  };
  for (let i = 0; i < 4; i++) look(RAM.coins + i * 0x28, "money");
  for (let i = 0; i < 2; i++) look(RAM.powers + i * 0x28, "power");
  look(RAM.armour, "armour");
  return {
    home: side(HOME_MEN),
    away: side(AWAY_MEN),
    ball: { x: u16(ram, RAM.ball + 0x14), y: u16(ram, RAM.ball + 0x16) },
    holder: manAt(carrier, HOME_MEN) ? 0 : manAt(carrier, AWAY_MEN) ? 1 : null,
    score: [s16(ram, RAM.score), s16(ram, RAM.scoreAway)],
    multiplier: [Math.min(2, u8(ram, RAM.multiplier)), Math.min(2, u8(ram, RAM.multiplierAway))],
    stars: [bits(RAM.stars), bits(RAM.starsAway)],
    leftIsMine: u16(ram, RAM.leftWall + 2) === 0x393,
    time: u8(ram, RAM.time),
    half: u8(ram, RAM.half),
    lying,
    domes: [0, 0x2a].map((n) => ({ x: u16(ram, RAM.domes + n + 0x14), y: u16(ram, RAM.domes + n + 0x16) })),
    camera: { x: u16(ram, RAM.cameraX), y: u16(ram, RAM.cameraY) },
    working: POWERS[u8(ram, RAM.power) - 0x37] ?? "",
    workingMine: manAt(u32(ram, RAM.taker) & 0xffff, HOME_MEN),
  };
}
