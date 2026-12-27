// The race as the game keeps it: the four cars on the track, their places, laps and armour, the player's charges and
// what lies about; and the season around it: points, races left and what each place brings.
import { s16 } from "../shared/bytes.ts";
import {
  bought,
  carOf,
  CARS,
  DEMO,
  GARAGE,
  CAR,
  HERO,
  HERO_NAMES,
  knownLayout,
  left,
  money,
  need,
  PLACE_POINTS,
  PLAYERS,
  players,
  prize,
  RACE_SCREENS,
  races,
  RACES_RUN,
  RIVAL_NAMES,
  SCORE,
  screen,
  seasonOf,
  TRACK,
  VERSUS,
  weaponsOf,
} from "./memory.ts";
import { things, TILES_ACROSS, TILES_DOWN, type Thing } from "./track.ts";

/** Four bytes each, a word of them the whole pixels: across (in pairs of pixels) and down, on the ground. */
const X = 0xc224;
const Y = 0xc23c;
/** A byte for each car. */
const HEIGHT = 0xcd46;
const LAPS_LEFT = 0xd1b0;
const PLACE = 0xcf1a;
/** The order over the line, 8 while still driving. */
const FINISH = 0xd1bc;
const ARMOUR = 0xd19e;
const PAINT = 0xd0f2;
/** Counts down to the green light. */
const LIGHTS = 0xcec0;
const LAPS = 0x0440;
const MOST_LAPS = 9;

/** By the game's number for a colour; the last three are the rivals' own. */
const PAINTS = ["#4a7bff", "#ff6fd0", "#6b6b78", "#ffd21f", "#ff3b30", "#35d04a", "#ff9a3c", "#e4e4ea", "#a04bff"];

export interface Racer {
  name: string;
  /** Drives under a player's hands. */
  human: boolean;
  place: number;
  finished: boolean;
  lapsLeft: number;
  armour: number;
  full: number;
  paint: string;
  /** Where it stands in the track's picture. */
  x: number;
  y: number;
}
export interface Arms {
  name: string;
  left: number;
  each: number;
}
/** A piece of the track's picture. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Race {
  key: string;
  /** The part of the picture with road in it. */
  road: Box;
  laps: number;
  /** Lights still red: the places mean nothing yet. */
  waiting: boolean;
  racers: Racer[];
  /** One list for each player. */
  arms: Arms[][];
  things: Thing[];
}

/** The track is eight by eight pieces of 16 bytes from the start of work RAM, this one empty ground. */
const PIECES = 8;
const EMPTY = 0x17;
/** A piece is a flat diamond in the picture, 384 across and 96 down; this is the top of the first. */
const TOP_X = 1523;
const TOP_Y = 48;
function roadBox(ram: Uint8Array): Box {
  let [left, right, top, bottom] = [Infinity, 0, Infinity, 0];
  for (let i = 0; i < PIECES * PIECES; i++) {
    if (ram[i * 16] === EMPTY) continue;
    const across = (i % PIECES) - (i >> 3);
    const down = (i % PIECES) + (i >> 3);
    left = Math.min(left, across - 1);
    right = Math.max(right, across + 1);
    top = Math.min(top, down);
    bottom = Math.max(bottom, down + 2);
  }
  const [w, h] = [TILES_ACROSS * 8, TILES_DOWN * 8];
  if (right <= left) return { x: 0, y: 0, w, h };
  const x = Math.max(0, TOP_X + left * 192 - 16);
  // Hills stand above the ground, and the walls hang below it.
  const y = Math.max(0, TOP_Y + top * 48 - 56);
  return { x, y, w: Math.min(w, TOP_X + right * 192 + 16) - x, h: Math.min(h, TOP_Y + bottom * 48 + 56) - y };
}

/** Which track is up. */
export const trackKey = (ram: Uint8Array): string => "track-" + ram[TRACK];

