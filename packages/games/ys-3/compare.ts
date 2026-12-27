// What a choice changes for Adol, before it is made: a piece at a counter, a square of the Equipment
// page, a piece found, a level gained. Work RAM and the player's own cartridge in, one table and one
// sentence out; nothing is ever written. The rules are the cartridge's own: it
// works out strength and defence at $227C, the harm of a blow at $EBF0 and of a hit at $ED38, and what
// a ring does at $6530. The fan retranslation keeps all of them at the same places.

import { u16, u32 } from "../shared/bytes.ts";
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";

// Work RAM.
const ROOM = 0xe236;
const SHOP_LIST = 0xe1fa;
const PAGE_LINE = 0xe290;
const LEVEL = 0xe294;
const HP = 0xe296;
const HP_MAX = 0xe298;
const POWER = 0xe29a;
const EXPERIENCE = 0xe29c;
const STRENGTH = 0xe29e;
const DEFENCE = 0xe2a0;
const GOLD = 0xe2aa;
/** One byte a thing: bit 7 owned, bit 6 chosen on the Equipment page. Swords 0-4, armor 5-9, shields 10-14, rings 15-19, items 20-24. */
const THINGS = 0xe2b6;
const RING_ON = 0xe2e3;
const DOSES = 0xe2e4;
const FOES = 0xe300;
const FOE_BYTES = 94;
const FOE_SLOTS = 16;
/** The main program's stack while it waits: return addresses at fixed depths. */
const WAITS_IN = 0xffc8;
const ASKED_BY = 0xffd0;
const PAGE_WAIT = 0xffd4;
const TALK = 0xffdc;

const FREE = 0xe6a;
const START_MENU = 0x1122;
export const IN_TALK = 0x110e;
/** The list routine at $867A, waiting for a press. */
const LIST_WAITS = 0x8732;

// The cartridge.
const NAMES = 0xa92e;
const LEVEL_HP = 0x967c;
const LEVEL_BASE = 0x9696;
const LEVEL_EXPERIENCE = 0x96b0;
const TOP_LEVEL = 11;
const SWORD_ADDS = 0x96ca;
const ARMOR_ADDS = 0x96d6;
const SHIELD_ADDS = 0x96e2;

const HERB = 20;
const SERUM = 21;
const MIRROR = 22;
const AMULET = 23;
const JEWEL = 24;
const NECKLACE = 35;
/** Not a thing: ring power filled up at the counter. */
const RECHARGE = -1;
const [POWER_RING, SHIELD_RING, TIME_RING, HEAL_RING, PROTECT_RING] = [0, 1, 2, 3, 4];
const FULL_POWER = 255;
const DOSE = 32;

const KINDS = ["Sword", "Armor", "Shield", "Ring", "Item"];

export type Kind = "buy" | "equip" | "found" | "level";
export interface Brief {
  name: string;
  notes: { text: string; dir: number }[];
}
export interface YsCompare extends CompareTable {
  kind: Kind;
  /** Where the line under the game's cursor is, and the list's window; null when nothing is listed. */
  place: ListPlace | null;
  /** The same in a few words, for the small box beside the list. */
  brief: Brief[];
}

/** The lists of the two shops by the address that asked for them: the menu's record, and what each line sells. */
const LISTS: Record<number, { menu: number; goods: (number | null)[] }> = {
  0x79e8: { menu: 0x883e, goods: [null, 0, 2] },
  0x7b2c: { menu: 0x8892, goods: [null, 5, 6, 8] },
  0x7c94: { menu: 0x88f6, goods: [null, 10, 12, 13] },
  0x7f44: { menu: 0x895a, goods: [null, RECHARGE] },
  0x8156: { menu: 0x8a0a, goods: [null, HERB, SERUM] },
  0x825c: { menu: 0x8a52, goods: [null, MIRROR, AMULET, NECKLACE] },
};
/** The medicine list before the serum is made. */
const HERB_ONLY = 0x89c8;
/** The "yes or no" after a line, by the address that asked it. */
const QUESTIONS: Record<number, number> = {
  0x7a56: 0,
  0x7ac0: 2,
  0x7ba0: 5,
  0x7c0e: 6,
  0x7c7c: 8,
  0x7d08: 10,
  0x7d76: 12,
  0x7de4: 13,
  0x801e: RECHARGE,
  0x81c2: HERB,
  0x8232: SERUM,
  0x82cc: MIRROR,
  0x833c: AMULET,
  0x83ae: NECKLACE,
};
const YES_NO = 0x879e;
const YES_NO_RECHARGE = 0x87be;
const RECHARGE_PRICE = 100;

export interface Cartridge {
  names: string[];
  /** Price by thing, read where the shop's own program charges it. */
  prices: Map<number, number>;
  adds: [sword: number[], armor: number[], shield: number[]];
  hp: number[];
  base: number[];
  experience: number[];
}
const known = new WeakMap<Uint8Array, Cartridge | null>();

/** The names and figures of the cartridge in play, or null when it is not one these addresses belong to. */
export function cartridge(rom: Uint8Array | null | undefined): Cartridge | null {
  if (!rom) return null;
  let t = known.get(rom);
  if (t === undefined) known.set(rom, (t = read(rom)));
  return t;
}

