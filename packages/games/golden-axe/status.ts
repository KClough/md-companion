import { u16 } from "../shared/bytes.ts";
import { type AxeFoe, type AxeHero, type AxeView, axePages } from "../shared/axepages.ts";

/** By the hero's number in the player's record: name, most pots, and what a cast takes by the pots held. */
const HEROES = [
  { name: "Ax Battler", most: 6, harm: [0, 4, 4, 8, 8, 16, 24] },
  { name: "Tyris Flare", most: 9, harm: [0, 4, 4, 4, 4, 8, 16, 24, 32, 40] },
  { name: "Gilius", most: 4, harm: [0, 4, 8, 8, 16] },
];
/** The kinds of foe by the number in their record, and the strength the cartridge gives each when it appears. */
const FULL: Record<number, number> = {
  46: 16,
  47: 24,
  48: 40,
  49: 16,
  50: 16,
  51: 24,
  52: 24,
  53: 24,
  54: 32,
  55: 24,
  56: 16,
  57: 16,
  58: 24,
  59: 24,
  60: 24,
  61: 32,
  62: 24,
  63: 32,
  64: 48,
  65: 64,
  66: 16,
  67: 24,
  68: 24,
  69: 32,
  70: 24,
  71: 64,
  72: 64,
  73: 64,
  76: 128,
};
const PLAYERS = [
  // number, its bit in the active flags, its counters, its fighter's record
  [1, 2, 0xfe7c, 0xd000],
  [2, 1, 0xfe8c, 0xd080],
] as const;
/** The eight fighters that are not players. */
const FOES = 0xd100;

export function status(ram: Uint8Array): AxeView | null {
  const stage = u16(ram, 0xfe2c) + 1;
  const active = ram[0xc105] & 3;
  if (!active || stage > 8 || u16(ram, 0xc202) < 20) return null;
  // With either of these set the game gives foes and spells other figures, which have not been looked at.
  const plain = !(ram[0xc104] & 6);
  const spot = (at: number) => ({ x: u16(ram, at + 0x1c) - 0x80, z: u16(ram, at + 0x20) });
  const players: AxeHero[] = [];
  for (const [number, bit, base, body] of PLAYERS) {
    if (!(active & bit)) continue;
    const hero = HEROES[ram[base + 7]];
    players.push({
      number,
      name: hero?.name ?? "Player " + number,
      lives: ram[base],
      health: ram[base + 2],
      magic: ram[base + 4],
      most: hero?.most,
      harm: plain ? hero?.harm : undefined,
      ...spot(body),
    });
  }
  const foes: AxeFoe[] = [];
  for (let at = FOES; at < FOES + 8 * 0x80; at += 0x80) {
    const full = FULL[ram[at] & 127];
    const left = ram[at + 0x64];
    const { x, z } = spot(at);
    // Bit 7 says the game has set the fighter up; a spell reaches only those from -64 to 368 across.
    if (!(ram[at] & 128) || !full || !left || x < -64 || x >= 368) continue;
    foes.push({ left, full: plain && left <= full ? full : undefined, x, z });
  }
  return { stage, stages: 8, continues: ram[0xfe34], players, foes };
}

export const pagePanels = axePages(status, "Magic pots");
