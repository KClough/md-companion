// What the cartridge knows and never says: the twelve mixes, the sand left in each world, and how far each world is.
// Read in the code of the mixing screen ($BB46E), of the spells ($98DD6) and of the hourglass ($88CD6).
import { u16, s16 } from "../shared/bytes.ts";

/** In the order of the game's own list ($FFBF86 and its neighbours): the doors of the portal place. */
export const WORLDS = ["Earth", "Fire", "Water", "Air"] as const;
/** The flasks in the order of their counts, words from $FFC056. */
export const FLASKS = ["blue", "green", "red", "clear"] as const;
export type Flask = (typeof FLASKS)[number];

export interface Mix {
  name: string;
  /** Places in FLASKS of the two flasks it takes. */
  takes: readonly [number, number];
}

/** The table at $DABD6, three rows of four, as the mixing screen lays them out. */
export const MIXES: readonly Mix[] = [
  { name: "Invisibility", takes: [0, 0] },
  { name: "Slow enemies", takes: [0, 1] },
  { name: "Fire swords", takes: [0, 2] },
  { name: "High jump", takes: [0, 3] },
  { name: "Air swords", takes: [1, 1] },
  { name: "Strike all", takes: [1, 2] },
  { name: "Shield", takes: [1, 3] },
  { name: "Earth swords", takes: [2, 2] },
  { name: "Water swords", takes: [2, 3] },
  { name: "Heal", takes: [3, 3] },
  { name: "Passage", takes: [2, 3] },
  { name: "Turn the sand", takes: [3, 3] },
];
const HEAL = 9;
export const PASSAGE = 10;
export const TURN = 11;
/** The world whose own swords do no more than plain ones there ($99D9E), by mix. */
const SWORDS: Readonly<Record<number, number>> = { 2: 1, 4: 3, 7: 0, 8: 2 };

/** The weapon that lies in each world, and the byte that says it is held. */
export const WEAPONS = [
  { name: "Axe", at: 0xc052 },
  { name: "Scythe", at: 0xc050 },
  { name: "Grappling hook", at: 0xc054 },
  { name: "Hammer", at: 0xc04e },
] as const;

/** The glass runs in ten steps ($88D76). The game does one round of its work every second frame, and counts those: 30 a second. */
const STEP = 0xa8c;
const FULL = 10;
const SPELL = 600;
export const MAX_ENERGY = 12;

export interface Row {
  name: string;
  takes: readonly [Flask, Flask];
  /** How often the flasks held are enough for it. */
  times: number;
  /** False where the game would not take it: in the portal place only Passage does anything ($99038). */
  usable: boolean;
  /** The one the player has picked and not used yet. */
  picked: boolean;
  effect: string;
  /** Using it now would cost the player more than it gives. */
  warn: boolean;
}

export interface World {
  name: string;
  /** Stages finished, 0 to 3. */
  done: number;
  /** Seconds of sand left, and that as a part of a full glass. */
  time: number;
  sand: number;
  here: boolean;
  weapon: string;
  held: boolean;
  /** A place marked with Passage is kept. */
  marked: boolean;
}

/** Energy as the six skulls on the screen show it: two points each. */
export function skulls(energy: number): string {
  return (energy >> 1 || (energy & 1 ? "" : "0")) + (energy & 1 ? "½" : "");
}

export type Status = NonNullable<ReturnType<typeof status>>;

export function clock(seconds: number): string {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

/** Null outside a game: before the first one is started, and in the demos. */
export function status(ram: Uint8Array, hz: 50 | 60 = 60) {
  const place = s16(ram, 0xbfae);
  const plane = u16(ram, 0xbfb0);
  const grains = WORLDS.map((_, i) => u16(ram, 0xbf8e + i * 2));
  if (ram[0xfee0] || plane > 2 || place < -1 || place > 3 || grains.some((g) => g < 1 || g > FULL + 1)) return null;
  // Standing in a portal names its world already ($9BFF6), so the game's own flag for "in a stage" decides.
  const hub = plane < 2 && (place < 0 || u16(ram, 0xbad0) === 0);
  const flasks = FLASKS.map((_, i) => Math.min(4, u16(ram, 0xc056 + i * 2)));
  const turning = u16(ram, 0xc074) !== 0;
  const step = s16(ram, 0xc076);
  // Below 0 while the story of a world is told: the step begins afresh with the stage.
  const part = turning ? 0 : step < 0 ? STEP : step;
  const seconds = (rounds: number): number => Math.floor((Math.max(0, rounds) * 2) / hz);
  // The glass of a world the player is not in begins its step afresh.
  const left = (i: number): number => seconds((grains[i] - 1) * STEP + (i === place && !hub ? part : STEP));
  const energy = Math.max(0, Math.min(MAX_ENERGY, (ram[0xc0d0] << 24) >> 24));
  const picked = s16(ram, 0xc04c);
  const spell = Math.round((SPELL * 2) / hz) + " seconds";

  function effect(i: number): string {
    switch (i) {
      case 0:
        return "No enemy can hurt you for " + spell;
      case 1:
        return "Enemies at half speed for " + spell;
      case 2:
      case 4:
      case 7:
      case 8:
        return !hub && SWORDS[i] === place ? "Plain swords do as much in this world" : "Three times the harm for this stage";
      case 3:
        return "Higher jumps for the rest of the stage";
      case 5:
        return "Hurts every enemy near you at once";
      case 6:
        return "No enemy can hurt you for " + spell;
      case HEAL:
        if (hub) return "Fills your energy";
        return energy === MAX_ENERGY ? "Your energy is full" : `Energy ${skulls(energy)} → 6`;
      case PASSAGE:
        return hub
          ? plane === 0
            ? "On the ledge over Air: to the second plane"
            : "Does nothing here"
          : "Marks this spot and takes you out";
      default:
        if (hub || plane > 1) return "Turns the hourglass over";
        return turned() === 0 ? "The glass is full: this world ends at once" : `Time ${clock(left(place))} → ${clock(turned())}`;
    }
  }
  /** Eleven steps less those left ($99004), and the step under way is lost. */
  function turned(): number {
    return seconds((FULL - grains[place]) * STEP);
  }

  const mixes = MIXES.map((mix, i): Row => {
    const [a, b] = mix.takes;
    const times = a === b ? flasks[a] >> 1 : Math.min(flasks[a], flasks[b]);
    return {
      name: mix.name,
      takes: [FLASKS[a], FLASKS[b]],
      times,
      usable: hub ? i === PASSAGE && plane === 0 : i !== TURN || plane < 2,
      picked: picked === i,
      effect: effect(i),
      warn: !hub && ((i === TURN && plane < 2 && turned() <= left(place)) || SWORDS[i] === place || (i === HEAL && energy === MAX_ENERGY)),
    };
  });
  const worlds = WORLDS.map(
    (name, i): World => ({
      name,
      done: Math.min(3, u16(ram, 0xbf86 + i * 2)),
      time: left(i),
      sand: Math.min(1, left(i) / seconds(FULL * STEP)),
      here: i === place,
      weapon: WEAPONS[i].name,
      held: ram[WEAPONS[i].at] !== 0,
      marked: u16(ram, 0xbfa6 + i * 2) !== 0,
    }),
  );
  return { hub, mixing: ram[0xbf56] !== 0, plane, flasks, energy, time: hub || plane > 1 ? null : left(place), mixes, worlds };
}