function read(rom: Uint8Array): Cartridge | null {
  if (rom.length < 0x100000) return null;
  // The recount of strength and defence, a blow, and the shop's till, as this program has them.
  if (u32(rom, 0x227c) !== 0x3038e294 || u32(rom, 0xebf0) !== 0x3038e29e || u32(rom, 0x8652) !== 0x41f8e2b6) return null;
  const words = (from: number, count: number) => Array.from({ length: count }, (_, i) => u16(rom, from + 2 * i));
  const names = Array.from({ length: NECKLACE + 1 }, (_, i) => {
    let name = "";
    for (let a = u32(rom, NAMES + 4 * i); name.length < 24 && rom[a]! >= 32 && rom[a]! < 127; a++) name += String.fromCharCode(rom[a]!);
    return name;
  });
  if (names.some((name) => !name)) return null;
  const prices = new Map<number, number>();
  for (const [asked, item] of Object.entries(QUESTIONS)) {
    // moveq #item,d0 then move.w #price,d1, a few words after the question.
    for (let a = Number(asked) + 6; a < Number(asked) + 16; a += 2)
      if (u16(rom, a) === (0x7000 | item) && u16(rom, a + 2) === 0x323c) prices.set(item, u16(rom, a + 4));
  }
  return {
    names,
    prices,
    adds: [words(SWORD_ADDS, 6), words(ARMOR_ADDS, 6), words(SHIELD_ADDS, 6)],
    hp: words(LEVEL_HP, TOP_LEVEL + 1),
    base: words(LEVEL_BASE, TOP_LEVEL + 1),
    experience: words(LEVEL_EXPERIENCE, TOP_LEVEL + 1),
  };
}

const owned = (ram: Uint8Array, thing: number) => (ram[THINGS + thing]! & 0x80) !== 0;
/** The place chosen on one line of the Equipment page, -1 for none. */
const chosen = (ram: Uint8Array, line: number) => {
  for (let i = 0; i < 5; i++) if (ram[THINGS + 5 * line + i]! & 0x40) return i;
  return -1;
};
/** The place on a line that counts: chosen and owned. */
const worn = (ram: Uint8Array, line: number) => {
  for (let i = 0; i < 5; i++) if (ram[THINGS + 5 * line + i] === 0xc0) return i;
  return -1;
};

interface Figures {
  strength: number;
  defence: number;
}
function figures(t: Cartridge, level: number, on: readonly number[]): Figures {
  const base = t.base[Math.min(level, TOP_LEVEL)]!;
  const adds = (line: number) => t.adds[line]![on[line]! + 1]!;
  return { strength: base + adds(0), defence: base + adds(1) + adds(2) };
}
const wornNow = (ram: Uint8Array) => [worn(ram, 0), worn(ram, 1), worn(ram, 2)];

/** What a hit loses to defence. */
const off = (defence: number) => defence >> 1;
/** The harm of an ordinary blow to a foe of defence `foe`. */
const blow = (strength: number, foe: number, twice: boolean) => Math.max(1, strength - foe) * (twice ? 2 : 1);
/** What a foe's hit costs. */
const hit = (attack: number, defence: number, half: boolean) => {
  const through = Math.max(0, attack - off(defence));
  return Math.max(1, half ? through >> 1 : through);
};

/** Foes that set their attack once, as they appear, to half of Adol's defence and a figure of their own. */
const MEETS_DEFENCE = [29, 68, 99, 101];
/** What some foes throw, kept in memory as foes themselves: counted with the foe that throws them. */
const SHOTS = [94, 96, 98, 100, 140];
/** The one shot stronger than the foe behind it (type 139, $16002): its attack. */
const SHOOTER = 139;
const SHOT_ATTACK = 165;
/** The foe whose shot takes half the defence and 2 for its attack ($13C08): it costs 2 HP whatever is worn. */
const EVEN_SHOOTER = 97;
const EVEN_SHOT = 2;

interface Foe {
  hp: number;
  attack: number;
  defence: number;
  /** Its shot costs this much at any defence. */
  evenShot: number;
}
const typeOf = (ram: Uint8Array, a: number) => u16(ram, a + 4);
/** A guardian is here whose blows follow the defence it was met with. */
function guardianHere(ram: Uint8Array): boolean {
  for (let i = 0; i < FOE_SLOTS; i++) {
    const a = FOES + i * FOE_BYTES;
    if ((ram[a]! & 0xc0) === 0x80 && MEETS_DEFENCE.includes(typeOf(ram, a))) return true;
  }
  return false;
}
/** The foes of this room that give experience, the ones already beaten left out, each with what it throws. */
function foesHere(ram: Uint8Array): Foe[] {
  const out: Foe[] = [];
  for (let i = 0; i < FOE_SLOTS; i++) {
    const a = FOES + i * FOE_BYTES;
    const type = typeOf(ram, a);
    if ((ram[a]! & 0xc4) !== 0x80 || SHOTS.includes(type)) continue;
    const [hp, experience, attack, defence] = [u16(ram, a + 0x1e), u16(ram, a + 0x22), u16(ram, a + 0x24), u16(ram, a + 0x26)];
    if (hp && experience && attack && attack < 255 && defence < 255)
      out.push({
        hp,
        attack: type === SHOOTER ? Math.max(attack, SHOT_ATTACK) : attack,
        defence,
        evenShot: type === EVEN_SHOOTER ? EVEN_SHOT : 0,
      });
  }
  return out;
}

