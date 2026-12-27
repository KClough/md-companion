// The gun in use against the ship ahead of it, for the Fight panel: what it does from here, how many more
// hits the ship stands, and when the gun does nothing to it. Pure: it reads work RAM and the ROM.
//
// Checked in fights: a hit is taken straight from the ship's hit points ($11A76, $11B9C), whether its shields
// are up or not; the ship goes when they fall below 0. B turns to the next gun aboard ($BBAA, $11EB8). No shot
// leaves with the weapons off, with no fuel, or while the weapons' failure flag is up ($BB76 to $BB92).

import { headerRevision, ramAddress } from "./addresses.ts";
import { fromAfar, perSecond, portFacts } from "./choice.ts";
import type { Weapon } from "./choice.ts";
import type { Combat, EnemyShip } from "./core/ram/combat.ts";

export interface FightNow {
  /** 1 to 8 in the shop's order, 0 with the weapons off. */
  gun: number;
  on: boolean;
  broken: boolean;
  /** One bit a gun aboard. */
  owned: number;
  race: number;
  /** Tenths of a cubic metre. */
  fuel: number;
  /** Our nose, degrees clockwise from up. */
  heading: number;
}
export interface Aim {
  gun: string;
  /** Which of the ships it is about, from 0. */
  ship: number;
  /** Hits that ship still stands, the last one included; 0 where there is nothing to count. */
  more: number;
  unit: string;
  says: string;
  ink: "" | "lead" | "bad";
  damage: string;
  fuel: string;
  /** A gun aboard that does better here, and how to get to it. */
  better: string;
  /** Said before all else: the fuel aboard does not reach to win. */
  warn: string;
  /** Tenths of a cubic metre of fuel that all the hits left take, every shot hitting. */
  takes: number;
}

/** Up to here the slow shots still arrive as fast as they leave, and the beam that stays put still touches (measured: 38 pixels, not 40). */
const CLOSE = 38;
/** A better gun is worth a word from half as much again. */
const BETTER = 1.5;
const FRAMES = 60;

type Target = Pick<EnemyShip, "hitPoints" | "destroyed" | "from">;
const away = (t: Target) => Math.hypot(t.from.x, t.from.y);
/** How far off the nose a ship is, 0 to 180 degrees. */
function offNose(t: Target, heading: number): number {
  const at = (Math.atan2(t.from.x, -t.from.y) * 180) / Math.PI;
  return Math.abs(((at - heading + 540) % 360) - 180);
}
const times = (n: number) => (n === 1 ? "" : n === 2 ? " twice" : ` ${n} times`);

function seconds(s: number): string {
  const n = Math.round(s);
  return s < 0.75 ? "Under a second of fire" : n <= 1 ? "About a second of fire" : `About ${n} seconds of fire`;
}

