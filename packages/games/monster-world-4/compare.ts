// What a purchase really changes: the piece under the arrow at a trader's stands against the one Asha
// has on, and a heart machine's jars against the hearts she has lost. All of it is worked out from
// the cartridge's own tables, as the game works it out ($29778 when a piece
// is put on, $018578 at every stroke, $011048 at every hit, $655A when her last heart is gone). Reads
// memory only.
//
// The game's shops say "Strength", "Defense" and "Endurance" and a number. That hides which strokes
// are special, which attacks a shield stops, and that new armour brings room for hearts but no hearts.

import { u16, u32 } from "../shared/bytes.ts";
import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";
import { hasFlag } from "./goals.ts";
import { itemName } from "./names.ts";
import { canNurse } from "./status.ts";

/** Tables in the cartridge, one entry a piece; the same places on every recognised copy. */
const STROKE = 0x297d4;
const SPECIAL = 0x297dc;
const SPECIAL_EVERY = 0x297e4;
const FENDS_EVERY = 0x297ec;
const STOPS = 0x297f4;
const RED_HEARTS = 0x29806;
/** Foes beaten with one sword until its special stroke comes every third time ($1EAC counts, $29790 asks). */
const FOES = 100;
const FULL_EVERY = 3;
/** A heart machine's jars, by the numbers in its record: gold, hearts. */
const JAR_GOLD = 0x28bb8;
const JAR_HEARTS = 0x28bbe;

const MEDICINE = 0x1c;
const NOTHING = 0xff;

/** What Asha is busy with: 2 a talk, 15 a heart machine, 0 nothing. */
const BUSY = 0xcc92;
const TALK = 2;
const MACHINE = 15;
/** Which full screen was opened last; it stays after the screen is gone. */
const SCREEN = 0xde0d;
const SHOP_SCREEN = 10;
/** The place in the trader's script (just past its "open the stands" command), and the stands: object, price. */
const SCRIPT = 0xdaf4;
const STANDS = 0xdaf8;
const ARROW = 0xdb04;
/** The machine Asha stands at, the record of its jars, and the hand's place (0, 2 or 4). */
const AT = 0xda72;
const RECORDS = 0xbb76;
const JARS = 0xddd8;
const HAND = 0xdddc;

export interface Sword {
  stroke: number;
  special: number;
  /** Every how many strokes the special one comes; 0 never. */
  every: number;
}
export interface Shield {
  /** The kinds of attack it stops, as the game's bits. */
  stops: number;
  every: number;
}
export interface Gear {
  swords: Sword[];
  shields: Shield[];
  armours: number[];
}

export function gear(rom: Uint8Array | null | undefined): Gear | null {
  if (!rom || rom.length < 0x30000) return null;
  const eight = <T>(of: (i: number) => T) => Array.from({ length: 8 }, (_, i) => of(i));
  return {
    swords: eight((i) => ({ stroke: rom[STROKE + i]!, special: rom[SPECIAL + i]!, every: rom[SPECIAL_EVERY + i]! })),
    shields: eight((i) => ({ stops: rom[STOPS + i]!, every: rom[FENDS_EVERY + i]! })),
    armours: eight((i) => rom[RED_HEARTS + i]!),
  };
}

/** What a comparison needs to know of Asha. */
export interface Worn {
  sword: number;
  shield: number;
  armour: number;
  /** Foes beaten with this sword, up to a hundred. */
  foes: number;
  hearts: number;
  blue: number;
  medicine: boolean;
  /** Her Pepelogoo can give her medicine. */
  nurse: boolean;
  /** Pieces she has had, one bit each: swords, shields, armour. */
  owned: number[];
  gold: number;
}
const wornNow = (ram: Uint8Array): Worn => ({
  sword: ram[0xde24]!,
  shield: ram[0xde25]!,
  armour: ram[0xde26]!,
  foes: ram[0xde29]!,
  hearts: u16(ram, 0xda76),
  blue: u16(ram, 0xda7a),
  medicine: !!ram[0xdaa8],
  nurse: canNurse(ram),
  owned: [ram[0xde16]!, ram[0xde17]!, ram[0xde18]!],
  gold: u32(ram, 0xda7e),
});
const isWorn = (w: Worn, item: number) => item === w.sword || item === w.shield || item === w.armour || (item === MEDICINE && w.medicine);