export function inRace(ram: Uint8Array): boolean {
  const laps = ram[LAPS];
  return RACE_SCREENS.includes(screen(ram)) && !(ram[DEMO] | ram[DEMO + 1]) && ram[PLAYERS] !== 0 && laps > 0 && laps <= MOST_LAPS;
}

export function raceOf(ram: Uint8Array, rom: Uint8Array): Race | null {
  if (!inRace(ram) || !knownLayout(rom)) return null;
  const human = players(ram);
  const planet = seasonOf(ram).planet;
  const racers = [0, 1, 2, 3].map((p): Racer => {
    const mine = p < human;
    const finished = ram[FINISH + p] < 4;
    const level = ram[0xd0d2 + p] & 3;
    return {
      name: mine
        ? human === 1
          ? "You"
          : (HERO_NAMES[ram[HERO + p]] ?? "Player " + (p + 1))
        : RIVAL_NAMES[p === human ? planet : 5 + p - human],
      human: mine,
      place: (finished ? ram[FINISH + p] : ram[PLACE + p] & 3) + 1,
      finished,
      lapsLeft: Math.min(MOST_LAPS, ram[LAPS_LEFT + p]),
      armour: ram[ARMOUR + p] > 12 ? 0 : ram[ARMOUR + p],
      full: 6 + 2 * level,
      paint: PAINTS[ram[PAINT + p]] ?? "#e4e4ea",
      x: s16(ram, X + p * 4) * 2 + 480,
      y: s16(ram, Y + p * 4) - ram[HEIGHT + p] + 356,
    };
  });
  return {
    key: trackKey(ram),
    road: roadBox(ram),
    laps: ram[LAPS],
    waiting: ram[LIGHTS] !== 0,
    racers,
    arms: Array.from({ length: human }, (_, p) =>
      weaponsOf(rom, carOf(ram, p).type).map((w) => ({ name: w.short, left: left(ram, w, p), each: bought(ram, w, p) * (w.each ?? 1) })),
    ),
    things: things(ram),
  };
}

export interface SeasonView {
  planet: number;
  division: "A" | "B";
  run: number;
  races: number;
  need: number;
  players: { name: string; have: number; money: number; car: string }[];
  /** First to fourth. */
  places: { money: number; points: number }[];
}

export function seasonView(ram: Uint8Array, rom: Uint8Array): SeasonView | null {
  if (screen(ram) !== GARAGE || ram[VERSUS] || !knownLayout(rom)) return null;
  const season = seasonOf(ram);
  return {
    planet: season.planet,
    division: season.division ? "B" : "A",
    run: ram[RACES_RUN],
    races: races(rom, season),
    need: need(rom, season),
    players: Array.from({ length: season.players }, (_, p) => ({
      name: HERO_NAMES[ram[HERO + p]] ?? "Player " + (p + 1),
      have: ram[SCORE + p] * 100,
      money: money(ram, p),
      car: CARS[ram[CAR + p]] ?? "No car",
    })),
    places: [0, 1, 2, 3].map((place) => ({ money: place < 3 ? prize(rom, season.planet, place) : 0, points: PLACE_POINTS[place] ?? 0 })),
  };
}

/** What the points still ask for, in one sentence. */
export function outlook(have: number, need: number, racesLeft: number): { words: string; good: boolean } {
  const gap = need - have;
  if (gap <= 0) return { words: "You can go on now, or race on for money.", good: true };
  const wins = Math.ceil(gap / PLACE_POINTS[0]);
  if (wins > racesLeft) return { words: "Not enough races left. The season starts again after the last one.", good: false };
  if (racesLeft * PLACE_POINTS[2] >= gap) return { words: "Third place in every race left is enough.", good: true };
  const enough = `${wins} ${wins === 1 ? "win is" : "wins are"} enough`;
  return {
    words:
      racesLeft * PLACE_POINTS[1] >= gap
        ? `Second place in every race left is enough. So ${wins === 1 ? "is 1 win" : `are ${wins} wins`}.`
        : `${enough}, of ${racesLeft} ${racesLeft === 1 ? "race" : "races"} left.`,
    good: true,
  };
}
