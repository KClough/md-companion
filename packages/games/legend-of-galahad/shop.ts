// The shop: what each sword and armour would change, now and after, with its price and the coins left. The shop itself
// passes over whatever the player cannot pay for, so these pages show all twelve things. Work RAM and the cartridge
// in, words and figures out.
import { u16, u32 } from "../shared/bytes.ts";
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import { A_PART, ARMOUR, BOMBS, COINS, DIFFICULTY, inShop, knownLayout, NEW_LIFE, ON_SHOW, SWORD, THING, THINGS } from "./memory.ts";

/** The prices, a word for each thing in the shop's order: six swords, five armours, the rune bomb. */
const PRICES = 0xb762;
const FIRST_ARMOUR = 6;
export const BOMB = 11;
/** What a blow takes on hard; on easy and normal it is twice that ($286C). */
const BLOW = [1, 2, 2, 2, 3, 4, 4];
const LION = 6;

/** Each sword by name, and what it does besides the blow. The table has room for these few words and no more. */
const SWORDS = [
  ["Training sword", ""],
  ["Short sword", "The blow alone"],
  ["Long sword, 1 dagger", "Throws 1 dagger, 1 damage"],
  ["Long sword, 2 daggers", "Throws 2, 1 damage each"],
  ["Force Blade", "Sends a wave, 1 a touch"],
  ["Tempest Blade", "Hold: spins, hits all round"],
  ["Lion Blade", "Hold: 15 to all, 1 bomb"],
] as const;
const ARMOURS = ["No armour", "Light armour", "Combat armour", "Field armour", "Battle armour", "Mage armour"] as const;

/** By a thing's kind: where a blow is counted. Only things that lose health there can be felled by one. */
const HURT = 0x274da;
const TAKES_HEALTH = 0x3028002c;
const CHEST = 0x20;
const GONE = 0x2328;

/** The health of every enemy still on the level, both parts of it. */
export function enemies(rom: Uint8Array, ram: Uint8Array): number[] {
  const list: number[] = [];
  for (let i = 0; i < 2 * A_PART; i++) {
    const at = THINGS + i * THING;
    const kind = u16(ram, at + 0x28);
    const health = u16(ram, at + 0x2c);
    if (!u16(ram, at) || u16(ram, at) === GONE || !kind || kind === CHEST || !health || health > 0x7fff) continue;
    const routine = u32(rom, HURT + (kind - 1) * 6 + 2);
    if ([0, 10].some((skip) => u32(rom, routine + skip) === TAKES_HEALTH)) list.push(health);
  }
  return list;
}

export const coins = (n: number): string => n.toLocaleString("en-US");
const same = (value: string): CompareCell => ({ now: "", after: value, dir: 0 });
const change = (now: number, after: number): CompareCell =>
  now === after ? same(String(after)) : { now: String(now), after: String(after), dir: Math.sign(after - now) };

function left(price: number, held: number): CompareCell {
  return price > held ? { now: "", after: `${coins(price - held)} short`, dir: -1, plain: true } : same(coins(held - price));
}

export interface Shop {
  swords: CompareTable;
  armour: CompareTable;
  bomb: CompareTable;
  /** Which of the three holds the thing on show. */
  on: "swords" | "armour" | "bomb";
}