const cell = (now: string | number, after: string | number, dir = 0): CompareCell => ({ now: String(now), after: String(after), dir });
/** A line for two figures, better when it grows (or, `less`, when it falls). */
const line = (label: string, now: number, after: number, unit = "", less = false): CompareRow => ({
  label,
  cells: [cell(`${now}${unit}`, `${after}${unit}`, Math.sign(after - now) * (less ? -1 : 1))],
});

/** The ring that is at work now, -1 for none. */
const ringOn = (ram: Uint8Array) => (u16(ram, POWER) ? worn(ram, 3) : -1);

function blowRow(foes: Foe[], now: number, after: number, twice: [boolean, boolean]): CompareRow[] {
  if (!foes.length) return [];
  const most = (strength: number, double: boolean) => Math.max(...foes.map((f) => Math.ceil(f.hp / blow(strength, f.defence, double))));
  return [line("Blows to beat", most(now, twice[0]), most(after, twice[1]), "", true)];
}
const worstHit = (foes: Foe[], defence: number, half: boolean) =>
  Math.max(...foes.map((f) => Math.max(hit(f.attack, defence, half), half ? f.evenShot >> 1 : f.evenShot)));
function hitRow(foes: Foe[], now: number, after: number, half: boolean): CompareRow[] {
  if (!foes.length) return [];
  return [line("A hit costs", worstHit(foes, now, half), worstHit(foes, after, half), " HP", true)];
}

const EMPTY: Omit<YsCompare, "kind" | "title"> = {
  sub: "",
  price: "",
  purse: "",
  short: false,
  layout: "one",
  heads: ["Now", "After"],
  rows: [],
  verdict: "",
  tone: 0,
  notes: [],
  place: null,
  brief: [],
};

const GUARDIANS = "Four of the guardians hit just as hard whatever you wear to meet them.";
const COUNTED = "Counted for the toughest foe here.";

/** What a change of sword, armor or shield does: the lines, and the sentence with the same figures. */
function gearChange(ram: Uint8Array, kindLine: number, now: Figures, after: Figures, foes = foesHere(ram)) {
  const ring = ringOn(ram);
  if (kindLine === 0) {
    const twice = ring === POWER_RING;
    const rows = [line("Strength", now.strength, after.strength)];
    if (twice) rows.push(line("Blow at most", 2 * now.strength, 2 * after.strength, " HP"));
    rows.push(...blowRow(foes, now.strength, after.strength, [twice, twice]));
    const by = (after.strength - now.strength) * (twice ? 2 : 1);
    return {
      rows,
      by,
      text: `An ordinary blow takes up to ${Math.abs(by)} HP ${by > 0 ? "more" : "less"}${twice ? ", doubled by your ring" : ""}`,
      brief: `${Math.abs(after.strength - now.strength)} strength`,
      note: `${foes.length ? `${COUNTED} ` : ""}A blow takes your strength less the foe's defence, at least 1 HP.`,
    };
  }
  const half = ring === SHIELD_RING;
  const hits = guardianHere(ram) ? [] : hitRow(foes, now.defence, after.defence, half);
  const saved = off(after.defence) - off(now.defence);
  const by = half ? Math.sign(saved) * Math.ceil(Math.abs(saved) / 2) : saved;
  return {
    rows: [line("Defence", now.defence, after.defence), line("Defence stops", off(now.defence), off(after.defence), " HP"), ...hits],
    by,
    text: `A foe's hit costs up to ${Math.abs(by)} HP ${by > 0 ? "less" : "more"}${half ? ", halved by your ring" : ""}`,
    brief: `${Math.abs(after.defence - now.defence)} defence`,
    note: `${hits.length ? `${COUNTED} ` : ""}${half ? "Your Shield Ring halves what is left of a hit." : "Half your defence comes off each hit, and at least 1 HP gets through."}`,
  };
}

