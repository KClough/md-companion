// What the player's weapons, ninjitsu and moves do. The figures are the ones each weapon carries in the game when it is
// thrown or drawn: an enemy or a guardian loses that many points for each hit. Read in the code ($24D52, $2331E and
// $25DBC in the checked cartridge) and watched in the running game. No page in here.
import { u16 } from "../shared/bytes.ts";
import { status } from "./status.ts";

const PLAYER = 0x412e;
/** Bit 7: the power pack is on. */
const POWER = PLAYER + 0x2b;
/** Hits the lightning still takes. */
const SHIELD = PLAYER + 0x30;
/** Which ninjitsu is chosen, 0 to 3. */
const CHOSEN = 0x37e7;
/** Bits 4 and 5: the control type chosen in the game's options. */
const TYPE = 0;

export interface Arms {
  power: boolean;
  shield: number;
  chosen: number;
  magic: number;
  lives: number;
  /** The buttons for ninjitsu, attack and jump, by the control type. */
  buttons: readonly [string, string, string];
}

const BUTTONS: readonly (readonly [string, string, string])[] = [
  ["A", "B", "C"],
  ["A", "C", "B"],
  ["C", "A", "B"],
  ["C", "B", "A"],
];

export function arms(ram: Uint8Array): Arms | null {
  const s = status(ram);
  if (!s) return null;
  const shield = u16(ram, SHIELD);
  return {
    power: (ram[POWER] & 0x80) !== 0,
    shield: shield <= 4 ? shield : 0,
    chosen: ram[CHOSEN] & 3,
    magic: s.magic,
    lives: s.lives,
    buttons: BUTTONS[(ram[TYPE] >> 4) & 3],
  };
}

export interface Harm {
  name: string;
  plain: string;
  power: string;
}
/** Points a hit takes, as you are and with the power pack. */
export const HARMS: readonly Harm[] = [
  { name: "Shuriken", plain: "1", power: "3" },
  { name: "Sword", plain: "1", power: "3" },
  { name: "Eight shuriken", plain: "8 x 1", power: "8 x 3" },
  { name: "Running slash", plain: "3", power: "3" },
  { name: "Dive kick", plain: "1", power: "1" },
];
export const POWER_NOTE = "The power pack also takes the next hit for you.";
export const POWER_ON = "Power pack on: the next hit costs it, not your life.";

export interface Jitsu {
  name: string;
  does: string;
}
export const JITSU: readonly Jitsu[] = [
  { name: "Ikazuchi", does: "Lightning takes 4 hits for you" },
  { name: "Kariu", does: "Fire: 8 to all in the picture" },
  { name: "Fushin", does: "You jump half as high again" },
  { name: "Mijin", does: "8 to all, and full life. Costs 1 of your lives, no ninjitsu" },
];
/** What the chosen one says of this moment, when there is more to say. */
export function now(a: Arms, n: number): string | null {
  if (n === 0 && a.shield > 0) return `${a.shield} hit${a.shield === 1 ? "" : "s"} left`;
  if (n === 3 && a.lives === 0) return "Your last life: it ends the game";
  return null;
}

export interface Move {
  name: string;
  how: string;
}
export function moves([, attack, jump]: Arms["buttons"]): Move[] {
  const a = `Attack (${attack})`;
  const j = `Jump (${jump})`;
  return [
    { name: "Run", how: "Tap left or right twice and hold it" },
    { name: "Running slash", how: `${a} while you run. Nothing hurts you as it starts` },
    { name: "Dive kick", how: `In the air, hold Down and press ${a}` },
    { name: "Double jump", how: `Jump to a side, ${j} again at the top` },
    { name: "Eight shuriken", how: `${a} in a double jump. Uses 8` },
    { name: "Wall jump", how: `Jump at a wall, keep holding towards it, ${j} again as you touch it` },
    { name: "Block", how: `Hold ${a} and face it. Stops some weapons, not all` },
    { name: "Ropes", how: `Hold Up as you jump to grab one. Down and ${j} to drop` },
  ];
}