/** The three tables, or null outside the shop. */
export function shopOf(rom: Uint8Array, ram: Uint8Array): Shop | null {
  if (!knownLayout(rom) || !inShop(rom, ram)) return null;
  const held = u16(ram, COINS);
  const shown = ram[ON_SHOW];
  const price = (thing: number): number => u16(rom, PRICES + thing * 2);
  const on = shown < FIRST_ARMOUR ? "swords" : shown < BOMB ? "armour" : "bomb";
  /** The line of a table that the words round it speak of. */
  const picked = (first: number, count: number): number => (shown >= first && shown < first + count ? shown - first : -1);
  const paying = (thing: number) => ({
    price: `${coins(price(thing))} coins`,
    purse: price(thing) > held ? `${coins(price(thing) - held)} short` : `${coins(held - price(thing))} left of ${coins(held)}`,
    short: price(thing) > held,
  });
  const idle = { price: "", purse: `You have ${coins(held)} coins`, short: false };

  // Swords.
  const sword = Math.min(u16(ram, SWORD), LION);
  const blow = (level: number): number => BLOW[level] * (u16(ram, DIFFICULTY) < 2 ? 2 : 1);
  const foes = enemies(rom, ram);
  const felled = (level: number): number => foes.filter((health) => health <= blow(level)).length;
  const bombs = u16(ram, BOMBS);
  const swordRows: CompareRow[] = SWORDS.slice(1).map(([label, what], i) => ({
    label,
    what: i + 1 === sword ? "The sword you carry" : what,
    on: picked(0, 6) === i,
    cells: [
      price(i) > held ? { now: "", after: coins(price(i)), dir: -1, plain: true } : same(coins(price(i))),
      change(blow(sword), blow(i + 1)),
      ...(foes.length ? [change(felled(sword), felled(i + 1))] : []),
    ],
  }));
  const s = picked(0, 6);
  const swords: CompareTable = {
    title: s < 0 ? "Swords" : SWORDS[s + 1][0],
    sub: foes.length ? `Enemies left on this level: ${foes.length}` : `You carry: ${SWORDS[sword][0]}`,
    ...(s < 0 || s + 1 === sword ? idle : paying(s)),
    layout: "many",
    heads: ["Price", "A blow", ...(foes.length ? ["1 blow kills"] : [])],
    rows: swordRows,
    ...swordAnswer(s + 1, sword, blow, bombs),
    notes: [],
  };

  // Armour.
  const armour = Math.min(u16(ram, ARMOUR), 5);
  const again = Math.min(u16(ram, NEW_LIFE), 5);
  const a = picked(FIRST_ARMOUR, 5);
  const armourRows: CompareRow[] = ARMOURS.slice(1).map((label, i) => ({
    label,
    on: a === i,
    cells: [
      same(coins(price(FIRST_ARMOUR + i))),
      change(armour + 1, i + 2),
      change(again + 1, i + 2),
      // The shop does not sell the armour that is worn whole.
      i + 1 === armour ? same("Worn") : left(price(FIRST_ARMOUR + i), held),
    ],
  }));
  const armours: CompareTable = {
    title: a < 0 ? "Armour" : ARMOURS[a + 1],
    sub: `Now ${armour + 1} of 6 hit points`,
    ...(a < 0 || a + 1 === armour ? idle : paying(FIRST_ARMOUR + a)),
    layout: "many",
    heads: ["Price", "Hit points", "Next life", "Coins left"],
    rows: armourRows,
    ...armourAnswer(a + 1, armour, again),
    notes: [],
  };

  const bomb: CompareTable = {
    title: "Rune bomb",
    sub: "Only the Lion Blade uses them",
    ...paying(BOMB),
    layout: "one",
    heads: ["Now", "After"],
    rows: [
      { label: "Rune bombs", cells: [{ now: String(bombs), after: String(bombs + 1), dir: 1 }] },
      {
        label: "Lightning",
        what: "The Lion Blade spends 1 bomb each time",
        cells: [sword === LION ? { now: String(bombs), after: String(bombs + 1), dir: 1 } : { now: "0", after: "0", dir: 0 }],
      },
      { label: "Coins", cells: [{ now: coins(held), after: coins(Math.max(0, held - price(BOMB))), dir: 0 }] },
    ],
    verdict:
      sword === LION ? "One more lightning: 15 damage to every enemy in view." : "No use to you yet: your sword does not spend rune bombs.",
    tone: sword === LION ? 1 : -1,
    notes: [],
  };
  return { swords, armour: armours, bomb, on };
}

function swordAnswer(to: number, from: number, blow: (level: number) => number, bombs: number): Pick<CompareTable, "verdict" | "tone"> {
  if (to === 0) return { verdict: `Your ${SWORDS[from][0]}: a blow takes ${blow(from)}.`, tone: 0 };
  if (to === from) return { verdict: "You carry this sword.", tone: 0 };
  const cost = to < LION ? "" : ` Lightning takes a bomb: you have ${bombs}.`;
  const [now, after] = [blow(from), blow(to)];
  if (after < now) return { verdict: `Weaker: a blow takes ${after}, not ${now} as with yours.`, tone: -1 };
  if (after > now) return { verdict: `A blow takes ${after}, not ${now}.${cost}`, tone: 1 };
  return to > from
    ? { verdict: `The same blow as yours, and more besides.${cost}`, tone: 1 }
    : { verdict: "The same blow as yours, and less besides.", tone: -1 };
}

function armourAnswer(to: number, now: number, again: number): Pick<CompareTable, "verdict" | "tone"> {
  if (to === 0) return { verdict: "What you buy also comes back whole after each life you lose.", tone: 0 };
  if (to === now) return { verdict: "You wear this much already.", tone: 0 };
  if (to < now) return { verdict: `You would lose by it: ${to + 1} hit points, not ${now + 1}.`, tone: -1 };
  if (to < again) return { verdict: `More now, but each new life would start with ${to + 1} hit points, not ${again + 1}.`, tone: -1 };
  return to > again
    ? { verdict: `${to + 1} hit points instead of ${now + 1}, now and in each new life.`, tone: 1 }
    : { verdict: `Mended: ${to + 1} hit points instead of ${now + 1}.`, tone: 0 };
}