const lasting = (ring: number, power: number): number => Math.round((power * (ring === PROTECT_RING ? 8 : 32)) / 59.92);
/** Minutes and seconds, "1:47". */
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** What a ring does, `on` it or not: the lines for a change from `before` to `after` (-1 for none). */
function ringRows(ram: Uint8Array, before: number, after: number): CompareRow[] {
  const power = u16(ram, POWER);
  const foes = foesHere(ram);
  const is = (ring: number): [boolean, boolean] => [before === ring, after === ring];
  const either = (ring: number) => (before === ring) !== (after === ring);
  const words = (label: string, ring: number, without: string, with_: string): CompareRow => {
    const gain = after === ring;
    return { label, cells: [cell(gain ? without : with_, gain ? with_ : without, gain ? 1 : -1)] };
  };
  const rows: CompareRow[] = [];
  if (either(POWER_RING)) {
    rows.push(words("Harm of a blow", POWER_RING, "once", "twice"));
    rows.push(...blowRow(foes, u16(ram, STRENGTH), u16(ram, STRENGTH), is(POWER_RING)));
  }
  const taken = (ring: number) => (ring === PROTECT_RING ? 0 : ring === SHIELD_RING ? 1 : 2);
  if (taken(before) !== taken(after)) {
    const said = ["none", "half", "all"];
    rows.push({
      label: "Harm you take",
      cells: [cell(said[taken(before)]!, said[taken(after)]!, Math.sign(taken(before) - taken(after)))],
    });
    if (foes.length && !guardianHere(ram)) {
      const costs = (ring: number) => (ring === PROTECT_RING ? 0 : worstHit(foes, u16(ram, DEFENCE), ring === SHIELD_RING));
      rows.push(line("A hit costs", costs(before), costs(after), " HP", true));
    }
  }
  if (either(TIME_RING)) rows.push(words("Foes' speed", TIME_RING, "full", "a quarter"));
  if (after === HEAL_RING) {
    const [hp, most] = [u16(ram, HP), u16(ram, HP_MAX)];
    const back = Math.min(Math.max(0, most - hp), power);
    rows.push(line("HP", hp, hp + back), { label: "Ring power", cells: [cell(power, power - back)] });
  } else if (after >= 0) {
    const [now, then] = [before >= 0 && before !== HEAL_RING ? clock(lasting(before, power)) : "", clock(lasting(after, power))];
    rows.push({ label: "Power lasts about", cells: [cell(now, then)] });
  }
  return rows;
}
const RING_SAYS = [
  "Every blow does twice the harm",
  "A foe's hit costs half the HP",
  "Foes move at a quarter of their speed",
  "",
  "Foes' blows take no HP",
];
/** What is given up with the ring worn before, in a fight. */
const RING_LOST = [
  "your blows do half the harm of now",
  "a hit costs twice the HP of now",
  "foes move at full speed again",
  "no HP comes back",
  "foes' blows cost HP again",
];
const ringLost = (before: number, ring: number) =>
  before >= 0 &&
  before !== ring &&
  !(before === SHIELD_RING && ring === PROTECT_RING) &&
  !(before === PROTECT_RING && ring === SHIELD_RING);

/** The sentence for ring `ring` in the place of `before` (-1 for none). */
function ringSays(ram: Uint8Array, before: number, ring: number): { text: string; tone: number } {
  let text = RING_SAYS[ring]!;
  if (ring === HEAL_RING) {
    const back = Math.min(u16(ram, HP_MAX) - u16(ram, HP), u16(ram, POWER));
    text = back > 0 ? `Gives back ${back} HP for ${back} ring power` : "Gives back HP as you lose it, 1 for 1 ring power";
  }
  if (ring === SHIELD_RING && before === PROTECT_RING) return { text: "A foe's hit costs HP again, but half of it", tone: -1 };
  if (ringLost(before, ring)) return { text: `${text}, but ${RING_LOST[before]}`, tone: 0 };
  return { text, tone: 1 };
}
function ringNotes(ring: number, rows: CompareRow[]): string[] {
  const notes = ring === HEAL_RING ? [] : ["Ring power runs down as long as the ring is on. Each foe beaten gives 1 back."];
  if (rows.some((r) => r.label === "Blows to beat" || r.label === "A hit costs")) notes.push(COUNTED);
  if (ring === PROTECT_RING)
    notes.unshift("Power runs down four times as fast as with another ring, and a few things still kill at a touch.");
  if (ring === TIME_RING) notes.unshift("Some of the strongest foes keep their full speed in a fight.");
  return notes;
}

/** One of the items, bought (all its doses) or chosen on the page (the next one). */
function itemChange(ram: Uint8Array, item: number, buying: boolean): Pick<YsCompare, "rows" | "verdict" | "tone" | "notes"> {
  const doses = (at: number) => (buying ? 3 : ram[DOSES + at]!);
  const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  const uses = (label: string, at: number): CompareRow => ({ label, cells: [cell("", doses(at))] });
  if (item === HERB) {
    const [hp, most] = [u16(ram, HP), u16(ram, HP_MAX)];
    return { rows: [line("HP", hp, most)], verdict: `Fills your HP up to ${most}, once`, tone: 1, notes: ["You can carry one at a time."] };
  }
  if (item === SERUM) {
    const power = u16(ram, POWER);
    const gives = DOSE * (buying ? 3 : 1);
    const after = Math.min(FULL_POWER, power + gives);
    return {
      rows: [line("Ring power", power, after), uses("Doses", 0)],
      verdict: buying ? `Three doses of ${DOSE} ring power for the road` : `A dose gives ${DOSE} ring power`,
      tone: 1,
      notes: buying
        ? [`Ring power Recharge at this counter fills all ${FULL_POWER} for ${RECHARGE_PRICE} gold.`]
        : power >= FULL_POWER
          ? ["Ring power is full: a dose used now is lost."]
          : [],
    };
  }
  if (item === MIRROR)
    return {
      rows: [{ label: "Foes stand still", cells: [cell("", "10 s")] }, uses("Uses", 1)],
      verdict: `Stops the foes for 10 seconds, ${times(doses(1))}`,
      tone: 1,
      notes: ["Touching a stopped foe still costs HP. Some of the strongest foes do not stop."],
    };
  if (item === AMULET)
    return {
      rows: [uses("Uses", 2)],
      verdict: `Beats every foe in sight at once, ${times(doses(2))}`,
      tone: 1,
      notes: ["Some of the strongest foes are not beaten by it, and it stops early if a foe brings you a level."],
    };
  if (item === JEWEL) return { rows: [], verdict: "Lights dark places while it is chosen", tone: 1, notes: [] };
  return { rows: [], verdict: "One more life: when your HP run out it breaks and fills them", tone: 1, notes: [] };
}

