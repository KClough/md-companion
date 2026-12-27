// Speedball 2: what a figure does in a match, what training costs and how far it goes, and what a man
// is worth: the game's own sums, read from the US cartridge's code and checked against it by running
// that code (test/speedball-2.test.ts). Pure.

import { u16, u32, u8 } from "../shared/bytes.ts";
import { AGR, ATT, BUTTONS_ROM, DEF, INT, MODE, PITCH, POW, RAM, SPD, STA, THR } from "./facts.ts";
import type { Man } from "./facts.ts";

/** Ten points at a time. */
export const STEP = 10;
/** A man's energy at the start of a match. */
export const FULL = 128;

const mean = (list: number[]) => Math.floor(list.reduce((n, x) => n + x, 0) / list.length);

/** What ten points of each figure cost for one man, from the cartridge. */
export const prices = (rom: Uint8Array): number[] => Array.from({ length: 8 }, (_, i) => u16(rom, u32(rom, BUTTONS_ROM + i * 4) + 8));

/**
 * How far the gym trains a man: thirty points over the weakest of the four lines (defence, midfield,
 * attack, substitutes), so one line left behind holds the whole squad back; and never past a last limit.
 * A man bought on the market trains only back to the figures he came with.
 */
export function gymLimit(squad: Man[], ram: Uint8Array): number {
  const lines = [0, 3, 6, 9].map((from) => {
    const three = squad.slice(from, from + 3);
    return mean(Array.from({ length: 8 }, (_, i) => mean(three.map((m) => m.figures[i]!))));
  });
  const limit = Math.floor(Math.min(...lines) / 10) * 10 + 30;
  const manager = (u8(ram, RAM.switches) & 1) !== 0;
  // The team manager's game: ten more, and a last limit of 230 in Division 1.
  if (manager && u8(ram, 0xe3d8) <= 8) return Math.min(230, limit + 10);
  return Math.min(u8(ram, RAM.mode) === MODE.knockout ? 240 : 220, limit + (manager ? 10 : 0));
}
export const limitOf = (man: Man, figure: number, limit: number): number => man.own?.[figure] ?? limit;

/** What a man is worth: ten points at the gym's price each, and more for one from the market. */
export function worth(man: Man, price: number[], ram: Uint8Array): number {
  const plain = man.figures.reduce((n, f, i) => n + Math.floor((f - 100) / 10) * price[i]!, 0);
  if (!man.own) return plain;
  const dear = u8(ram, RAM.mode) === MODE.cup || (u8(ram, RAM.switches) & 1) !== 0;
  return plain + (dear ? plain >> 1 : plain >> 2);
}

/** The chance, 0 to 1, that a sliding tackle from in front wins. A goalkeeper keeps his feet by a quarter more. */
export function slideWins(attack: number, defence: number, keeper = false): number {
  const stands = (keeper ? Math.min(255, defence + (defence >> 2)) : defence) - 16;
  return (((256 + attack - stands) >> 1) + 1) / 256;
}

/** The energy one won tackle takes. */
export const tackleTakes = (power: number, stamina: number): number => Math.max(1, (150 + power - stamina) >> 4);
/** Won tackles until a man with full energy is carried off. */
export const tacklesToPutOff = (power: number, stamina: number): number => Math.ceil(FULL / tackleTakes(power, stamina));

/** Pixels a step while running: with the ball, and one more without it. */
export const pace = (speed: number): number => (speed <= 140 ? 4 : speed <= 200 ? 5 : 6);

/** How far a throw flies and rolls with nobody in the way, in pixels (the pitch is 1152 long). */
export function throwReach(throwing: number): number {
  let flight = throwing >> 1;
  let slowAt = (throwing >> 2) + (throwing >> 3) + (throwing >> 4);
  let speed = 8;
  let gone = 0;
  while (speed > 0 && gone < PITCH.height * 4) {
    if (!flight) speed--;
    else {
      if (slowAt > flight) {
        slowAt = (slowAt >> 1) + (slowAt >> 2);
        speed--;
      }
      flight--;
    }
    gone += speed;
  }
  return gone;
}

/** The chance that a man nobody steers goes for the tackle when he could. */
export const goesIn = (aggression: number): number => (aggression >> 1) / 256;
/** Steps a man nobody steers waits before he decides again: from 16 down to 8. */
export const waits = (intelligence: number): number =>
  [16, 16, 15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 8][Math.min(15, Math.max(0, Math.floor((intelligence - 100) / 10)))]!;

/** What a match shows of a figure: a name, its value, and whether more of it is better. */
export interface Effect {
  label: string;
  value: string;
  size: number;
  better: 1 | -1;
}
const percent = (n: number) => `${Math.round(n * 100)}%`;

/** What figure `figure` at `value` comes to in a match against a side with these average figures. */
export function effects(figure: number, value: number, foe: number[], keeper = false): Effect[] {
  const one = (label: string, size: number, text: string, better: 1 | -1 = 1): Effect => ({ label, value: text, size, better });
  switch (figure) {
    case AGR:
      return [one("Goes for the tackle", goesIn(value), percent(goesIn(value)))];
    case ATT:
      return [one("His slide wins", slideWins(value, foe[DEF]!), percent(slideWins(value, foe[DEF]!)))];
    case DEF:
      return [one("Their slide wins", slideWins(foe[ATT]!, value, keeper), percent(slideWins(foe[ATT]!, value, keeper)), -1)];
    case SPD:
      return [
        one("Pace with the ball", pace(value), String(pace(value))),
        one("Pace without it", pace(value) + 1, String(pace(value) + 1)),
      ];
    case THR:
      return [one("Throw, of the pitch", throwReach(value), percent(throwReach(value) / PITCH.height))];
    case POW:
      return [one("Tackles to put one off", tacklesToPutOff(value, foe[STA]!), String(tacklesToPutOff(value, foe[STA]!)), -1)];
    case STA:
      return [one("Tackles he can take", tacklesToPutOff(foe[POW]!, value), String(tacklesToPutOff(foe[POW]!, value)))];
    default:
      return [one("Steps before he acts", waits(value), String(waits(value)), -1)];
  }
}

/** What each figure does, in words. */
export const MEANINGS: Record<number, string> = {
  [AGR]: "How often a man you do not steer goes for the tackle.",
  [ATT]: "His chance to win a sliding tackle.",
  [DEF]: "His chance to keep his feet when tackled. More for a goalkeeper.",
  [SPD]: "How fast he runs: faster only at 150 and 210. He slides faster at 180 too.",
  [THR]: "How far the ball flies.",
  [POW]: "How much energy his tackle takes from the other man.",
  [STA]: "How little energy a tackle takes from him.",
  [INT]: "How soon a man you do not steer acts.",
};
