// What the game keeps about the player and the four beasts, and what the find in sight would change. Read in the code of the
// status bar ($2EE2 to $32DC), of the choosing screen ($4F72) and of the finds themselves ($E8B70 to $E8C92).
import { u16, u32 } from "../shared/bytes.ts";

/** In the game's own order, also that of its choosing screen. */
export const BEASTS = ["Dragon Frye", "Ball O’ Fire", "Thunder Raven", "Boomerang Lizard"] as const;
/** The choosing screen's fifth place: nobody. */
export const NOBODY = 4;
export const CHOSEN = 0x0020;
/** A stage is loaded; the attract mode plays; the count of the stage's rounds. */
const LOADED = 0x0429;
const DEMO = 0x0452;
export const ROUNDS = 0x000f;
const LIFE = 0x0006;
const LIFE_MOST = 0x002a;
const THUNDER = 0x001d;
const CONTINUES = 0x001c;
/** The beast that is out: life, most, level less one, strength (below 0 while it is not there yet). */
const OUT = { life: 0x002e, most: 0x0032, level: 0x0021, strength: 0x0022, state: 0xd90a, bar: 0x0676 };
/** All four as they were put away: ten bytes each, and the piece of the status bar kept for each. */
const KEPT = 0xdbfa;
const KEPT_BAR = 0xdac6;
/** The first letter of the word the bar shows in place of a fallen beast's life. */
const FALLEN = 0x868d;
/** Harm of the lightning by level ($129E6). */
export const HARM = [4, 6, 8, 10, 12, 14, 16, 18] as const;
/** Bars of life are kept in quarters. */
const BAR = 4;
const MOST_LIFE = 24;
const MOST_CONTINUES = 9;
export const STRENGTH = 16;

/** What grows with a beast's level ($EA92, $EEB8, $F20E, $F672). Every level also adds a bar of life ($E8C46). */
const GROWS = [
  { what: "fireballs", by: [1, 2, 3] },
  { what: "speed of recovery", by: [1, 2, 4] },
  { what: "strikes", by: [1, 2, 3] },
  { what: "boomerangs", by: [1, 2, 3] },
] as const;

export interface Beast {
  name: string;
  out: boolean;
  fallen: boolean;
  /** In quarters of a bar. */
  life: number;
  most: number;
  level: number;
  /** Of 16. */
  strength: number;
  does: string;
  /** What one level more would change; null at the last. */
  next: string | null;
}

export interface Find {
  name: string;
  effect: string;
  /** Leaving it costs nothing now. */
  idle: boolean;
}

export type Status = NonNullable<ReturnType<typeof status>>;

export const bars = (quarters: number): string => {
  const whole = quarters >> 2;
  const part = ["", "¼", "½", "¾"][quarters & 3];
  return part ? (whole || "") + part : String(whole);
};

const fallenNow = (ram: Uint8Array, i: number): boolean =>
  ram[CHOSEN] === i
    ? ram[OUT.state] === 2 || u16(ram, OUT.bar) === FALLEN || (ram[OUT.strength] < 128 && u32(ram, OUT.life) === 0)
    : u16(ram, KEPT_BAR + i * 64) === FALLEN;

/** True when the game would let the player choose this place. */
export const canCall = (ram: Uint8Array, place: number): boolean => place === NOBODY || !fallenNow(ram, place);

export const inStage = (ram: Uint8Array): boolean => ram[LOADED] !== 0 && ram[DEMO] === 0 && u32(ram, LIFE) > 0;

const ACTORS = 0xb070;
/** A find that has opened waits here for the player's touch, and carries its kind. */
const WAITING = [0x0e8a60, 0x0e8b18] as const;

/** The kind of the open find nearest the picture's middle, or -1. */
function openFind(ram: Uint8Array): number {
  let kind = -1;
  let near = 200;
  for (let at = ACTORS; at < ACTORS + 32 * 128; at += 128) {
    const routine = u32(ram, at + 6);
    if (ram[at] !== 1 || routine < WAITING[0] || routine > WAITING[1] || u16(ram, at + 0x7e) !== 0x47d + u16(ram, at + 0x62)) continue;
    const away = Math.abs((((u16(ram, at + 0x20) - u16(ram, 0x01a8)) << 16) >> 16) - 160);
    if (away < near) {
      near = away;
      kind = u16(ram, at + 0x62);
    }
  }
  return kind;
}