/** The best piece of a line that is carried but not worn, when it adds more than `least`. */
function betterCarried(ram: Uint8Array, t: Cartridge, kindLine: number, least: number): number | null {
  let best: number | null = null;
  let most = least;
  for (let i = 0; i < 5; i++) {
    const adds = t.adds[kindLine]![i + 1]!;
    if (owned(ram, 5 * kindLine + i) && adds > most) [best, most] = [i, adds];
  }
  return best === null ? null : 5 * kindLine + best;
}

/** A thing offered, found or chosen, against what is worn now; `price` when it is for sale. */
export function offer(
  ram: Uint8Array,
  rom: Uint8Array | null | undefined,
  thing: number,
  kind: Exclude<Kind, "level">,
  price?: number,
): YsCompare | null {
  const t = cartridge(rom);
  if (!t || thing < RECHARGE || !u16(ram, HP_MAX)) return null;
  const name = thing === RECHARGE ? "Ring power" : t.names[thing]!;
  const kindLine = thing === NECKLACE || thing === RECHARGE ? 4 : Math.floor(thing / 5);
  const have = thing !== RECHARGE && owned(ram, thing);
  const full = thing === RECHARGE && u16(ram, POWER) >= FULL_POWER;
  const held = u16(ram, GOLD);
  const refused = kind === "buy" && (have || full);
  const view: YsCompare = { ...EMPTY, kind, title: name, sub: thing === RECHARGE ? "Recharge" : KINDS[kindLine]! };
  if (price !== undefined && kind === "buy") {
    view.price = `${price} gold`;
    view.short = !refused && price > held;
    view.purse = refused ? `${held} gold held` : view.short ? `${price - held} gold short` : `${held - price} left`;
  }

  if (thing === RECHARGE) {
    const power = u16(ram, POWER);
    const ring = worn(ram, 3);
    view.rows = [line("Ring power", power, FULL_POWER)];
    if (ring >= 0 && ring !== HEAL_RING)
      view.rows.push({
        label: "Power lasts about",
        cells: [cell(clock(lasting(ring, power)), clock(lasting(ring, FULL_POWER)), full ? 0 : 1)],
      });
    const any = [0, 1, 2, 3, 4].some((i) => owned(ram, 15 + i));
    view.verdict = full ? "Full already: the shop takes no gold" : any ? "Fills it to the top" : "You have no ring to use it with yet";
    view.tone = full || !any ? 0 : 1;
    view.notes = full ? [] : ["The price is the same however much is missing."];
  } else if (kindLine < 3) {
    const on = wornNow(ram);
    const now = figures(t, u16(ram, LEVEL), on);
    const old = on[kindLine]!;
    const change = gearChange(ram, kindLine, now, figures(t, u16(ram, LEVEL), on.with(kindLine, thing % 5)));
    if (old >= 0 && old !== thing % 5) view.sub = `${KINDS[kindLine]}, for the ${t.names[5 * kindLine + old]}`;
    view.rows = change.rows;
    view.verdict = change.by ? change.text : "No better and no worse";
    view.tone = Math.sign(change.by);
    view.notes = kindLine ? [change.note, GUARDIANS] : [change.note];
    if (kind === "buy" && !have) view.notes.unshift("It works once you put it on, under EQUIPMENT in the Start menu.");
    const better = betterCarried(ram, t, kindLine, Math.max(t.adds[kindLine]![(thing % 5) + 1]!, t.adds[kindLine]![old + 1]!));
    if (better !== null) {
      view.verdict = `You already carry the ${t.names[better]}, which is better`;
      view.tone = -1;
    }
    view.brief = [{ name, notes: change.by ? [{ text: change.brief, dir: Math.sign(change.by) }] : [] }];
  } else if (kindLine === 3) {
    const ring = thing - 15;
    const before = ringOn(ram);
    view.rows = ringRows(ram, before === ring ? -1 : before, ring);
    if (before >= 0 && before !== ring) view.sub = `Ring, for the ${t.names[15 + before]}`;
    const said = ringSays(ram, before, ring);
    view.verdict = u16(ram, POWER) ? said.text : `${said.text}, once you have ring power`;
    view.tone = u16(ram, POWER) ? said.tone : 0;
    view.notes = ringNotes(ring, view.rows);
  } else Object.assign(view, itemChange(ram, thing, kind !== "equip"));

  if (kind === "buy" && have) {
    view.verdict =
      kindLine < 3 && worn(ram, kindLine) !== thing % 5
        ? "You have this already: put it on in the Start menu"
        : "You have this already, and the shop sells no second";
    view.tone = 0;
  }
  if (view.rows.every((r) => !r.cells[0]!.now)) view.heads = [];
  if (kind === "buy") {
    view.brief = [
      {
        name,
        notes: refused
          ? [{ text: full ? "full" : "have it", dir: 0 }]
          : [...(view.brief[0]?.notes ?? []), { text: view.short ? `${price! - held} short` : view.price, dir: 0 }],
      },
    ];
  }
  return view;
}

