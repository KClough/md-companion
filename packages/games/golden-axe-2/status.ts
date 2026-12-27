import { u16 } from "../shared/bytes.ts";
import { type AxeFoe, type AxeHero, type AxeView, axePages } from "../shared/axepages.ts";

/** By the hero's number in the player's record: the most books, and what a cast takes by the books used. */
const HEROES = [
  { most: 8, harm: [0, 4, 6, 8, 12, 20, 28, 36, 48] },
  { most: 5, harm: [0, 4, 6, 8, 16, 24] },
  { most: 4, harm: [0, 4, 8, 12, 20] },
];
const PLAYERS = [
  [1, 0x7f4],
  [2, 0x898],
] as const;
/** The five fighters that are not players, $A4 bytes each like the players. */
const FOES = 0x93c;

export function status(ram: Uint8Array): AxeView | null {
  if (u16(ram, 0x1fec) < 4) return null;
  const spot = (at: number) => ({ x: u16(ram, at + 0x2e) - 0x80, z: u16(ram, at + 0x30) });
  const players: AxeHero[] = [];
  for (const [number, at] of PLAYERS) {
    const lives = ram[at + 0x8c];
    if (!lives) continue;
    const hero = HEROES[ram[at + 0x83]];
    // The game counts the life in play too, but its own counter shows those left after it.
    players.push({
      number,
      name: "Player " + number,
      lives: lives - 1,
      health: ram[at + 0x4a],
      magic: ram[at + 0x8e],
      most: hero?.most,
      harm: hero?.harm,
      ...spot(at),
    });
  }
  if (!players.length) return null;
  const foes: AxeFoe[] = [];
  for (let n = 0; n < 5; n++) {
    const at = FOES + n * 0xa4;
    const kind = ram[at];
    const bars = ram[at + 0x4a];
    if (!kind || kind >= 0x50 || !bars) continue;
    // Strength is whole bars, the one being emptied counted too, and what is in that one.
    const left = (bars - 1) * (ram[at + 3] & 128 ? 16 : 8) + ram[at + 0x4b];
    foes.push({ id: n + ":" + kind, left, ...spot(at) });
  }
  return { stage: ram[0x76b] + 1, stages: 7, continues: ram[0x7e8], players, foes, healthWord: "life bars" };
}

export const pagePanels = axePages(status, "Magic books", true);
