// Work RAM fields from sonicretro/s2disasm, s2.constants.asm. The first
// player is the first object, even when playing with Tails.
import { u16, u32 } from "../shared/bytes.ts";
import { GAME_MODE, MODE_LEVEL, TWO_PLAYER, ZONE, OBJECTS } from "./wideview.ts";
const PLAYER_ANIMATION = 0x1c,
  PLAYER_STATUS = 0x22,
  PLAYER_ROUTINE = 0x24,
  PLAYER_AIR = 0x28;
const UNDERWATER = 1 << 6,
  DROWNING = 0x17,
  PLAYER_DEAD = 6;

const zones: Record<number, string> = {
  0: "Emerald Hill",
  4: "Metropolis",
  5: "Metropolis",
  6: "Wing Fortress",
  7: "Hill Top",
  10: "Oil Ocean",
  11: "Mystic Cave",
  12: "Casino Night",
  13: "Chemical Plant",
  14: "Death Egg",
  15: "Aquatic Ruin",
  16: "Sky Chase",
};
export function actView(ram: Uint8Array) {
  const zone = ram[ZONE];
  if (ram[GAME_MODE] !== MODE_LEVEL || u16(ram, TWO_PLAYER) || !zones[zone]) return null;
  if (!ram[OBJECTS.base] || u16(ram, OBJECTS.base + 8) >= 16384) return null;
  const act = zone === 5 ? 3 : ram[ZONE + 1] + 1;
  return {
    title: zones[zone] + " " + act,
    lives: ram[0xfe12],
    rings: u16(ram, 0xfe20),
    time: ram[0xfe23] + ":" + String(ram[0xfe24]).padStart(2, "0"),
    score: u32(ram, 0xfe26) * 10,
    air: playerAir(ram),
  };
}
function playerAir(ram: Uint8Array): number | null {
  const player = OBJECTS.base;
  // The countdown object refills the byte as it starts the drowning animation.
  if (
    !(ram[player + PLAYER_STATUS] & UNDERWATER) ||
    ram[player + PLAYER_ANIMATION] === DROWNING ||
    ram[player + PLAYER_ROUTINE] >= PLAYER_DEAD ||
    !ram[0xfe1e]
  )
    return null;
  return ram[player + PLAYER_AIR];
}
export type ActView = ReturnType<typeof actView>;