/** The game's own Equipment page is open, its foot description included. */
function onPage(ram: Uint8Array): boolean {
  if (u32(ram, TALK) !== START_MENU || !(ram[0xe1f1]! & 0x10)) return false;
  const at = u32(ram, PAGE_WAIT);
  return (at >= 0x8e46 && at <= 0x8e4e) || (at >= 0x9122 && at < 0x9204);
}

/** The line and square under the page's cursor: what Adol would leave with. */
function pageView(ram: Uint8Array, rom: Uint8Array, t: Cartridge): YsCompare | null {
  const kindLine = u16(ram, PAGE_LINE);
  if (kindLine > 4) return null; // the right half: things of the story
  const square = chosen(ram, kindLine);
  const thing = 5 * kindLine + square;
  const have = square >= 0 && owned(ram, thing);
  const kind = KINDS[kindLine]!;
  const none = kind.toLowerCase();
  const place: ListPlace = {
    row: { x: 96 + 18 * Math.max(0, square), y: 62 + 18 * kindLine, width: 16, height: 16 },
    list: { x: 96, y: 62, width: 88, height: 88 },
  };
  const view: YsCompare = {
    ...EMPTY,
    kind: "equip",
    title: have ? t.names[thing]! : square < 0 ? `No ${none}` : "Empty square",
    sub: kind,
    place,
  };
  const nothing = square < 0 ? `No ${none} on` : `You do not have this one: leave now and no ${none} is on`;

  if (kindLine < 3) {
    // The game counts again only as the page closes: until then the figures of the way in are kept.
    const now = { strength: u16(ram, STRENGTH), defence: u16(ram, DEFENCE) };
    const change = gearChange(ram, kindLine, now, figures(t, u16(ram, LEVEL), wornNow(ram)));
    view.rows = change.rows;
    view.notes = kindLine ? [change.note, GUARDIANS] : [change.note];
    view.tone = Math.sign(change.by);
    const low = change.text.charAt(0).toLowerCase() + change.text.slice(1);
    if (!have) {
      view.verdict = change.by ? `${nothing}, and ${low}` : nothing;
      if (square >= 0) view.tone = -1;
    } else view.verdict = change.by ? change.text : "Worn now";
    const better = betterCarried(ram, t, kindLine, have ? t.adds[kindLine]![square + 1]! : 0);
    if (better !== null) view.notes.unshift(`You carry the ${t.names[better]}, which is better.`);
    view.brief = [{ name: view.title, notes: change.by ? [{ text: change.brief, dir: view.tone }] : [] }];
    return view;
  }
  if (kindLine === 3) {
    const bits = ram[RING_ON]! & 31;
    const before = bits ? 31 - Math.clz32(bits & -bits) : -1;
    if (have && !u16(ram, POWER)) {
      view.verdict = "No ring power: the ring comes off as you leave";
      view.tone = -1;
      view.notes = ["Beat foes for ring power, 1 each, or buy it."];
    } else {
      view.rows = ringRows(ram, before, have ? square : -1);
      const said = have ? ringSays(ram, before, square) : null;
      view.verdict = said ? said.text : before >= 0 || square < 0 ? `${nothing}, so ring power is saved` : nothing;
      view.tone = said ? said.tone : square >= 0 ? -1 : 0;
      view.notes = have ? ringNotes(square, view.rows) : [];
    }
    view.brief = [{ name: view.title, notes: [{ text: have ? (u16(ram, POWER) ? "on" : "no power") : "none on", dir: 0 }] }];
    return view;
  }
  if (!have)
    return { ...view, heads: [], verdict: square < 0 ? "No item chosen" : "You do not have this one: leave now and no item is chosen" };
  return { ...offer(ram, rom, thing, "equip")!, place };
}

/** Where a shop's list stands on the picture, from the menu's own record. */
function listPlace(rom: Uint8Array, menu: number, cursor: number): ListPlace {
  const [x, y, columns, rows] = [2, 4, 6, 8].map((o) => u16(rom, menu + o)) as [number, number, number, number];
  const titled = rom[u32(rom, menu + 10)] !== 0;
  const lower = rom[u32(rom, menu + 16)] === 0x5f;
  const list = { x: x + 32, y: y + 32, width: 8 * (columns + 2), height: 8 * (rows + 2) };
  return { row: { x: x + 38, y: y + 52 + (lower ? 4 : 0) - (titled ? 0 : 12) + 12 * cursor, width: list.width - 12, height: 12 }, list };
}

/** A shop's list or question is open and waits for a press. */
export const shopWaits = (ram: Uint8Array): boolean => u32(ram, TALK) === IN_TALK && u32(ram, WAITS_IN) === LIST_WAITS;