export interface Mw4Compare extends CompareTable {
  /** buy: a piece on offer. worn: hers already. look: all the stands. jar: a heart machine. */
  kind: "buy" | "worn" | "look" | "jar";
  /** The change in a few words, for the small box and the list of all stands. */
  brief: { text: string; dir: number }[];
  place?: ListPlace;
}

const cell = (now: string | number, after: string | number, dir: number): CompareCell => ({ now: String(now), after: String(after), dir });
const number = (label: string, now: number, after: number): CompareRow => ({ label, cells: [cell(now, after, Math.sign(after - now))] });
const list = (words: string[], last = "and") =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
const ordinal = (n: number) => `${n}${n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const hearts = (n: number) => `${n} ${n === 1 ? "heart" : "hearts"}`;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Every how many times: in words, and how much that is worth. */
const often = (n: number) => (n ? `every ${ordinal(n)}` : "never");
const worth = (n: number) => (n ? 1 / n : 0);

type Answer = Pick<Mw4Compare, "rows" | "verdict" | "tone" | "notes" | "brief">;

/** Fifteen strokes hold a whole number of threes and of fives. */
const ROUND = 15;
function strokes(s: Sword, foes: number) {
  const every = s.every && foes >= FOES ? FULL_EVERY : s.every;
  const special = every ? ROUND / every : 0;
  return { ...s, every, specials: special, total: (ROUND - special) * s.stroke + special * s.special };
}

function swordAnswer(g: Gear, w: Worn, item: number, old: string): Answer {
  const now = strokes(g.swords[w.sword]!, w.foes);
  const after = strokes(g.swords[item]!, 0);
  const special = (s: typeof now) => (s.every ? s.special : 0);
  const share = Math.round((Math.abs(after.total - now.total) / now.total) * 100);
  const tone = Math.sign(after.total - now.total);
  // Two places after the point at most: a reader who works out the share from 1.33 and 2 finds the same.
  const average = (s: typeof now) => String(Math.round((s.total / ROUND) * 100) / 100);
  const uneven = `${ordinal(after.every)} stroke does ${after.special}, the others only ${after.stroke}`;
  const times = after.total / now.total;
  const amount =
    times >= 3
      ? `${Math.round(times * 10) / 10} times the harm`
      : times === 2
        ? "Twice the harm"
        : tone
          ? `${share}% ${tone > 0 ? "more" : "less"} harm`
          : "The same harm";
  let verdict: string;
  if (after.stroke < now.stroke && tone >= 0)
    verdict = `${amount} in all, but every ${uneven}: foes that fell at one blow may take several.`;
  else if (tone > 0 && after.stroke === now.stroke)
    verdict = `${amount}: strokes as before, but every ${ordinal(after.every)} does ${after.special} instead of ${after.stroke}.`;
  else if (tone > 0) verdict = `${amount}: tougher foes fall in fewer strokes.`;
  else if (tone < 0) verdict = `${amount}: tougher foes take more strokes to fell.`;
  else verdict = `${amount}.`;
  const notes: string[] = [];
  if (after.every) {
    notes.push(`Of ${after.every} strokes ${after.every - 1} do ${after.stroke} and one does ${after.special}. Misses count too.`);
    notes.push(`After ${FOES} foes: every ${ordinal(FULL_EVERY)} stroke is special.`);
  }
  if (now.every && w.foes) notes.push(`The ${w.foes} foes beaten with ${old} no longer count.`);
  return {
    rows: [
      number("Harm of a stroke", now.stroke, after.stroke),
      {
        label: "Special stroke",
        cells: [cell(special(now) || "none", special(after) || "none", Math.sign(special(after) - special(now)))],
      },
      { label: "It comes", cells: [cell(often(now.every), often(after.every), Math.sign(worth(after.every) - worth(now.every)))] },
      { label: "Average stroke", cells: [cell(average(now), average(after), tone)] },
    ],
    verdict,
    tone,
    notes,
    brief: [
      { text: amount[0]!.toLowerCase() + amount.slice(1), dir: tone },
      ...(after.stroke < now.stroke && tone >= 0 ? [{ text: "most strokes weaker", dir: -1 }] : []),
    ],
  };
}

/** The kinds of attack a shield can stop, by the game's bits; where the three elements were met. */
const KINDS = [
  { bit: 0x02, label: "Ordinary", word: "ordinary", met: "" },
  { bit: 0x04, label: "Fire", word: "fire", met: "from Altar Road on" },
  { bit: 0x08, label: "Thunder", word: "thunder", met: "at the Stream Sanctuary and the Sky Castle" },
  { bit: 0x10, label: "Ice", word: "ice", met: "in the Ice Pyramid" },
];
function shieldAnswer(g: Gear, w: Worn, item: number): Answer {
  const every = (s: Shield, bit: number) => (s.stops & bit ? s.every : 0);
  const kinds = KINDS.map((k) => {
    const now = every(g.shields[w.shield - 8]!, k.bit);
    const after = every(g.shields[item - 8]!, k.bit);
    return { ...k, now, after, dir: Math.sign(worth(after) - worth(now)) };
  });
  const up = kinds.filter((k) => k.dir > 0);
  const down = kinds.filter((k) => k.dir < 0);
  const words = (of: typeof kinds, last?: string) =>
    list(
      of.map((k) => k.word),
      last,
    );
  const lost = down.filter((k) => !k.after);
  const slower = down.filter((k) => k.after);
  const drawback = [
    ...(lost.length ? [`${words(lost)} attacks then always cost a heart`] : []),
    ...(slower.length ? [`of ${words(slower)} attacks only every ${ordinal(slower[0]!.after)}, not every ${ordinal(slower[0]!.now)}`] : []),
  ].join("; ");
  const gain = up.length ? `every ${ordinal(up[0]!.after)} ${words(up, "or")} attack costs no heart` : "";
  const tone = up.length && down.length ? 0 : up.length ? 1 : down.length ? -1 : 0;
  const met = up.filter((k) => k.met);
  return {
    rows: kinds.map((k) => ({ label: k.label, cells: [cell(often(k.now), often(k.after), k.dir)] })),
    verdict: capital(gain && drawback ? `${gain}. But ${drawback}.` : `${gain || drawback || "it stops the same"}.`),
    tone,
    notes: [
      `The shield does this by itself, but not while she strikes or holds it up (Down).${
        kinds[0]!.now || kinds[0]!.after ? " Ordinary: no fire, thunder or ice." : ""
      }`,
      ...(met.length ? [`${capital(met.map((k, i) => `${k.word} ${i ? "" : "is met "}${k.met}`).join("; "))}.`] : []),
    ],
    brief: [
      ...(up.length ? [{ text: `stops ${words(up)}`, dir: 1 }] : []),
      ...(lost.length
        ? [{ text: `not ${words(lost)}`, dir: -1 }]
        : slower.length
          ? [{ text: `${words(slower)} less often`, dir: -1 }]
          : []),
    ],
  };
}

function armourAnswer(g: Gear, w: Worn, item: number): Answer {
  const now = g.armours[w.armour - 16]! + w.blue;
  const after = g.armours[item - 16]! + w.blue;
  const left = Math.min(w.hearts, after);
  const more = after - now;
  const lost = w.hearts - left;
  return {
    rows: [number("Room for hearts", now, after), number("Hearts she has", w.hearts, left)],
    verdict:
      more > 0
        ? `Room for ${more} more: once filled, she takes ${more} more hits before she falls.`
        : more < 0
          ? `Room for ${-more} fewer: she falls ${-more === 1 ? "a hit" : `${-more} hits`} sooner${lost ? `, and ${hearts(lost)} ${lost === 1 ? "goes" : "go"} at once` : ""}.`
          : "Room for as many hearts as before.",
    tone: Math.sign(more),
    notes: more > 0 ? ["The new places come empty: hearts found, or a heart machine, fill them."] : [],
    brief: [{ text: `room for ${now} to ${after}`, dir: Math.sign(more) }],
  };
}

/** What having this piece instead of the one she has on would change; null when she has it on. */
export function offer(rom: Uint8Array | null | undefined, w: Worn, item: number, price: number): Mw4Compare | null {
  const g = gear(rom);
  if (!g || isWorn(w, item) || (item >= 24 && item !== MEDICINE)) return null;
  const medicine = item === MEDICINE;
  const old = item < 8 ? w.sword : item < 16 ? w.shield : w.armour;
  const oldName = itemName(rom, old);
  const room = g.armours[w.armour - 16]! + w.blue;
  const answer: Answer = medicine
    ? {
        rows: [{ label: "Medicine", cells: [cell("none", "1", w.nurse ? 1 : 0)] }],
        verdict: w.nurse
          ? `When her last heart goes, Pepelogoo gives it to her: she gets up once, with all ${hearts(room)}.`
          : "No use just now: Pepelogoo gives it to her, and cannot at the moment.",
        tone: w.nurse ? 1 : 0,
        notes: ["Only one is carried at a time."],
        brief: [w.nurse ? { text: "gets her up once", dir: 1 } : { text: "no use just now", dir: 0 }],
      }
    : item < 8
      ? swordAnswer(g, w, item, oldName)
      : item < 16
        ? shieldAnswer(g, w, item)
        : armourAnswer(g, w, item);
  const notes = [...answer.notes];
  if (!medicine) {
    // A piece given up is not lost for good: any trader who still has it asks 100 gold, as for this one.
    const before = w.owned[item >> 3]! & (1 << (item & 7));
    notes.push(before ? `It was hers before: only ${price} gold.` : `${oldName} is given up. Back from a trader: 100 gold.`);
  }
  const short = price > w.gold;
  return {
    kind: "buy",
    title: itemName(rom, item),
    sub: medicine ? "" : `in place of ${oldName}`,
    price: `${price} gold`,
    purse: short ? `${price - w.gold} short` : `${w.gold - price} left`,
    short,
    layout: "one",
    heads: ["Now", "After"],
    ...answer,
    notes,
  };
}

const plain = { price: "", purse: "", short: false, layout: "one" as const, heads: [], rows: [], tone: 0, notes: [], brief: [] };

/**
 * The stands down to the arrow under them, for the one-screen box. Over the picture it goes to the free
 * bottom left corner, left of Exit, wherever the arrow is: every other place there says something.
 */
const STANDS_PLACE = { row: { x: 0, y: 80, width: 256, height: 94 }, list: { x: 0, y: 80, width: 256, height: 144 } };

/** The trader's stands while they are on the screen. */
function standsView(ram: Uint8Array, rom: Uint8Array): Mw4Compare | null {
  if (ram[BUSY] !== TALK || ram[SCREEN] !== SHOP_SCREEN) return null;
  // The script waits at its own command while the stands are open; bought or left, it goes on. With
  // every piece hers it never opened them, and only the stands themselves say so.
  const script = u32(ram, SCRIPT);
  if (script < 2 || script + 3 > rom.length || rom[script - 2] !== 0xbf || rom[script - 1] !== 0x1b) return null;
  const open = (i: number) => u16(ram, STANDS + 4 * i) < 0x8000;
  if (![0, 1, 2].some(open)) return null;
  const w = wornNow(ram);
  const at = u16(ram, ARROW);
  const item = at < 3 ? rom[script + at]! : NOTHING;
  if (item !== NOTHING) {
    const price = u16(ram, STANDS + 4 * at + 2);
    const v = open(at) ? offer(rom, w, item, price) : null;
    if (v) return { ...v, place: STANDS_PLACE };
    return {
      ...plain,
      kind: "worn",
      title: itemName(rom, item),
      sub: "",
      verdict: open(at) ? "Bought: it is hers now." : "Hers already: the stand is empty.",
    };
  }
  // The arrow at Exit, or at a stand without a piece: all of them at once.
  const rows = [0, 1, 2].flatMap((i): CompareRow[] => {
    const v = open(i) ? offer(rom, w, rom[script + i]!, u16(ram, STANDS + 4 * i + 2)) : null;
    if (!v) return [];
    const text = v.brief.map((b) => b.text).join(", ");
    return [{ label: v.title, what: v.short ? `${v.price}, ${v.purse}` : v.price, cells: [cell("", text || "no change", v.tone)] }];
  });
  if (!rows.length) return null;
  return {
    ...plain,
    kind: "look",
    title: "On the stands",
    sub: "",
    purse: `${w.gold} gold`,
    rows,
    verdict: "Put the arrow at a piece for all it changes.",
  };
}

/** A heart machine's jars while it is on the screen. */
function machineView(ram: Uint8Array, rom: Uint8Array): Mw4Compare | null {
  if (ram[BUSY] !== MACHINE) return null;
  const jars = u32(ram, JARS);
  // On the way to a machine the last one's record is still there: it must be the one she stands at.
  if (!jars || jars + 12 > rom.length || jars !== u32(ram, RECORDS + u16(ram, AT))) return null;
  const at = u16(ram, HAND) >> 1;
  if (at > 2) return null;
  const w = wornNow(ram);
  const all = [0, 1, 2].map((i) => {
    const r = jars + 4 * i;
    const flag = u16(rom, r);
    const sold = rom[r + 2]! > 2 || rom[r + 3]! > 2 || (flag < 0x400 && hasFlag(ram, flag));
    return { sold, hearts: rom[JAR_HEARTS + rom[r + 2]!]!, gold: u16(rom, JAR_GOLD + 2 * rom[r + 3]!) };
  });
  const jar = all[at]!;
  const room = u16(ram, 0xda74);
  if (jar.sold) return { ...plain, kind: "jar", title: "Empty jar", sub: "Heart machine", verdict: "This jar is sold." };
  const after = Math.min(room, w.hearts + jar.hearts);
  const gain = after - w.hearts;
  const wasted = jar.hearts - gain;
  const short = jar.gold > w.gold;
  const same = all.filter((j) => !j.sold && j.gold < jar.gold && Math.min(room, w.hearts + j.hearts) === after);
  const cheaper = same.sort((a, b) => a.gold - b.gold)[0];
  const verdict = !gain
    ? "Her hearts are full: the machine takes no gold now."
    : cheaper
      ? `The jar at ${cheaper.gold} gold does the same for her.`
      : wasted
        ? `It fills her: ${hearts(gain)} of the ${jar.hearts} count.`
        : `All ${jar.hearts} count: ${gain} more ${gain === 1 ? "hit" : "hits"} before she falls.`;
  return {
    ...plain,
    kind: "jar",
    title: hearts(jar.hearts),
    sub: "Heart machine",
    price: `${jar.gold} gold`,
    purse: short ? `${jar.gold - w.gold} short` : `${w.gold - jar.gold} left`,
    short,
    heads: ["Now", "After"],
    rows: [
      number("Hearts", w.hearts, after),
      { label: "Hearts wasted", cells: [cell("", wasted, 0)] },
      ...(gain ? [{ label: "Gold a heart", cells: [cell("", Math.round(jar.gold / gain), 0)] }] : []),
    ],
    verdict,
    tone: gain && !cheaper ? 1 : 0,
    notes: [`She has room for ${hearts(room)}.`],
    // One short line: on a 4:3 screen the box has only the machine's foot to stand on.
    brief: [
      { text: !gain ? "full already" : cheaper ? `${cheaper.gold} gold does the same` : `${gain} more`, dir: gain && !cheaper ? 1 : 0 },
    ],
    place: { row: { x: 24 + 80 * at, y: 48, width: 64, height: 160 }, list: { x: 0, y: 48, width: 256, height: 176 } },
  };
}

/** The choice on the console's screen, or null when there is none. */
export function compareView(ram: Uint8Array, rom: Uint8Array | null | undefined): Mw4Compare | null {
  if (!rom || !gear(rom) || ram.length < 0x10000 || !(ram[0x9f1a]! & 0xc0)) return null;
  return standsView(ram, rom) ?? machineView(ram, rom);
}
