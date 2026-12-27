// What the page says of the race and the challenge, from work RAM. The part of the game that is on is told by where its main routine will come
// back to, the first word on the stack: the challenge ($09E6 to $0F8A), two players ($0598) or one player against another ($07BA).
import { s16, u16, u32 } from "../shared/bytes.ts";
import { BONUS_VEHICLE, CAR, CAR_COUNT, CAR_X, CAR_Y, CARS, PLAYERS, RACING, STEPS, TRACK, VEHICLE } from "./track.ts";

const COMES_BACK = 0xfff8;
/** The race: 0 the qualifying race, 1 to 24, 25 the last. */
const RACE = 0x8080;
export const LAST_RACE = 25;
/** The cars' numbers in the order of the race. */
const ORDER = 0x8386;
/** In a car's record: laps to go, how far it has come, its driver; points in a head-to-head race. */
const LAPS_LEFT = 0x8c;
const WAY_COME = 0x90;
const DRIVER = 0xb6;
const POINTS = 0xae;
const LIVES = 0xa6c6;
/** For each of the eleven drivers: -1 in the race, -2 out, 0 not met yet. */
const DRIVERS = 0x8368;
/** Races come through since a rival last went (a third one sends a rival out, $0C1A), wins since the last bonus race (a third one brings one, $0D60), bonus races so far. */
const SINCE_OUT = 0x80d2;
const WINS = 0x80d4;
const BONUS_RACES = 0x80d8;
const EACH = 3;
/** After this race no rival goes any more: the next third race is the 24th, which is left out ($0C10). */
const LAST_OUT = 21;
const LAPS = 3;
/** The races' names in the cartridge, 29 letters each with a zero, from race 1. */
const NAMES = 0xa402;
const NAME = 29;

/** In the order the game numbers them ($A125). */
export const DRIVER_NAMES = ["Cherry", "Chen", "Spider", "Walter", "Dwayne", "Joel", "Bonnie", "Mike", "Emilio", "Jethro", "Anne"] as const;

export interface CarStatus {
  /** The car's number: 0 the player's. */
  car: number;
  /** 0 orange, 1 green, 2 red, 3 blue. */
  colour: number;
  name: string;
  x: number;
  y: number;
  /** Head to head only. */
  points: number;
}
export type Standing = "you" | "racing" | "waiting" | "out";
export interface Status {
  kind: "challenge" | "bonus" | "pair";
  /** A race is on; between races only the challenge's state is shown. */
  racing: boolean;
  race: number;
  /** The race's own name. */
  name: string;
  /** Laps to go. */
  laps: number;
  /** The first first; empty between races. */
  cars: CarStatus[];
  lives: number;
  /** Wins still wanted for the next bonus race; null when there is none to come. */
  wins: number | null;
  /** Races to come through until the next rival is out; null when none goes any more. */
  races: number | null;
  /** The eleven drivers; empty before the rivals are chosen. */
  drivers: { name: string; standing: Standing }[];
}

/** "RACE 5 OATMEAL IN OVER-DRIVE" as "Oatmeal In Over-Drive"; the game's own spelling. */
export function raceName(rom: Uint8Array, race: number): string {
  if (race < 1 || race > LAST_RACE) return "";
  const at = NAMES + (race - 1) * NAME;
  const text = String.fromCharCode(...rom.subarray(at, at + NAME - 1)).trim();
  if (!/^[A-Z0-9 '!-]+$/.test(text)) return "";
  return text
    .replace(/^RACE \d+ +/, "")
    .toLowerCase()
    .replace(/(^|[ -])[a-z]/g, (start) => start.toUpperCase());
}

export function status(ram: Uint8Array, rom: Uint8Array): Status | null {
  const back = u32(ram, COMES_BACK);
  const challenge = back > 0x9e6 && back < 0xf8a;
  const pair = back > 0x598 && back < 0x782 ? 2 : back > 0x7ba && back < 0x9e6 ? 1 : 0;
  const players = u16(ram, PLAYERS);
  const racing = ram[RACING] !== 0 && u16(ram, STEPS) > 0 && u16(ram, VEHICLE) <= BONUS_VEHICLE && u16(ram, TRACK) < 4;
  if (!challenge && !(pair && racing && players === 2)) return null;
  const race = u16(ram, RACE);
  if (race > LAST_RACE) return null;
  const bonus = challenge && racing && u16(ram, VEHICLE) === BONUS_VEHICLE;
  const count = Math.min(4, u16(ram, CAR_COUNT));
  const named = (car: number): string => DRIVER_NAMES[u16(ram, CARS + car * CAR + DRIVER)] ?? "";
  const cars: CarStatus[] = [];
  const order = [0, 1, 2, 3].map((i) => (pair ? i : u16(ram, ORDER + i * 2)));
  // The game keeps no order of two; it compares how far they have come ($1BBE).
  if (pair && u16(ram, CARS + CAR + WAY_COME) > u16(ram, CARS + WAY_COME)) order.reverse();
  for (const car of racing ? order : []) {
    const at = CARS + car * CAR;
    if (car >= count) continue;
    // The rivals of the qualifying race have no names.
    const name = car === 0 && pair !== 2 ? "You" : challenge && race === 0 ? "" : named(car);
    const colour = pair ? 2 + car : bonus ? 2 : car;
    cars.push({ car, colour, name, x: s16(ram, at + CAR_X), y: s16(ram, at + CAR_Y), points: u16(ram, at + POINTS) });
  }
  const you = u16(ram, CARS + DRIVER);
  return {
    kind: pair ? "pair" : bonus ? "bonus" : "challenge",
    racing,
    race,
    name: challenge ? raceName(rom, race) : "",
    // The line is crossed once at the start: the game counts from 4.
    laps: Math.min(LAPS, u16(ram, CARS + LAPS_LEFT)),
    cars,
    lives: u16(ram, LIVES),
    wins: u16(ram, BONUS_RACES) < EACH ? Math.max(1, EACH - u16(ram, WINS)) : null,
    races: race > 0 && race <= LAST_OUT ? Math.max(1, EACH - u16(ram, SINCE_OUT)) : null,
    drivers:
      challenge && race > 0
        ? DRIVER_NAMES.map((name, i) => {
            const mark = s16(ram, DRIVERS + i * 2);
            return { name, standing: i === you ? "you" : mark === -1 ? "racing" : mark === -2 ? "out" : "waiting" };
          })
        : [],
  };
}