/** What the shop's list or the Equipment page now has under its cursor, or null. */
export function compareView(ram: Uint8Array, rom: Uint8Array | null | undefined): YsCompare | null {
  const t = cartridge(rom);
  if (!t || !rom || !u16(ram, HP_MAX)) return null;
  if (onPage(ram)) return pageView(ram, rom, t);
  if (!shopWaits(ram)) return null;
  const asked = u32(ram, ASKED_BY);
  const cursor = u16(ram, WAITS_IN + 6);
  const list = LISTS[asked];
  const thing = list ? list.goods[cursor] : QUESTIONS[asked];
  if (thing === undefined || thing === null) return null;
  const view = offer(ram, rom, thing, "buy", thing === RECHARGE ? RECHARGE_PRICE : t.prices.get(thing));
  if (!view) return null;
  const menu = !list
    ? thing === RECHARGE
      ? YES_NO_RECHARGE
      : YES_NO
    : u32(rom, HERB_ONLY + 16) === u32(ram, SHOP_LIST)
      ? HERB_ONLY
      : list.menu;
  return { ...view, place: listPlace(rom, menu, cursor) };
}

/** Frames a gain stays up once Adol can move again: eight seconds. */
export const GAIN_FRAMES = 480;
/** Further apart than this, two looks are not one stretch of play. */
const APART = 150;

interface Seen {
  frame: number | undefined;
  room: number;
  level: number;
  experience: number;
  gold: number;
  owned: number[];
}

/** Watches play for a level gained or a piece found, and keeps the comparison up for a moment. */
export class GainWatch {
  private last: Seen | null = null;
  private level: number | null = null;
  private thing: number | null = null;
  private until: number | null = null;

  /** Time jumped: what was seen before did not lead here. */
  clear(): void {
    this.last = null;
    this.drop();
  }
  /** The player is done with it. */
  drop(): void {
    this.level = null;
    this.thing = null;
    this.until = null;
  }

  look(frame: number | undefined, ram: Uint8Array, rom: Uint8Array | null | undefined): YsCompare | null {
    const t = cartridge(rom);
    if (!t || !rom || !u16(ram, HP_MAX)) {
      this.clear();
      return null;
    }
    const last = this.last;
    const now: Seen = {
      frame,
      room: u16(ram, ROOM),
      level: u16(ram, LEVEL),
      experience: u16(ram, EXPERIENCE),
      gold: u16(ram, GOLD),
      owned: Array.from({ length: 20 }, (_, i) => i).filter((i) => owned(ram, i)),
    };
    this.last = now;
    if (!last) return null;
    const step = frame === undefined || last.frame === undefined ? 0 : frame - last.frame;
    if (step < 0 || step > APART) {
      this.drop();
      return null;
    }
    if (last.room !== now.room || u32(ram, TALK) === START_MENU) this.drop();
    const need = t.experience[now.level] ?? Infinity;
    if (now.level === last.level + 1 && last.experience < need && now.experience >= need) {
      this.drop();
      this.level = now.level;
    }
    const gained = now.owned.filter((i) => !last.owned.includes(i));
    if (gained.length === 1 && now.level === last.level && now.gold >= last.gold && now.room === last.room) {
      this.drop();
      this.thing = gained[0]!;
    }
    if (this.level === null && this.thing === null) return null;
    if (frame !== undefined && (this.level !== null || u32(ram, TALK) === FREE)) {
      this.until ??= frame + GAIN_FRAMES;
      if (frame > this.until) this.drop();
    }
    if (this.level !== null) return levelView(ram, t, this.level);
    if (this.thing === null) return null;
    if (ram[THINGS + this.thing]! & 0x40) {
      this.drop();
      return null;
    }
    const view = offer(ram, rom, this.thing, "found");
    return view && { ...view, notes: ["Put it on under EQUIPMENT in the Start menu.", ...view.notes] };
  }
}

function levelView(ram: Uint8Array, t: Cartridge, level: number): YsCompare {
  const on = wornNow(ram);
  const [before, after] = [figures(t, level - 1, on), figures(t, level, on)];
  const sword = gearChange(ram, 0, before, after, []);
  const armor = gearChange(ram, 1, before, after, []);
  const next = t.experience[level + 1];
  return {
    ...EMPTY,
    kind: "level",
    heads: ["Before", "Now"],
    title: `Level ${level + 1}`,
    sub: "Adol",
    rows: [line("Most HP", t.hp[level - 1]!, t.hp[level]!), ...sword.rows, ...armor.rows],
    verdict: `${sword.text}, a foe's hit costs up to ${Math.abs(armor.by)} HP less`,
    tone: 1,
    notes: [
      next === undefined ? "This is the highest level." : `${Math.max(0, next - u16(ram, EXPERIENCE))} experience to level ${level + 2}`,
    ],
  };
}

/** Experience still missing for the next level, or null at the highest. */
export function toNextLevel(ram: Uint8Array, rom: Uint8Array | null | undefined): number | null {
  const next = cartridge(rom)?.experience[u16(ram, LEVEL) + 1];
  return next === undefined ? null : Math.max(0, next - u16(ram, EXPERIENCE));
}

