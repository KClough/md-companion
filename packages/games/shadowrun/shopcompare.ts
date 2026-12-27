// Shadowrun's counters: what buying the item under the cursor would change, as a table of now and after and
// one plain answer. Pure: work RAM and the ROM in, words and figures out. Nothing here is a guess: each
// figure is read where the shop's own code reads it (addresses below, all found from that code), and what
// the cartridge does not settle is left out: the chance to hit, the damage to a named enemy, and what a
// laser sight, smartgun or gas vent is worth (the fight code looks those up at the gun's number instead of
// its place in the bag, $556FC and $5570E).
//
//   $FFF0B6 the shop, $FFF0B7 its kind, $FFF0B8 the list, $FFF0D0 the row, $FFF0D1 1 inside a list,
//   $FFF0BE the price asked (Negotiation and favours already off), $FFF0C2 the gun chosen for fittings,
//   $FFFC04 the character buying (C changes them), $FFFBFE the party's nuyen.
//   Characters (record +): $4F spare clips, $56/$57 the hand (place in the bag, item), $66 the bag, 8
//   places, $6E each place's uses or fittings, $76 armour worn, $77 Body, $79 Strength, $7E and $8E Essence
//   (whole, tenths), $7F Magic, $81 to $84 Firearms, Pistols, SMGs and Shotguns, $90 implants (a word),
//   $9B under 2 for a caster, $A0 the number of their spell list.
//   The deck: $FFFBBE MPCP, hardening, memory and storage (words), load speed, response, the four ratings;
//   $FFFBCB its number ($FF the first), $FFFBCC the twelve programs' ratings, $FFFBDE five files' sizes.

import { u16, u32 } from "../shared/bytes.ts";
import { NUYEN, PARTY_RECORDS, RECORD, RECORD_BYTES, readRunnerName } from "./panels.ts";
import {
  CYBER_NAMES,
  DECKS,
  DECK_NAMES,
  GUN_CLIP,
  GUN_LISTS,
  ITEMS,
  ITEM_BYTES,
  MAGIC_FOCI,
  MAGIC_ITEMS,
  MAGIC_SPELLS,
  PROGRAMS,
  PROGRAM_NAMES,
  SPELL_FIRST,
  itemName,
  parts,
} from "./shops.ts";

/** "good" and "bad" are for the buyer; "plain" is a figure that only changes, or stays. */
export type Tone = "good" | "bad" | "plain";
export interface OfferRow {
  label: string;
  now: string;
  after: string;
  tone: Tone;
  /** The change in a word ("better", "slower", "same"), so that colour is never the only sign. */
  word: string;
}
export interface Offer {
  /** The item's name in the shop's catalogue, "" where the catalogue has none (a deck upgrade, a fitting). */
  item: string;
  name: string;
  /** Who it is for, "" when it is for the deck. */
  buyer: string;
  /** The price the counter asks, or null when it asks none (it refuses the item). */
  price: number | null;
  held: number;
  heads: [string, string];
  rows: OfferRow[];
  answer: string;
  why: string;
  tone: Tone;
}

const BAG = 0x66;
const USES = 0x6e;
const PLACES = 8;
const DECK = 0xfbbe;
const FITTINGS = 0x1aae07;
const FITTING_BYTES = 22;
const POWER_WORDS = 0xd1f5e;
const ESSENCE_COST = 0x1aa8a0;
const PROGRAM_SIZE = 0xe2df2;
const UPGRADE_NAMES = 0x1ab2d6;
const UPGRADE_PRICES = 0x1ac8e0;
const RATING_NAMES = 0x1ab346;
const DECK_MPCP = 0x1ab190;
const SPELL_LISTS = 0xf9fa;
const SPELL_LIST_BYTES = 0x22;
const MOST_CLIPS = 20;
const MOST_LEVEL = 6;
const MOST_RATING = 8;
/** The fourteen spell foci (items 24 to 37) stand in the order of the fourteen spells. */
const FOCUS_FIRST = 24;
const FOCUS_LAST = 37;
const FETISH = 19;
const PASSKEY = 20;

