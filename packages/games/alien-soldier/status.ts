// What the second screen shows, read from work RAM. Pure, looks only.
import { u16 as word } from "../shared/bytes.ts";
import {
  AMMO,
  BOSS_HEALTH,
  FULL_AMMO,
  FULL_BOSS_HEALTH,
  FULL_HEALTH,
  HEALTH,
  HERO,
  SCENE,
  SHOT_MODE,
  SLOT,
  STAGE,
  STAGE_PLAY,
  WEAPONS,
} from "./memory.ts";

/** By the game's number for a weapon, halved. Each was chosen on the weapon screen and its number read. */
export const NAMES = ["Buster", "Ranger", "Flame", "Homing", "Sword", "Lancer"] as const;

export interface Status {
  stage: number;
  health: number;
  full: number;
  /** At full health the dash burns whatever it passes through, and costs health. */
  burns: boolean;
  /** Shoots while moving, or stands still to shoot. */
  moving: boolean;
  weapons: { name: string; left: number; chosen: boolean }[];
  /** The guardian's health in hundredths, or null while there is none. */
  boss: number | null;
}

const share = (now: number, full: number): number => (full > 0 ? Math.min(100, Math.ceil((now * 100) / full)) : 0);

/** Null outside a stage. */
export function status(ram: Uint8Array): Status | null {
  if (word(ram, SCENE) !== STAGE_PLAY || word(ram, HERO) !== 8) return null;
  const health = word(ram, HEALTH);
  const full = word(ram, FULL_HEALTH);
  const boss = word(ram, BOSS_HEALTH);
  return {
    stage: (word(ram, STAGE) >> 1) + 1,
    health,
    full,
    burns: health > 0 && health >= full,
    moving: word(ram, SHOT_MODE) === 0,
    weapons: [0, 2, 4, 6].map((slot) => ({
      name: NAMES[word(ram, WEAPONS + slot) >> 1] ?? "Weapon",
      left: share(word(ram, AMMO + slot), word(ram, FULL_AMMO + slot)),
      chosen: word(ram, SLOT) === slot,
    })),
    boss: boss > 0 ? share(boss, word(ram, FULL_BOSS_HEALTH)) : null,
  };
}