/** A foe of this place against what Adol wears now, a kind to a line. */
export interface FoeLine {
  type: number;
  count: number;
  /** Strength left of the one with the most, ordinary blows to beat it, HP a hit of it costs. */
  hp: number;
  blows: number | null;
  /** null: it ends Adol at a touch. */
  harm: number | null;
  experience: number;
  gold: number;
  /** How many of it are missing to the next level; null at the highest, or when it gives none. */
  need: number | null;
}
export interface GuardianView {
  type: number;
  hp: number;
  max: number;
  /** HP a blow takes, standing and thrust down from a jump, and what its hit costs. */
  blow: number;
  thrust: number;
  harm: number | null;
}
export interface FoesView {
  level: number;
  toNext: number | null;
  hp: number;
  /** The ring at work, by name. */
  ring: string | null;
  foes: FoeLine[];
  guardian: GuardianView | null;
}
/** No blow takes strength from a foe with this defence, and nobody lives through this attack. */
const NEVER = 255;

export function foesView(ram: Uint8Array, rom: Uint8Array | null | undefined): FoesView | null {
  const t = cartridge(rom);
  if (!t || !u16(ram, HP_MAX)) return null;
  const strength = u16(ram, STRENGTH);
  const ring = ringOn(ram);
  const twice = ring === POWER_RING;
  const toNext = toNextLevel(ram, rom);
  const harmOf = (attack: number, even: number) =>
    attack >= NEVER
      ? null
      : ring === PROTECT_RING
        ? 0
        : Math.max(hit(attack, u16(ram, DEFENCE), ring === SHIELD_RING), ring === SHIELD_RING ? even >> 1 : even);
  const kinds = new Map<number, FoeLine>();
  let guardian: GuardianView | null = null;
  for (let i = 0; i < FOE_SLOTS; i++) {
    const a = FOES + i * FOE_BYTES;
    const type = typeOf(ram, a);
    if ((ram[a]! & 0xc0) !== 0x80 || SHOTS.includes(type)) continue;
    const [max, hp, experience, attack, defence] = [0x1e, 0x20, 0x22, 0x24, 0x26].map((o) => u16(ram, a + o)) as [
      number,
      number,
      number,
      number,
      number,
    ];
    if (!max || !hp || !attack) continue;
    const standing = Math.max(1, strength - defence);
    if (ram[a]! & 4) {
      // Three times the harm from above, half of it off again for a guardian; some take no more than from the ground.
      const above = ram[a + 3]! & 8 ? standing : (3 * standing) >> 1;
      if (!guardian || hp > guardian.hp)
        guardian = { type, hp, max, blow: standing * (twice ? 2 : 1), thrust: above * (twice ? 2 : 1), harm: harmOf(attack, 0) };
      continue;
    }
    const safe = defence >= NEVER;
    if (safe ? attack < NEVER : !experience) continue;
    const blows = safe ? null : Math.ceil(hp / blow(strength, defence, twice));
    const known = kinds.get(type);
    if (known) {
      known.count++;
      if (hp > known.hp) [known.hp, known.blows] = [hp, blows];
      continue;
    }
    kinds.set(type, {
      type,
      count: 1,
      hp,
      blows,
      harm: harmOf(type === SHOOTER ? Math.max(attack, SHOT_ATTACK) : attack, type === EVEN_SHOOTER ? EVEN_SHOT : 0),
      experience: safe ? 0 : experience,
      gold: safe ? 0 : 2 * u16(ram, a + 0x32),
      need: safe || toNext === null ? null : Math.ceil(toNext / experience),
    });
  }
  return {
    level: u16(ram, LEVEL) + 1,
    toNext,
    hp: u16(ram, HP),
    ring: ring < 0 ? null : t.names[15 + ring]!,
    foes: [...kinds.values()],
    guardian,
  };
}

export interface RingLine {
  name: string;
  owned: boolean;
  on: boolean;
  /** What it does, in the figures of now. */
  does: string;
  /** How long the ring power held now lasts, and a full measure. */
  now: string;
  full: string;
}
export interface RingsView {
  power: number;
  rings: RingLine[];
}
export function ringsView(ram: Uint8Array, rom: Uint8Array | null | undefined): RingsView | null {
  const t = cartridge(rom);
  if (!t || !u16(ram, HP_MAX)) return null;
  const power = u16(ram, POWER);
  const strength = u16(ram, STRENGTH);
  const missing = u16(ram, HP_MAX) - u16(ram, HP);
  const does = [
    `Every blow counts twice: up to ${2 * strength} HP, not ${strength}.`,
    "A hit costs half the HP.",
    "Foes move one step in four.",
    missing > 0 ? `Gives 1 HP for 1 power: ${Math.min(missing, power)} HP now.` : "Gives 1 HP for 1 power. Your HP are full.",
    "Hits cost no HP, but some things still kill at a touch.",
  ];
  return {
    power,
    rings: does.map((words, i) => ({
      name: t.names[15 + i]!,
      owned: owned(ram, 15 + i),
      on: ringOn(ram) === i,
      does: words,
      now: i === HEAL_RING ? "" : clock(lasting(i, power)),
      full: i === HEAL_RING ? "" : clock(lasting(i, FULL_POWER)),
    })),
  };
}
