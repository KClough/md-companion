// What the second screen shows, read from work RAM. Pure, looks only.
import { u16 as word } from "../shared/bytes.ts";
import {
  ALL_COOL,
  BIKE_HEALTH,
  COOL,
  DOCK,
  FIND,
  FULL_HEALTH,
  FULL_POWER,
  HAS_BIKE,
  HEALTH,
  JOINED,
  PLAYER_X,
  PLAYER_Y,
  POWER,
  REPAIR,
  SCENE,
  STAGE_PLAY,
  THING_COUNT,
  THING_SIZE,
  THINGS,
  WEAPON,
  WEAPONS,
} from "./memory.ts";

/**
 * The special weapons in the game's own order. The game shows them as pictures only, so the names are ours. `needs` is the
 * least power the game fires one at, `takes` what a use takes, both from its own code; full power is 3968.
 */
export const KINDS: readonly { name: string; does: string; needs: number; takes: number; unit: "shots" | "seconds" | "full" | "free" }[] = [
  { name: "Flame", does: "short range", needs: 32, takes: 32, unit: "shots" },
  { name: "Ground blast", does: "runs along the ground", needs: 256, takes: 256, unit: "shots" },
  { name: "Homing laser", does: "turns to its targets", needs: 64, takes: 32, unit: "shots" },
  // 4 a turn of the game's clock, which runs at half the picture's speed, and 64 a hit.
  { name: "Falcon", does: "flies out and hunts", needs: 1, takes: 4 * 30, unit: "seconds" },
  { name: "Burst", does: "wide, all ways ahead", needs: 256, takes: 256, unit: "shots" },
  { name: "Great beam", does: "whole width, after 2 s", needs: FULL_POWER, takes: FULL_POWER, unit: "full" },
  { name: "Shield", does: "on and off, no damage", needs: 512, takes: 16 * 30, unit: "seconds" },
  { name: "Plasma", does: "balls that seek", needs: 128, takes: 0, unit: "free" },
];

export interface Weapon {
  name: string;
  does: string;
  chosen: boolean;
  /** There is power enough to use it. */
  ready: boolean;
  /** What the power there is now is good for: "15 shots". */
  left: string;
}
export interface Find {
  what: string;
  /** Screens of the console's width to the side; above or below. */
  where: string;
}
export interface Status {
  health: number;
  /** Null in a stage without the bike. */
  bike: number | null;
  power: number;
  /** Flight left before the booster overheats. */
  flight: number;
  /** Joined to the bike or the dock: the only time weapons change. */
  joined: boolean;
  weapons: Weapon[];
  finds: Find[];
}

const share = (now: number, full: number): number => Math.max(0, Math.min(100, Math.ceil((now * 100) / full)));

function left(kind: (typeof KINDS)[number], power: number): string {
  if (kind.unit === "full") return power >= kind.needs ? "Ready" : "Needs full power";
  if (power < kind.needs) return "Needs power";
  if (kind.unit === "free") return "Takes no power";
  const n = Math.floor(power / kind.takes);
  if (kind.unit === "seconds") return `${Math.max(1, n)} s`;
  return n === 1 ? "1 shot" : `${n} shots`;
}

function finds(ram: Uint8Array): Find[] {
  const [x, y] = [word(ram, PLAYER_X), word(ram, PLAYER_Y)];
  const found: { what: string; away: number; where: string }[] = [];
  for (let i = 0; i < THING_COUNT; i++) {
    const at = THINGS + i * THING_SIZE;
    const kind = word(ram, at);
    if (kind !== DOCK && kind !== REPAIR && kind !== FIND) continue;
    const across = word(ram, at + 2) - x;
    const down = word(ram, at + 6) - y;
    const screens = Math.round(Math.abs(across) / 32) / 10;
    const side =
      Math.abs(across) < 32
        ? "Here"
        : `${screens < 0.2 ? "Just" : screens} ${screens < 0.2 ? "" : screens === 1 ? "screen " : "screens "}${across < 0 ? "left" : "right"}`;
    const height = Math.abs(down) < 48 ? "" : down < 0 ? ", above" : ", below";
    // A weapon picked up shrinks into the bike for a second before it is gone.
    const weapon = KINDS[word(ram, at + 0x14)];
    if (kind === FIND && (!weapon || ram[WEAPONS + word(ram, at + 0x14)])) continue;
    const what = kind === DOCK ? "Repair dock" : kind === REPAIR ? "Repair, once" : weapon.name;
    found.push({ what, away: Math.abs(across) + Math.abs(down), where: side.replace("  ", " ") + height });
  }
  return found
    .sort((a, b) => a.away - b.away)
    .slice(0, 3)
    .map(({ what, where }) => ({ what, where }));
}

/** Null outside a stage. */
export function status(ram: Uint8Array): Status | null {
  if (ram[SCENE] !== STAGE_PLAY) return null;
  const power = Math.min(FULL_POWER, word(ram, POWER));
  const weapons: Weapon[] = [];
  KINDS.forEach((kind, n) => {
    if (ram[WEAPONS + n] !== 1) return;
    weapons.push({
      name: kind.name,
      does: kind.does,
      chosen: word(ram, WEAPON) === n,
      ready: power >= kind.needs,
      left: left(kind, power),
    });
  });
  if (!weapons.length) return null;
  return {
    health: share(word(ram, HEALTH), FULL_HEALTH),
    bike: word(ram, HAS_BIKE) ? share(word(ram, BIKE_HEALTH), FULL_HEALTH) : null,
    power: share(power, FULL_POWER),
    flight: share(word(ram, COOL), ALL_COOL),
    joined: word(ram, JOINED) !== 0,
    weapons,
    finds: finds(ram),
  };
}