const yen = (n: number) => "¥" + n.toLocaleString("en-US");
const words = (rom: Uint8Array, at: number, bytes: number) => (parts(rom, at, bytes) ?? []).filter(Boolean).join(" ");
/** "Warhawk" of "Warhawk (heavy pistol)". */
const short = (name: string) => name.replace(/ \(.*/, "");

/** A row whose `better` says which way is good for the buyer: 1 up, -1 down. */
function row(
  label: string,
  now: number,
  after: number,
  better: 1 | -1,
  unit = "",
  said: [better: string, worse: string] = ["better", "worse"],
): OfferRow {
  const gain = Math.sign(after - now) * better;
  return {
    label,
    now: now + unit,
    after: after + unit,
    tone: gain > 0 ? "good" : gain < 0 ? "bad" : "plain",
    word: gain > 0 ? said[0] : gain < 0 ? said[1] : "same",
  };
}
const change = (label: string, now: string, after: string, tone: Tone, word: string): OfferRow => ({ label, now, after, tone, word });
/** A figure that is neither good nor bad in itself. */
const count = (label: string, now: number, after: number, unit = ""): OfferRow =>
  change(label, now + unit, after + unit, "plain", after > now ? "more" : after < now ? "less" : "same");

interface Facts {
  rom: Uint8Array;
  ram: Uint8Array;
  shop: number;
  list: number;
  row: number;
  /** The buyer's record. */
  who: number;
  buyer: string;
  held: number;
  quote: number;
}
type Said = Pick<Offer, "name" | "rows" | "answer" | "why" | "tone"> & Partial<Pick<Offer, "item" | "buyer" | "price" | "heads">>;

const bag = (f: Facts) => [...f.ram.subarray(f.who + BAG, f.who + BAG + PLACES)];
const caster = (f: Facts) => f.ram[f.who + 0x9b] < 2;
const FULL = { answer: "The bag is full", why: "Its 8 places are taken, so the shop will not sell this.", tone: "bad" } as const;
/** "3 of 8 places free" as the bag is now, before the purchase takes one. */
function room(f: Facts): string {
  const free = bag(f).filter((x) => !x).length;
  return `It goes into the bag, ${free} of ${PLACES} places free.`;
}

/** $12C74: the better of Firearms and the gun's own skill is the one used. */
function gun(f: Facts, id: number) {
  const at = ITEMS + (id - 1) * ITEM_BYTES;
  const own = id < 8 ? 2 : id < 11 ? 3 : 4;
  const [fire, special] = [f.ram[f.who + 0x81], f.ram[f.who + 0x80 + own]];
  const power = f.rom[at + 0x26];
  return {
    name: itemName(f.rom, id - 1),
    clip: f.rom[at + 0x24],
    damage: f.rom[at + 0x25],
    power,
    powerWord: words(f.rom, POWER_WORDS + (power - 1) * 12, 12),
    skill: Math.max(fire, special),
    skillName: special > fire ? ["Pistols", "SMGs", "Shotguns"][own - 2] : "Firearms",
  };
}
const isGun = (id: number) => id >= 1 && id <= 12;
const DAMAGE = ["Light", "Medium", "High"];

/** The names of a gun's fittings, by the bits of its place in the bag. */
const fittings = (f: Facts, bits: number) =>
  [0, 1, 2, 3, 4, 5]
    .filter((b) => bits & (1 << b))
    .map((b) => words(f.rom, FITTINGS + b * FITTING_BYTES, FITTING_BYTES))
    .join(", ") || "nothing";

/** `fitted` is what the shop sells the gun with, from its list ($57A36): nothing, but for the Crime Mall's HK227-S. */
function gunOffer(f: Facts, id: number, fitted: number): Said {
  const items = bag(f);
  const hand = f.ram[f.who + 0x56];
  // The gun in hand; with a spell, a blade or nothing readied, the first gun in the bag.
  const inHand = hand < PLACES && isGun(f.ram[f.who + 0x57]);
  const place = inHand ? hand : items.findIndex(isGun);
  const b = gun(f, id);
  const name = b.name;
  if (place < 0) {
    const none = (label: string, after: string | number) => change(label, "none", String(after), "good", "new");
    return {
      name,
      heads: ["Now", "New: " + short(name)],
      rows: [
        none("Damage", DAMAGE[b.damage]),
        none("Power", b.powerWord),
        none("Rounds a clip", b.clip),
        none("Skill used", `${b.skillName} ${b.skill}`),
        ...(fitted ? [change("Fitted", "nothing", fittings(f, fitted), "plain", "new")] : []),
      ],
      ...(items.includes(0) ? { answer: "The first gun in the bag", why: room(f), tone: "good" } : FULL),
    };
  }
  const held = inHand ? f.ram[f.who + 0x57] : items[place];
  const a = gun(f, held);
  const mine = short(a.name);
  const skill = row("Skill used", a.skill, b.skill, 1);
  const rows = [
    { ...row("Damage", a.damage, b.damage, 1), now: DAMAGE[a.damage], after: DAMAGE[b.damage] },
    { ...row("Power", a.power, b.power, 1), now: a.powerWord, after: b.powerWord },
    row("Rounds a clip", a.clip, b.clip, 1),
    { ...skill, now: `${a.skillName} ${a.skill}`, after: `${b.skillName} ${b.skill}` },
  ];
  const fits = f.ram[f.who + USES + place];
  if (fitted) rows.push(change("Fitted", fittings(f, fits), fittings(f, fitted), "plain", "new"));
  const heads: [string, string] = [(inHand ? "In hand: " : "In the bag: ") + mine, "New: " + short(name)];
  if (!items.includes(0)) return { name, heads, rows, ...FULL };
  const [damage, power] = [Math.sign(b.damage - a.damage), Math.sign(b.power - a.power)];
  const hits =
    damage * power < 0
      ? damage > 0
        ? "More damage, less power"
        : "Less damage, more power"
      : damage + power > 0
        ? "Hits harder"
        : damage + power < 0
          ? "Hits softer"
          : "Hits the same";
  const rounds =
    b.clip === a.clip
      ? "same rounds"
      : b.clip * 2 === a.clip
        ? "half the rounds"
        : b.clip === a.clip * 2
          ? "twice the rounds"
          : b.clip > a.clip
            ? "more rounds"
            : "fewer rounds";
  const sum = damage + power + Math.sign(b.clip - a.clip);
  // Bit 1 a silencer, bit 2 the SMGs' suppressor: no gun is sold with either.
  const quiet = fits & 6;
  const answer = held === id ? "The same gun again" : items.includes(id) ? "One of these is in the bag already" : `${hits}, ${rounds}`;
  return {
    name,
    heads,
    rows,
    answer,
    why: `${room(f)} ${quiet ? `It comes without the ${mine}'s ${quiet & 2 ? "silencer" : "suppressor"}.` : inHand ? `The ${mine} stays in hand.` : ""}`.trim(),
    tone: held === id || items.includes(id) ? "plain" : sum > 0 ? "good" : sum < 0 ? "bad" : "plain",
  };
}

/** Armour: +$25 comes off a gunshot ($55E92), +$26 off a blade, a fist or a grenade ($55EB4). */
function armourOffer(f: Facts, id: number): Said {
  const name = itemName(f.rom, id - 1);
  const worn = f.ram[f.who + 0x76] ? f.ram[f.who + 0x76] + 43 : 0;
  const stops = (n: number, field: number) => (n ? f.rom[ITEMS + (n - 1) * ITEM_BYTES + field] : 0);
  const rows = [row("Against guns", stops(worn, 0x25), stops(id, 0x25), 1), row("Against blades", stops(worn, 0x26), stops(id, 0x26), 1)];
  const mine = worn ? itemName(f.rom, worn - 1) : "";
  const heads: [string, string] = [mine ? "Worn: " + mine : "No armour worn", "New: " + name];
  if (!bag(f).includes(0)) return { name, heads, rows, ...FULL };
  const ways = rows.map((r) => r.tone);
  const answer =
    worn === id
      ? "The same armour again"
      : bag(f).includes(id)
        ? "One of these is in the bag already"
        : ways.includes("good") && ways.includes("bad")
          ? `Better against ${ways[0] === "good" ? "guns, worse against blades" : "blades, worse against guns"}`
          : ways.includes("good")
            ? "Stops more"
            : ways.includes("bad")
              ? "Stops less"
              : "Stops the same";
  return {
    name,
    heads,
    rows,
    answer,
    why: `${room(f)} Put it on there to wear it.`,
    tone: answer.startsWith("Stops less")
      ? "bad"
      : ways.includes("good") && answer !== "One of these is in the bag already"
        ? "good"
        : "plain",
  };
}

/**
 * The place in the bag the game finds an item in, or -1. It takes one and looks no further: the first talisman
 * ($55E70) or spell lock ($55EE6), the last passkey ($21640), the last focus ($104F8) or fetish ($1042C)
 * of the first seven places.
 */
function foundAt(items: number[], id: number): number {
  const seven = id === FETISH || (id > FOCUS_FIRST && id <= FOCUS_LAST + 1);
  return seven ? items.slice(0, PLACES - 1).lastIndexOf(id) : id === PASSKEY ? items.lastIndexOf(id) : items.indexOf(id);
}
/** The bag as the purchase leaves it: the new thing goes into the first free place. */
const withNew = (items: number[], id: number) => items.map((x, i) => (i === items.indexOf(0) ? id : x));
const LAST_PLACE = {
  answer: "Does nothing in the bag's last place",
  why: "The one free place is the 8th, and the game looks for these in the first 7 only.",
  tone: "bad",
} as const;

/** Things counted by use: grenades, medkits, patches, fetishes. A purchase always takes a place of its own. */
function usesOffer(f: Facts, id: number, uses: number): Said {
  const name = itemName(f.rom, id - 1);
  const items = bag(f);
  const had = items.reduce((sum, x, i) => sum + (x === id ? f.ram[f.who + USES + i] : 0), 0);
  const free = items.filter((x) => !x).length;
  const grenade = id >= 13 && id <= 15;
  return {
    name,
    rows: [
      { ...row(grenade ? "Grenades like it" : "Uses carried", had, had + uses, 1), word: "more" },
      count("Bag places free", free, free - (free ? 1 : 0)),
    ],
    ...(free && foundAt(withNew(items, id), id) < 0
      ? LAST_PLACE
      : free
        ? {
            answer: `${uses} ${had ? "more " : ""}${grenade ? "grenades" : "uses"}`,
            why: `${had ? "It takes a new place, not the old one's." : "It takes one place in the bag."} ${free} of ${PLACES} are free.`,
            tone: "good" as const,
          }
        : FULL),
  };
}

/** Things with a rating (passkeys, talismans, spell locks, foci) or with nothing to count (the electronic kit). */
function ratedOffer(f: Facts, id: number, rating: number): Said {
  const item = itemName(f.rom, id - 1);
  const items = bag(f);
  const has = items.includes(id);
  const free = items.filter((x) => !x).length;
  const place = items.indexOf(0);
  // What the game finds now, and what it would find with the new one in its place.
  const [old, found] = [foundAt(items, id), foundAt(withNew(items, id), id)];
  const now = old < 0 ? 0 : f.ram[f.who + USES + old];
  const used = !free || found === place ? rating : now;
  const rows = [
    rating
      ? { ...row("Rating in use", now, used, 1), now: now ? String(now) : "none", after: used ? String(used) : "none" }
      : change("Carried", has ? "yes" : "no", "yes", has ? "plain" : "good", has ? "same" : "new"),
    count("Bag places free", free, free - (free ? 1 : 0)),
  ];
  const said = { name: rating ? `${item}, rating ${rating}` : item, item, rows };
  if (!free) return { ...said, ...FULL };
  const spell = id - 1 >= FOCUS_FIRST && id - 1 <= FOCUS_LAST ? id - 1 - FOCUS_FIRST : -1;
  if (spell >= 0 && caster(f) && !spellLevel(f, spell)) {
    const known = itemName(f.rom, SPELL_FIRST + spell);
    return {
      ...said,
      answer: "For a spell not known yet",
      why: `${f.buyer} does not know ${known}, the one spell this focus is for.`,
      tone: "bad",
    };
  }
  if (spell >= 0 && place === PLACES - 1) return { ...said, ...LAST_PLACE };
  // A door tries one passkey: that of the first in the party to carry any ($21628).
  for (let who = RECORD; id === PASSKEY && who < f.who; who += RECORD_BYTES)
    if (f.ram[who + 0x10] & 1 && f.ram.subarray(who + BAG, who + BAG + PLACES).includes(id)) {
      const first = readRunnerName(f.ram, who);
      return {
        ...said,
        rows: rows.slice(1),
        answer: `Doors only try ${first}'s passkey`,
        why: `The game tries the passkey of the first in the party who has one. ${f.buyer}'s does nothing while ${first} has one.`,
        tone: "bad",
      };
    }
  if (!has) return { ...said, answer: `The first one for ${f.buyer}`, why: room(f), tone: "good" };
  const order = id === 39 || id === 40 ? "first" : "last";
  if (found !== place && rating > now)
    return {
      ...said,
      answer: "Does nothing until the old one is gone",
      why: `The game uses only the ${order} ${item} in the bag, now the rating ${now}.`,
      tone: "bad",
    };
  if (rating > now) return { ...said, answer: `A higher rating: ${rating}, not ${now}`, why: room(f), tone: "good" };
  if (rating && rating < now && found === place)
    return {
      ...said,
      answer: "Weaker, and used instead of the old one",
      why: `The game uses only the ${order} ${item} in the bag, and this would be it.`,
      tone: "bad",
    };
  return { ...said, answer: "No better than the one carried", why: room(f), tone: "bad" };
}

function clipOffer(f: Facts): Said {
  const now = f.ram[f.who + 0x4f];
  const full = now >= MOST_CLIPS;
  return {
    name: "Gun clip",
    item: "Gun clips",
    rows: [{ ...row("Spare clips", now, full ? now : now + 1, 1), word: full ? "same" : "more" }],
    answer: full ? "No room for another clip" : "One more clip",
    why: `${f.buyer} can carry ${MOST_CLIPS}. Clips take no place in the bag.`,
    tone: full ? "bad" : "good",
  };
}

/** Bits of a gun's fittings, by their row at the counter ($57026). */
function fittingOffer(f: Facts): Said | null {
  const place = f.ram[0xf0c2];
  if (f.row > 5 || place >= PLACES) return null;
  const id = f.ram[f.who + BAG + place];
  if (id < 1 || id > 10) return null;
  const name = words(f.rom, FITTINGS + f.row * FITTING_BYTES, FITTING_BYTES);
  const fits = f.ram[f.who + USES + place];
  const mine = short(itemName(f.rom, id - 1));
  const pistol = id < 8;
  const has = !!(fits & (1 << f.row));
  const wrong = pistol ? f.row === 2 || f.row > 3 : f.row === 1;
  const smart = f.row === 3 && !!(fits & 1);
  const refused = has || wrong || smart;
  const rows = [
    change(
      name,
      has ? "fitted" : "not fitted",
      refused ? (has ? "fitted" : "not fitted") : "fitted",
      refused ? "plain" : "good",
      refused ? "same" : "new",
    ),
  ];
  const laser = f.row === 0 && !refused && !!(fits & 8);
  if (laser) rows.push(change("Laser Sight", "fitted", "taken off", "bad", "lost"));
  return {
    name: `${name} for the ${mine}`,
    item: "",
    rows,
    answer: has
      ? `The ${mine} has one already`
      : wrong
        ? pistol
          ? "Not for pistols"
          : "SMGs take the suppressor"
        : smart
          ? "Not with a smartgun system"
          : f.row === 1 || f.row === 2
            ? "Shots indoors raise no alarm"
            : laser
              ? "Takes the laser sight's place"
              : `Fits the ${mine}`,
    why: refused ? "The shop will not fit it." : `It stays on this ${mine} only.`,
    tone: refused ? "bad" : laser ? "plain" : "good",
  };
}

/** The buyer's level in spell `n` (0 when not known): a count less one, then pairs of spell and level ($57D7E). */
function spellLevel(f: Facts, n: number): number {
  const at = SPELL_LISTS + u16(f.ram, f.who + 0xa0) * SPELL_LIST_BYTES;
  const last = u16(f.ram, at);
  for (let i = 0; i <= last && i < 16; i++) if (f.ram[at + 2 + 2 * i] === n) return f.ram[at + 3 + 2 * i];
  return 0;
}

function spellOffer(f: Facts): Said | null {
  const at = MAGIC_SPELLS + (f.shop - 3) * 32 + f.row * 4;
  const n = f.rom[at];
  if (f.row > 7 || n & 0x80) return null;
  const name = itemName(f.rom, SPELL_FIRST + n);
  if (!caster(f)) return untrained(f, name);
  const magic = f.ram[f.who + 0x7f];
  const level = spellLevel(f, n);
  const most = Math.min(magic, MOST_LEVEL);
  if (level && level >= most) {
    // The shop shows no price here, but A still takes the last one it showed and adds a level; only level 6 stops it ($56EE8).
    const taken = level < MOST_LEVEL && f.quote <= f.held;
    return {
      name,
      price: null,
      rows: [count("Level", level, level)],
      answer:
        level >= MOST_LEVEL
          ? `At the highest level, ${level}`
          : taken
            ? `No price shown, but A takes ${yen(f.quote)}`
            : "As high as it goes for now",
      why: taken
        ? "The shop asks nothing first: it takes the last price it showed and adds a level."
        : level >= MOST_LEVEL
          ? "The shop sells no more of it."
          : `The shop offers levels up to ${f.buyer}'s Magic, ${magic}.`,
      tone: "bad",
    };
  }
  return {
    name: `${name}, level ${level + 1}`,
    item: name,
    rows: [
      { ...row("Level", level, level + 1, 1), now: level ? String(level) : "none", word: level ? "better" : "new" },
      count("Levels left to buy", Math.max(1, most - level), Math.max(0, most - level - 1)),
    ],
    answer: level ? "One level higher" : "A new spell",
    why:
      magic >= MOST_LEVEL
        ? `Level ${MOST_LEVEL} is the highest.`
        : level || magic
          ? `The shop offers levels up to ${f.buyer}'s Magic, ${magic}.`
          : `The shop offers no second level while ${f.buyer}'s Magic is 0.`,
    tone: "good",
  };
}
const untrained = (f: Facts, name: string): Said => ({
  name,
  item: name,
  rows: [],
  answer: `Not for ${f.buyer}`,
  why: "The shop sells magic only to those trained in it.",
  tone: "bad",
});

function listOffer(f: Facts, list: number): Said | null {
  const at = list + f.row * 3;
  const [item, second] = [f.rom[at], f.rom[at + 1]];
  if (f.row > 7 || item & 0x80) return null;
  if (item === GUN_CLIP) return clipOffer(f);
  const id = item + 1;
  const magic = item === 18 || (item >= 22 && item <= 39);
  if (magic && !caster(f)) return untrained(f, itemName(f.rom, item));
  if (isGun(id)) return gunOffer(f, id, second);
  if (item >= 43 && item <= 49) return armourOffer(f, id);
  return item <= 18 ? usesOffer(f, id, second) : ratedOffer(f, id, second);
}

/** $571B2: the implant bit a purchase sets, by the row at the clinic; -1 when it is fitted, and at its last step. */
export function implantBit(implants: number, at: number): number {
  const next = (first: number, steps: number) => {
    for (let k = 0; k < steps; k++) if (implants & (1 << (first + k))) return k + 1 < steps ? first + k + 1 : -1;
    return first;
  };
  if (at < 5) return implants & (1 << at) || (at === 2 && implants & 8) ? -1 : at;
  return at === 5 ? next(5, 4) : at === 6 ? next(9, 3) : next(12, 3);
}
const step = (implants: number, first: number, steps: number) => {
  for (let k = 0; k < steps; k++) if (implants & (1 << (first + k))) return k + 1;
  return 0;
};

function implantOffer(f: Facts): Said | null {
  if (f.row > 7 || f.shop < 7) return null;
  const implants = u16(f.ram, f.who + 0x90);
  const name = words(f.rom, CYBER_NAMES + f.row * 24, 24);
  const bit = implantBit(implants, f.row);
  const now = f.ram[f.who + 0x7e] * 10 + f.ram[f.who + 0x8e];
  const magic = f.ram[f.who + 0x7f];
  // Spurs over razors cost a tenth less ($57376).
  const cost = bit < 0 ? 0 : f.rom[ESSENCE_COST + bit] - (bit === 3 && implants & 4 ? 1 : 0);
  const after = now - cost;
  const tenths = (n: number) => (n / 10).toFixed(1);
  const steps = f.row < 5 ? 0 : f.row === 5 ? 4 : 3;
  const first = f.row === 5 ? 5 : f.row === 6 ? 9 : 12;
  const at = steps ? step(implants, first, steps) : 0;
  if (bit < 0) {
    const spurs = f.row === 2 && !(implants & 4);
    return {
      name,
      rows: [change("Essence", tenths(now), tenths(now), "plain", "same")],
      answer: spurs ? "Spurs are fitted already" : steps ? `Already at the last step, ${at} of ${steps}` : "Already fitted",
      why: spurs ? "The clinic does not add razors to spurs." : "The clinic will not fit it again.",
      tone: "bad",
    };
  }
  const essence = { ...row("Essence", now, after, 1), now: tenths(now), after: tenths(after), word: "less" };
  if (after <= 0)
    return {
      name,
      rows: [{ ...essence, after: "none", word: "too low" }],
      answer: "Not enough Essence",
      why: `It costs ${tenths(cost)} and ${f.buyer} has ${tenths(now)}. Some has to be left.`,
      tone: "bad",
    };
  const rows = [essence];
  const magicAfter = caster(f) ? Math.floor(after / 10) : magic;
  if (caster(f))
    rows.push(row("Magic", magic, magicAfter, 1), row("Spells train to", Math.min(magic, MOST_LEVEL), Math.min(magicAfter, MOST_LEVEL), 1));
  const strength = f.ram[f.who + 0x79];
  const body = f.ram[f.who + 0x77];
  if (f.row === 0) rows.push(change("Matrix", "No jack", "Can jack in", "good", "new"));
  else if (f.row === 2 || f.row === 3)
    rows.push(
      change("Hand blades", implants & 4 ? "Razors" : "none", f.row === 2 ? "Razors" : "Spurs", "good", implants & 4 ? "better" : "new"),
    );
  else if (!steps) rows.push(change("Fitted", "no", "yes", "good", "new"));
  else {
    // Strength for a blow ($55D26) and Body against a hit ($5599A) each count the step.
    if (f.row === 5) rows.push(row("Strength of a blow", strength + at, strength + at + 1, 1));
    if (f.row === 6) rows.push(row("Body when hit", body + at, body + at + 1, 1));
    rows.push(change("Step", at ? String(at) : "none", `${at + 1} of ${steps}`, "good", at ? "better" : "new"));
  }
  const lost = magic - magicAfter;
  return {
    name,
    rows: rows.slice(0, 5),
    answer:
      lost > 0 ? `Costs ${lost} point${lost > 1 ? "s" : ""} of Magic` : `Costs ${tenths(cost)} Essence${caster(f) ? ", no Magic" : ""}`,
    why:
      lost > 0
        ? "Magic drops to the whole part of Essence. Essence is never given back."
        : `Essence is never given back.${caster(f) ? " Magic stays its whole part." : ` ${f.buyer} has no Magic to lose.`}`,
    tone: lost > 0 ? "bad" : "plain",
  };
}

const deckNow = (f: Facts) => ({
  mpcp: f.ram[DECK],
  hardening: f.ram[DECK + 1],
  memory: u16(f.ram, DECK + 2),
  storage: u16(f.ram, DECK + 4),
  load: f.ram[DECK + 6],
  response: f.ram[DECK + 7],
  /** The table's number; the first deck, which no shop sells, is $FF in the game. */
  id: f.ram[DECK + 13] === 0xff ? -1 : f.ram[DECK + 13],
});
export const programSize = (rom: Uint8Array, program: number, rating: number): number => rating * rating * rom[PROGRAM_SIZE + program];
/** $195A6: seconds to load, rounded up, six at most. */
const seconds = (size: number, load: number) => (load > 0 ? Math.min(6, Math.ceil(size / load)) : 6);
/** $19558: the storage no program and no file takes. */
export function freeStorage(rom: Uint8Array, ram: Uint8Array): number {
  let used = 0;
  for (let k = 0; k < 5; k++) used += ram[DECK + 0x20 + 3 * k];
  for (let p = 0; p < 12; p++) used += programSize(rom, p, ram[DECK + 14 + p]);
  return u16(ram, DECK + 4) - used;
}
const upgradePrice = (f: Facts, k: number) => u16(f.rom, UPGRADE_PRICES + 2 * k);

function programOffer(f: Facts): Said | null {
  const program = f.rom[PROGRAMS + (f.shop === 6 ? 0 : 0x30) + f.list * 16 + f.row * 2];
  if (f.row > 7 || program & 0x80) return null;
  const title = words(f.rom, PROGRAM_NAMES + program * 10, 10);
  const d = deckNow(f);
  const rating = f.ram[DECK + 14 + program];
  if (rating >= MOST_RATING)
    return {
      name: title,
      item: title,
      price: null,
      rows: [change("Rating", String(rating), String(rating), "plain", "same")],
      answer: "Already at the highest rating",
      why: "No shop sells a higher one.",
      tone: "bad",
    };
  // Bought just now: the counter's price is still the last rating's.
  if (f.ram[0xf0d6] !== rating + 1) return null;
  const [a, b] = [programSize(f.rom, program, rating), programSize(f.rom, program, rating + 1)];
  const free = freeStorage(f.rom, f.ram);
  const slower = seconds(b, d.load) > seconds(a, d.load);
  const rows = [
    { ...row("Rating", rating, rating + 1, 1), now: rating ? String(rating) : "none", word: rating ? "better" : "new" },
    { ...count("Size", a, b, " Mp"), ...(rating ? {} : { now: "none", word: "new" }) },
    {
      ...row("Load time", seconds(a, d.load), seconds(b, d.load), -1, " s", ["faster", "slower"]),
      ...(rating ? {} : { now: "none", tone: "plain" as const, word: "new" }),
    },
    count("Storage left", free, free + a - b, " Mp"),
  ];
  const common = { name: `${title}, rating ${rating + 1}`, item: title, rows };
  if (free + a - b < 0) {
    rows[3] = change("Storage left", free + " Mp", "too little", "bad", "short");
    return {
      ...common,
      answer: "No room left in this deck",
      why: `It needs ${b - a} Mp more storage and ${free} is free. Storage costs ${yen(upgradePrice(f, 1))} for 25 Mp.`,
      tone: "bad",
    };
  }
  if (b > d.memory)
    return {
      ...common,
      answer: "Too big to load in this deck",
      why: `It needs ${b} Mp of memory. The deck has ${d.memory}. Memory costs ${yen(upgradePrice(f, 0))} for 10 Mp.`,
      tone: "bad",
    };
  return {
    ...common,
    answer: rating ? (slower ? "Stronger, but slower to load" : "Stronger, and it still fits") : "A new program, and it fits",
    why: `Loaded, it takes ${b} of the deck's ${d.memory} Mp of memory.`,
    tone: "good",
  };
}

const spoken = (all: string[]) => (all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " and " + all[all.length - 1]);

/** A new deck replaces MPCP, hardening, load speed and response; memory and storage keep the greater ($574CC). */
function deckOffer(f: Facts): Said | null {
  const at = DECKS + (f.shop === 6 ? 0 : 0x70) + f.row * 14;
  const id = f.rom[at];
  if (f.row > 7 || id & 0x80) return null;
  const title = (n: number) => words(f.rom, DECK_NAMES + n * 24, 24);
  const d = deckNow(f);
  const refused = id <= d.id;
  const all = [
    row("MPCP", d.mpcp, f.rom[at + 6], 1),
    row("Memory", d.memory, Math.max(d.memory, u16(f.rom, at + 8)), 1, " Mp"),
    row("Storage", d.storage, Math.max(d.storage, u16(f.rom, at + 10)), 1, " Mp"),
    row("Load speed", d.load, f.rom[at + 12], 1, " Mp", ["faster", "slower"]),
    row("Response", d.response, f.rom[at + 13], 1),
    row("Hardening", d.hardening, f.rom[at + 7], 1),
  ];
  const heads: [string, string] = ["Yours", "New"];
  if (refused)
    return {
      name: title(id),
      price: null,
      rows: [],
      answer: id === d.id ? "This is the deck in use" : "Not a step up",
      why: `The shop only trades up, and the deck in use is the ${title(d.id)}.`,
      tone: "bad",
    };
  const same = all.filter((r) => r.word === "same").map((r) => r.label);
  const worse = all.filter((r) => r.tone === "bad").map((r) => r.label);
  const memory = all[1].tone === "good";
  const load = f.rom[at + 12];
  const answer = worse.length
    ? `Better deck, ${worse.length > 1 ? "but upgrades are lost" : worse[0] === "Response" ? "lower Response" : "slower to load"}`
    : load === 2 * d.load
      ? `${memory ? "More memory, loads" : "Loads"} twice as fast`
      : load > d.load
        ? memory
          ? "More memory, and loads faster"
          : "Loads faster"
        : memory
          ? "More memory for programs"
          : "A better deck";
  return {
    name: title(id),
    heads,
    rows: all.filter((r) => r.word !== "same"),
    answer,
    why: worse.length
      ? `Programs move over from the ${title(d.id)}. What was bought for its load speed and Response does not.`
      : `Programs move over from the ${title(d.id)}.${same.length ? ` ${spoken(same)} stay${same.length > 1 ? "" : "s"} the same.` : ""}`,
    tone: worse.length ? "plain" : "good",
  };
}

/** Memory, storage, load speed and response bought singly ($5766A): fixed prices, no Negotiation. */
function upgradeOffer(f: Facts): Said | null {
  if (f.row > 3) return null;
  const d = deckNow(f);
  const u = [
    { label: "Memory", now: d.memory, by: 10, most: d.mpcp * 40, unit: " Mp", answer: "Room to load bigger programs" },
    { label: "Storage", now: d.storage, by: 25, most: d.mpcp * 80, unit: " Mp", answer: "Room to keep more programs" },
    { label: "Load speed", now: d.load, by: 5, most: d.mpcp * 10, unit: " Mp", answer: "Programs load faster" },
    { label: "Response", now: d.response, by: 1, most: 3, unit: "", answer: "Attacks faster in cybercombat" },
  ][f.row];
  const name = words(f.rom, UPGRADE_NAMES + f.row * 20, 20);
  const refused = u.now >= u.most;
  return {
    name,
    item: "",
    price: refused ? null : upgradePrice(f, f.row),
    rows: [row(u.label, u.now, refused ? u.now : u.now + u.by, 1, u.unit)],
    answer: refused ? "The shop sells this deck no more" : u.answer,
    why:
      f.row === 3
        ? "The shop sells no more once Response is 3."
        : `With an MPCP of ${d.mpcp}, the shop sells no more once the deck has ${u.most}${u.unit}.`,
    tone: refused ? "bad" : "good",
  };
}

/** The MPCP's repair and the persona's four ratings ($577BA): the counter's price, no Negotiation. */
function ratingOffer(f: Facts): Said | null {
  if (f.row > 4) return null;
  const d = deckNow(f);
  if (f.row === 0) {
    const most = f.rom[DECK_MPCP + d.id + 1];
    const fine = most === d.mpcp;
    return {
      name: "MPCP repair",
      item: "",
      price: fine ? null : f.quote,
      rows: [row("MPCP", d.mpcp, most, 1)],
      answer: fine ? "The MPCP needs no repair" : "Mends the deck's damage",
      why: `${words(f.rom, DECK_NAMES + d.id * 24, 24)} decks have an MPCP of ${most}.`,
      tone: fine ? "plain" : "good",
    };
  }
  const name = words(f.rom, RATING_NAMES + (f.row - 1) * 10, 10);
  const now = f.ram[DECK + 7 + f.row];
  const refused = now >= d.mpcp;
  if (!refused && f.ram[0xf0d6] !== now + 1) return null;
  return {
    name,
    item: "",
    price: refused ? null : f.quote,
    rows: [row(name, now, refused ? now : now + 1, 1)],
    answer: refused ? "As high as the MPCP allows" : `Raises ${name} by 1`,
    why: `The four ratings stop at the deck's MPCP, ${d.mpcp}.`,
    tone: refused ? "bad" : "good",
  };
}

/** The item under the cursor of the counter open now. Call it only while the shop's loop runs (fieldguide.ts, currentScreen). */
export function shopOffer(rom: Uint8Array, ram: Uint8Array): Offer | null {
  if (ram[0xf0d1] !== 1) return null;
  const who = u32(ram, 0xfc04) - 0xff0000;
  // Only the player's own character and the two hired ones buy.
  if (who < RECORD || (who - RECORD) % RECORD_BYTES || who >= RECORD + PARTY_RECORDS * RECORD_BYTES) return null;
  const f: Facts = {
    rom,
    ram,
    shop: ram[0xf0b6],
    list: ram[0xf0b8],
    row: ram[0xf0d0],
    who,
    buyer: readRunnerName(ram, who),
    held: u32(ram, NUYEN),
    quote: u32(ram, 0xf0be),
  };
  const kind = ram[0xf0b7];
  let said: Said | null = null;
  if (kind === 0xff && f.shop < 3)
    said =
      f.list < 3 ? listOffer(f, [GUN_LISTS[0], GUN_LISTS[2], GUN_LISTS[1]][f.list] + f.shop * 24) : f.list === 3 ? fittingOffer(f) : null;
  else if (kind === 0 && f.shop >= 3 && f.shop < 6)
    said = f.list === 0 ? spellOffer(f) : f.list < 3 ? listOffer(f, (f.list === 1 ? MAGIC_ITEMS : MAGIC_FOCI) + (f.shop - 3) * 24) : null;
  else if (kind === 1) said = implantOffer(f);
  else if (kind === 2) said = f.list < 3 ? programOffer(f) : f.list === 3 ? deckOffer(f) : f.list === 4 ? upgradeOffer(f) : ratingOffer(f);
  if (!said || !f.buyer) return null;
  return { item: said.name, buyer: kind === 2 ? "" : f.buyer, price: f.quote, held: f.held, heads: ["Now", "After"], ...said };
}