export function aimOf(guns: readonly Weapon[], now: FightNow, ships: readonly Target[]): Aim | null {
  const live = ships.map((t, i) => ({ t, i })).filter((x) => !x.t.destroyed);
  if (!live.length) return null;
  // The one ahead; of two much alike the nearer.
  const { t, i: ship } = live.sort((a, b) => offNose(a.t, now.heading) + away(a.t) / 20 - offNose(b.t, now.heading) - away(b.t) / 20)[0];
  const none = { ship, more: 0, unit: "", says: "", damage: "", fuel: "", better: "", warn: "", takes: 0 };
  const hit = (g: Weapon) => (g.spared?.race === now.race ? g.spared.hit : g.high),
    // One that charges burns fuel at every gap until the shot is full.
    burns = (g: Weapon) => g.fuel * Math.max(1, Math.ceil(g.charge / g.reload)),
    /** Fuel to end every ship still there, if no shot misses. */
    takes = (g: Weapon) =>
      hit(g) ? live.reduce((n, s) => n + Math.floor(s.t.hitPoints / hit(g)) + 1, 0) * burns(g) : Number.POSITIVE_INFINITY,
    wins = (g: Weapon) => takes(g) <= now.fuel;
  const x = now.on ? guns[now.gun - 1] : undefined;
  if (!x) {
    const lost = now.owned > 0 && !guns.some((g, k) => now.owned & (1 << k) && wins(g));
    return {
      ...none,
      gun: now.owned ? "Weapons off" : "No weapons aboard",
      says: now.owned ? "The Navigator turns them on: Weapons" : "",
      ink: "lead",
      warn: lost ? "Too little fuel to win with any gun aboard" : "",
    };
  }

  const close = away(t) <= CLOSE,
    // What a gun does to this ship from here.
    here = (g: Weapon) => ((close ? perSecond(g) : fromAfar(g)) * hit(g)) / g.high;
  const strong = hit(x),
    more = strong ? Math.floor(t.hitPoints / strong) + 1 : 0,
    near = Math.round(perSecond(x)),
    far = Math.round(fromAfar(x)),
    stuck = now.broken || !now.fuel,
    shots = Math.floor(now.fuel / burns(x)),
    short = !stuck && strong > 0 && !wins(x),
    shot = x.charge && strong === x.high ? "full shot" : "shot";
  const says = now.broken
    ? "Weapons have failed: repair them"
    : !now.fuel
      ? "No fuel left to fire with"
      : !strong
        ? "This gun does nothing to them"
        : strong < x.high
          ? "Only part-charged shots hurt them"
          : short
            ? ""
            : !here(x)
              ? "Too far: this gun needs to be close"
              : seconds((more * (x.charge || x.reload)) / FRAMES / (close ? 1 : x.far));
  // B goes through the guns aboard in order and round again.
  const next = guns.map((_, k) => (now.gun + k) % guns.length).filter((k) => now.owned & (1 << k));
  // Only a gun that can win on the fuel aboard is worth turning to.
  const top = next.filter((k) => k !== now.gun - 1 && here(guns[k]) > 0 && wins(guns[k])).sort((a, b) => here(guns[b]) - here(guns[a]))[0];
  const better =
    top !== undefined && !stuck && (short || here(guns[top]) > BETTER * here(x))
      ? `Press B${times(next.indexOf(top) + 1)} for the ${guns[top].name}`
      : "";
  return {
    gun: x.name,
    ship,
    more,
    unit: `more ${x.charge && strong === x.high ? "full shot" : "hit"}${more === 1 ? "" : "s"}`,
    says,
    ink: stuck || !strong ? "bad" : strong < x.high || !here(x) ? "lead" : "",
    // A figure that this ship never feels would gainsay the words over it.
    damage:
      strong < x.high
        ? ""
        : far === near
          ? `${near} damage a second`
          : `${close ? near : far} damage a second here, ${close ? `${far} from afar` : `${near} close up`}`,
    fuel: strong ? `${(x.fuel / 10).toFixed(1)} fuel a shot` : "",
    better,
    warn: short
      ? shots
        ? `Fuel for only ${shots} ${shot}${shots === 1 ? "" : "s"}: not enough to win`
        : "Too little fuel for one shot"
      : "",
    takes: stuck || !strong ? 0 : takes(x),
  };
}

const RAM = { gun: 0xb47e, on: 0xb484, failed: 0xc50d, owned: 0x999b, race: 0x9ca4, fuel: 0x9572, heading: 0x85c6 } as const;
const WEAPONS_FAILED = 1 << 5;

/** The same out of the running game; null out of a fight, or for a ROM whose guns cannot be read. */
export function readAim(rom: Uint8Array, ram: Uint8Array, combat: Combat | null): Aim | null {
  const f = combat && portFacts(rom),
    revision = headerRevision(rom);
  if (!f || !revision) return null;
  const at = (k: keyof typeof RAM) => ramAddress(revision, RAM[k]),
    word = (k: keyof typeof RAM) => (ram[at(k)] << 8) | ram[at(k) + 1];
  return aimOf(
    f.weapons,
    {
      gun: word("gun"),
      on: word("on") !== 0,
      broken: (ram[at("failed")] & WEAPONS_FAILED) !== 0,
      owned: ram[at("owned")],
      race: word("race"),
      fuel: word("fuel"),
      heading: ((word("heading") & 127) - 8) * 2.8125,
    },
    combat.enemies,
  );
}