/** Null outside a game: before the first one is started, and in the attract mode. */
export function status(ram: Uint8Array) {
  const most = u32(ram, LIFE_MOST);
  // The routine that starts a game ($3FAE) is the first to set the most.
  if (ram[DEMO] !== 0 || most < BAR || most > MOST_LIFE || most % BAR) return null;
  const life = Math.min(most, u32(ram, LIFE));
  const chosen = ram[CHOSEN];
  const level = Math.min(HARM.length, ram[THUNDER] + 1);
  const beasts = BEASTS.map((name, i): Beast => {
    const kept = KEPT + i * 10;
    // Until it has arrived, the figures of the one called are still those kept.
    const out = chosen === i;
    const live = out && ram[OUT.strength] < 128;
    const fallen = fallenNow(ram, i);
    const at = Math.min(2, ram[live ? OUT.level : kept + 8]);
    const most = u32(ram, live ? OUT.most : kept + 4);
    const { what, by } = GROWS[i];
    return {
      name,
      out,
      fallen,
      life: fallen ? 0 : u32(ram, live ? OUT.life : kept),
      most,
      level: at + 1,
      strength: Math.min(STRENGTH, ram[live ? OUT.strength : kept + 9]),
      does: `${what} ${by[at]}`,
      next: at < 2 ? `${what} ${by[at]} → ${by[at + 1]}, life ${bars(most)} → ${bars(most + BAR)}` : null,
    };
  });
  const continues = ram[CONTINUES];
  const now = beasts[chosen];
  const heal = (from: number, to: number): string => (from === to ? "Life is full" : `Life ${bars(from)} → ${bars(to)}`);

  function find(kind: number): Find | null {
    switch (kind) {
      case 0:
        return level === HARM.length
          ? { name: "Thunder", effect: "Your thunder is at its best", idle: true }
          : { name: "Thunder", effect: `Level ${level} → ${level + 1}, harm ${HARM[level - 1]} → ${HARM[level]}`, idle: false };
      case 1:
        return { name: "Life", effect: heal(life, Math.min(most, life + BAR)), idle: life === most };
      case 2: {
        const more = Math.min(MOST_LIFE, most + BAR);
        const effect = more === most ? "" : `, of ${bars(most)} → ${bars(more)}`;
        return { name: "Longer life", effect: heal(life, Math.min(more, life + BAR)) + effect, idle: life === more };
      }
      case 3:
        return {
          name: "Continue",
          effect: continues >= MOST_CONTINUES ? "You hold the most" : `Continues ${continues} → ${continues + 1}`,
          idle: continues >= MOST_CONTINUES,
        };
      case 4:
        if (!now || now.fallen) return { name: "Beast", effect: "Call a beast first: it goes to the one that is out", idle: true };
        if (!now.next)
          return {
            name: now.name,
            effect: heal(now.life, Math.min(now.most, now.life + BAR)),
            idle: now.life === now.most,
          };
        return { name: now.name, effect: `Level ${now.level} → ${now.level + 1}, ${now.next}`, idle: false };
      case 5:
        if (!now || now.fallen) return { name: "Beast", effect: "Call a beast first: it goes to the one that is out", idle: true };
        return { name: now.name, effect: heal(now.life, Math.min(now.most, now.life + BAR)), idle: now.life === now.most };
      case 6: {
        const down = beasts.filter((b) => b.fallen).map((b) => b.name);
        return { name: "Revival", effect: down.length ? "Brings back " + down.join(", ") : "No beast has fallen", idle: !down.length };
      }
      default:
        return null;
    }
  }
  return { life, most, thunder: level, harm: HARM[level - 1], nextHarm: HARM[level] ?? null, continues, beasts, find: find(openFind(ram)) };
}
