import { u16 } from "../shared/bytes.ts";
import { type AxeFoe, type AxeHero, type AxeView, axePages } from "../shared/axepages.ts";

/** By the game's stage number: the stage on the route, with the branch's letter. */
const STAGES = ["1", "2A", "2B", "3A", "3B", "4A", "4B", "5A", "5B", "6B", "6A", "7", "8"];
/** Whoever casts: by the pots held, what each foe loses and how many pots are used up. */
const HARM = [0, 6, 6, 16, 16, 16, 32];
const SPENDS = [0, 1, 1, 3, 3, 3, 6];
const PLAYERS = [
  [1, 0xc7a4],
  [2, 0xc904],
] as const;
/** The four fighters that are not players, $160 bytes each like the players. */
const FOES = 0xca64;

export function status(ram: Uint8Array): AxeView | null {
  const stage = STAGES[u16(ram, 0xc776)];
  if (u16(ram, 0xdcac) < 4 || !stage) return null;
  // Across from the camera's left edge; the record at $DC9A keeps that edge plus 256.
  const spot = (at: number) => ({ x: u16(ram, at + 0x2e) - u16(ram, 0xdca4), z: u16(ram, at + 0x26) });
  const players: AxeHero[] = [];
  for (const [number, at] of PLAYERS) {
    if (!ram[at]) continue;
    const extra = ram[at + 0x13c];
    players.push({
      number,
      name: "Player " + number,
      lives: extra === 255 ? 0 : extra,
      health: ram[at + 0x142],
      magic: ram[at + 0x140],
      most: 6,
      harm: HARM,
      spends: SPENDS,
      ...spot(at),
    });
  }
  if (!players.length) return null;
  const foes: AxeFoe[] = [];
  for (let n = 0; n < 4; n++) {
    const at = FOES + n * 0x160;
    const left = ram[at + 0x142];
    if (ram[at] && left) foes.push({ id: n + ":" + ram[at], left, ...spot(at) });
  }
  return { stage: Number.parseInt(stage, 10), stageName: stage, stages: 8, continues: ram[0xc77c], players, foes };
}

export const pagePanels = axePages(status, "Magic pots", true);
