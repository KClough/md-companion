// What a choice changes: a piece at a shop's counter, for sale, on the equip page or found in a chest,
// the technique distribution, and a level gained. Pure, from work RAM and the ROM; nothing is written.
//
// The rules are the cartridge's own, read from its code (US addresses; the Japanese copy has the same
// routines and the same records elsewhere, and the same work RAM):
//   - an item is a record of 16 bytes ($38772 + the item word & $FF0): +2 its name's place, +4 the price,
//     +7 whom it hits (0: not a weapon), +8 attack, +9 defence, +$A speed, +$B and +$C the technique it
//     casts when used and at what strength, +$D who can wear it (against the member's ID bits), +$E where
//     it goes, +$F bit 4: a shot, whose harm asks neither the wielder's strength nor the enemy's defence;
//   - a bag ($FFDE80 + $20 a member) is a count of bytes and up to 15 item words, bit 15 worn and the
//     low four bits the place: 0 head, 2 and 4 the hands, 6 body, 8 feet, $A buckle, $C both hands. The
//     equip page ($976E) takes off what is in the same place; a one-handed piece also what is held in
//     both hands, a two-handed one everything held. The bonuses are added to the record's sums;
//   - a blow ($CBBA) does (strength + 30) x weapon / (enemy defence + 30), up to a quarter more, once for
//     each weapon held; a shot does its own attack. An enemy's blow ($CC1E) does its attack x (attack + 30)
//     / (defence + 30). So the harm grows with the weapon and falls with defence plus 30, not with the sums;
//   - a shop gives back half the price ($B0F8) and a member carries 15 things ($AB58);
//   - a technique's strength is the sum of its two bytes ($FFDF20) less one ($1117E). The cross ($C726)
//     moves one from a pair to the other pair. What the strength does is each technique's routine ($10D20).

import type { CompareCell, CompareRow, CompareTable } from "../shared/comparetable.ts";
import type { ListPlace } from "../shared/rowhelper.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { isJapanese } from "./japanese.ts";
import {
  HP_AT,
  HP_MAX_AT,
  inBattle,
  LEADER,
  LEADER_X,
  LEVEL_AT,
  MAX_PARTY,
  NAME_AT,
  nameAt,
  PARTY_LESS_ONE,
  RECORD_BYTES,
  ROUTINE,
  ROUTINE_PLAY,
  SCENE,
  TP_MAX_AT,
  WINDOW_ROUTINE,
} from "./panels.ts";

export type Cell = CompareCell;
export type Row = CompareRow;
export interface CompareView extends CompareTable {
  kind: "buy" | "sell" | "equip" | "found" | "use" | "technique" | "level" | "idle";
  /** For the small box beside a list on one screen: who gains or loses what. */
  brief: { name: string; notes: { text: string; dir: number }[] }[];
  /** The highlighted row of the game's own list, in the console's picture. */
  place?: ListPlace;
}

const BAGS = 0xde80;
const BAG_BYTES = 0x20;
const BAG_FULL = 0x1e;
const TECHNIQUES = 0xdf20;
const MONEY = 0xc040;
const STOCK_COUNT = 0xd066;
const STOCK = 0xd068;
const TEXT = 0xd064;
const SHOP_KIND = 0xd02a;
/** The menu's record: its step, row, member, item, second page and the equip page's figures to come. */
const STEP = 0xd282;
const ROW = 0xd28d;
const MEMBER = 0xd29a;
const ITEM = 0xd29c;
const PAGE = 0xd2a8;
const TO_COME = 0xd2e8;
const CROSS = 0xc980;
const CHARACTER_ID = 0x3e;
const ATTACK = 0x36;
const DEFENCE = 0x38;
const SPEED = 0x24;
const LUCK = 0x52;
const SKILL = 0x53;
/** The members who cast (CharID_TechUsers_Mask in the public disassembly), as panels.ts uses. */
const CASTERS = 0xbe;
const DOWN = 0x80;
const POISONED = 0x40;

const HEAD = 0;
const RIGHT = 2;
const LEFT = 4;
const BODY = 6;
const FEET = 8;
const BUCKLE = 0xa;
const BOTH = 0xc;
/** Where a piece goes, by the byte at +$E of its record (the jump at $982A). */
const PLACES: Record<number, number> = { 0x04: HEAD, 0x08: RIGHT, 0x0c: BOTH, 0x10: BODY, 0x14: FEET, 0x18: BUCKLE };

const SHOPS = [0x222, 0x224, 0x226];
const TECHNIQUE_SHOP = 0x22c;
const SHOP_TITLES = ["Supplies", "Weapons", "Armour"];
const MENU_FIRST = 0x202;
const MENU_LAST = 0x20e;
const EQUIP_PAGE = 0x10;

export interface Tables {
  items: number;
  names: number;
  techniques: number;
  japanese: boolean;
  /** The chest's message ("found a ... inside") and the cross's handler. */
  chestText: number;
  /** Work RAM: the two names a message puts in, who and what. */
  who: number;
  what: number;
  cross: number;
}

/** Where this copy keeps its tables, from the addresses in its own code; null for a copy whose code differs. */
export function tablesOf(rom: Uint8Array | null | undefined): Tables | null {
  if (!rom || rom.length < 0xc0000) return null;
  const japanese = isJapanese(rom);
  const operand = (code: number, at: number) => (u16(rom, at) === code ? u32(rom, at + 2) : 0);
  const items = operand(0x45f9, japanese ? 0x97a8 : 0x9810);
  const names = operand(0x41f9, japanese ? 0xa99e : 0xa9d6);
  const techniques = operand(0x41f9, japanese ? 0xc974 : 0xc90e);
  const message = japanese ? 0x17f14 : 0x18098;
  const crossAt = japanese ? 0xbe16 : 0xbde0;
  if (u16(rom, message) !== 0x31fc || u16(rom, crossAt) !== 0x297c) return null;
  if ([items, names, techniques].some((at) => at < 0x20000 || at + 0xad0 > rom.length)) return null;
  return {
    items,
    names,
    techniques,
    japanese,
    chestText: u16(rom, message + 2),
    who: u16(rom, message - 0x28),
    what: u16(rom, message - 2),
    cross: u32(rom, crossAt + 2),
  };
}

interface Piece {
  /** The technique it casts when used in battle, in words; empty for none. */
  cast: string;
  id: number;
  name: string;
  price: number;
  attack: number;
  defence: number;
  speed: number;
  /** Whom a weapon hits (0: not a weapon). */
  reach: number;
  casts: number;
  strength: number;
  users: number;
  place: number | undefined;
  shot: boolean;
}

export function pieceOf(rom: Uint8Array, t: Tables, word: number): Piece {
  const id = word & 0xff0;
  const at = t.items + id;
  const strength = rom[at + 0xc]!;
  const casts = rom[at + 0xb]!;
  return {
    // The item puts its own strength in the technique's place and gives the points back ($10CE2).
    cast:
      strength && casts < 0x24 ? `Used in battle it casts ${techniqueName(rom, t, casts >> 1)} at strength ${strength}, for no TP.` : "",
    id,
    name: nameAt(rom, t.names + u16(rom, at + 2), 16, t.japanese) || "This",
    price: u16(rom, at + 4),
    attack: rom[at + 8]!,
    defence: rom[at + 9]!,
    speed: rom[at + 0xa]!,
    reach: rom[at + 7]!,
    casts,
    strength,
    users: rom[at + 0xd]!,
    place: PLACES[rom[at + 0xe]!],
    shot: (rom[at + 0xf]! & 0x10) !== 0,
  };
}

export interface Worn {
  piece: Piece;
  place: number;
  index: number;
}
export interface Member {
  index: number;
  base: number;
  name: string;
  id: number;
  damage: number;
  defence: number;
  speed: number;
  bag: number[];
  worn: Worn[];
}

/** The bag's item words; empty when the count is not one the game makes. */
function bagOf(ram: Uint8Array, member: number): number[] {
  const at = BAGS + member * BAG_BYTES;
  const bytes = u16(ram, at);
  if (bytes > BAG_FULL || bytes & 1) return [];
  return Array.from({ length: bytes / 2 }, (_, i) => u16(ram, at + 2 + i * 2));
}

/** The members in the order of their records, which is the order of the shops' and pages' own lists. */
export function membersOf(ram: Uint8Array, rom: Uint8Array, t: Tables): Member[] {
  const count = u16(ram, PARTY_LESS_ONE) + 1;
  if (count > MAX_PARTY) return [];
  // While the equip page counts its figures up or down, the record is between the two: take where it is going.
  const counting = onEquipPage(ram) && u16(ram, STEP) === 0x18 ? ram[MEMBER] : -1;
  return Array.from({ length: count }, (_, index) => {
    const base = LEADER + index * RECORD_BYTES;
    const bag = bagOf(ram, index);
    return {
      index,
      base,
      name: nameAt(ram, base + NAME_AT, 8, t.japanese) || String(index + 1),
      id: ram[base + CHARACTER_ID]!,
      damage: u16(ram, counting === index ? TO_COME : base + ATTACK),
      defence: u16(ram, counting === index ? TO_COME + 2 : base + DEFENCE),
      speed: ram[counting === index ? TO_COME + 4 : base + SPEED]!,
      bag,
      worn: bag.flatMap((word, i) => (word & 0x8000 ? [{ piece: pieceOf(rom, t, word), place: word & 15, index: i }] : [])),
    };
  });
}

export interface Change {
  member: string;
  can: boolean;
  /** Wears this very kind of piece in the place it would go to. */
  same: boolean;
  off: Piece[];
  before: { damage: number; defence: number; speed: number; held: Piece[] };
  after: { damage: number; defence: number; speed: number; held: Piece[] };
}

const inHand = (place: number) => place === RIGHT || place === LEFT || place === BOTH;
/** The weapons a set of worn pieces strikes with. */
export const weapons = (worn: Worn[]) => worn.filter((w) => inHand(w.place) && w.piece.reach).map((w) => w.piece);

function changeTo(m: Member, off: Worn[], on: Worn | null, can = true): Change {
  const sum = (key: "attack" | "defence" | "speed") => (on?.piece[key] ?? 0) - off.reduce((n, w) => n + w.piece[key], 0);
  const next = m.worn.filter((w) => !off.includes(w));
  if (on) next.push(on);
  return {
    member: m.name,
    can,
    same: !!on && off.some((w) => w.piece.id === on.piece.id),
    off: off.map((w) => w.piece),
    before: { damage: m.damage, defence: m.defence, speed: m.speed, held: weapons(m.worn) },
    after: {
      damage: m.damage + sum("attack"),
      defence: m.defence + sum("defence"),
      speed: (m.speed + sum("speed")) & 255,
      held: weapons(next),
    },
  };
}

/** What comes off when a piece goes to `place` (the calls to $991E for each kind). */
const cleared = (place: number): number[] =>
  place === BOTH ? [RIGHT, LEFT, BOTH] : place === RIGHT || place === LEFT ? [place, BOTH] : [place];

/**
 * The hand for a one-handed piece until the game asks: a free one; else the hand with the weaker piece of
 * the same kind (a weapon for a weapon, a shield for a shield), else the weaker piece.
 */
function handFor(m: Member, piece: Piece): number {
  const held = (place: number) => m.worn.find((w) => w.place === place)?.piece;
  const right = held(RIGHT);
  const left = held(LEFT);
  if (!right || held(BOTH)) return RIGHT;
  if (!left) return LEFT;
  const alike = (p: Piece) => !!p.reach === !!piece.reach;
  if (alike(right) !== alike(left)) return alike(right) ? RIGHT : LEFT;
  return left.attack + left.defence < right.attack + right.defence ? LEFT : RIGHT;
}

/** `m` putting the piece on, in the hand given or the one it would best go to. */
function wearing(m: Member, piece: Piece, hand?: number): Change {
  if (piece.place === undefined || !(piece.users & m.id)) return changeTo(m, [], null, false);
  const place = piece.place === RIGHT ? (hand ?? handFor(m, piece)) : piece.place;
  const clear = cleared(place);
  return changeTo(
    m,
    m.worn.filter((w) => clear.includes(w.place)),
    { piece, place, index: -1 },
  );
}

const number = (n: number) => n.toLocaleString("en-US");
const cell = (now: number, after: number): Cell => ({ now: number(now), after: number(after), dir: Math.sign(after - now) });
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** "14%" of a share above or below one, never "0%". */
const percent = (ratio: number) => `${Math.max(1, Math.round(Math.abs(ratio - 1) * 100 + 1e-6))}%`;

const FIGURES = [
  ["Damage", "damage"],
  ["Defence", "defence"],
  ["Speed", "speed"],
] as const;

/** Whom a weapon's byte at +7 lets it hit (the jump at $107BE and its masks), nearest first. */
const REACH: Record<number, [words: string, rank: number]> = {
  0x08: ["One in front", 1],
  0x0a: ["Any one", 2],
  0x0c: ["A whole row", 3],
  0x0e: ["A whole side", 3],
  0x10: ["Every enemy", 4],
};

/** The weapons' own figures together: what a blow's harm grows with. */
const power = (held: Piece[]) => held.reduce((n, p) => n + p.attack, 0);

/** How much harder an enemy is hit, all weapons held together; null where the enemy decides (shots against blows, or no weapon). */
function blows(c: Change): number | null {
  const was = c.before.held;
  const now = c.after.held;
  if (!was.length || !now.length) return null;
  const shots = now[0]!.shot;
  if ([...was, ...now].some((p) => p.shot !== shots)) return null;
  return power(was) ? power(now) / power(was) : null;
}

interface Words {
  text: string;
  tone: number;
}
/** The answer to "is this better for me?" in one line. */
function verdictOf(c: Change): Words {
  const parts: [string, number][] = [];
  const ratio = blows(c);
  if (!c.before.held.length && c.after.held.length) parts.push([`Gives ${c.member} a weapon`, 1]);
  else if (c.before.held.length && !c.after.held.length) parts.push([`Leaves ${c.member} without a weapon`, -1]);
  else if (ratio === null && c.before.held.length) {
    const shots = c.after.held.some((p) => p.shot);
    parts.push([shots ? "Its shots ignore the enemy's defence" : "The enemy's defence counts now", shots ? 1 : -1]);
  } else if (ratio !== null && ratio >= 1.95)
    parts.push([ratio < 2.05 ? "Hits twice as hard" : `Hits ${Number(ratio.toFixed(1))} times as hard`, 1]);
  else if (ratio !== null && ratio !== 1)
    parts.push([`Hits ${percent(ratio)} ${ratio > 1 ? "harder" : "less hard"}`, Math.sign(ratio - 1)]);
  const hurt = (c.before.defence + 30) / (c.after.defence + 30);
  if (hurt !== 1) parts.push([`hurt ${percent(hurt)} ${hurt < 1 ? "less" : "more"} by blows`, hurt < 1 ? 1 : -1]);
  if (!parts.length && c.after.speed !== c.before.speed)
    parts.push([
      c.after.speed > c.before.speed ? "acts a little sooner" : "acts a little later",
      Math.sign(c.after.speed - c.before.speed),
    ]);
  if (!parts.length) return { text: c.same ? `${c.member} wears one already` : `No difference for ${c.member}`, tone: 0 };
  const text = parts.map(([words]) => words).join(", ");
  const good = parts.some(([, d]) => d > 0);
  const bad = parts.some(([, d]) => d < 0);
  return { text: text.charAt(0).toUpperCase() + text.slice(1), tone: good && bad ? 0 : good ? 1 : -1 };
}

/**
 * The sums behind the verdict, for a reader who sets it against the table: the page's Damage has the
 * member's own strength in it, which a blow does not grow with, and a blow taken goes by defence plus 30.
 */
function sumsOf(c: Change): string {
  const [was, now] = [power(c.before.held), power(c.after.held)];
  const own = c.before.damage - was;
  const parts: string[] = [];
  if (was !== now) {
    const ratio = blows(c);
    if (ratio !== null) parts.push(`A ${c.after.held[0]!.shot ? "shot" : "blow"} grows with the weapon: ${was} to ${now}.`);
    parts.push(`Damage adds ${c.member}'s own ${own}.`);
  }
  if (c.before.defence !== c.after.defence)
    parts.push(`A blow taken goes by defence plus 30: ${c.before.defence + 30} to ${c.after.defence + 30}.`);
  return parts.join(" ");
}

function rowsFor(c: Change): Row[] {
  const rows: Row[] = FIGURES.map(([label, key]) => ({ label, cells: [cell(c.before[key], c.after[key])] }));
  if (c.before.held.length || c.after.held.length) {
    const reach = (held: Piece[]) =>
      held.map((p) => REACH[p.reach]).reduce<[string, number]>((best, r) => (r && r[1] > best[1] ? r : best), ["No weapon", 0]);
    const [now, after] = [reach(c.before.held), reach(c.after.held)];
    rows.unshift({ label: "Weapon", cells: [cell(power(c.before.held), power(c.after.held))] });
    rows.push({ label: "Hits", cells: [{ now: now[0], after: after[0], dir: Math.sign(after[1] - now[1]) }] });
  }
  return rows;
}

const briefOf = (c: Change) => ({
  name: c.member,
  notes: c.same
    ? [{ text: "worn", dir: 0 }]
    : FIGURES.filter(([, key]) => c.after[key] !== c.before[key]).map(([label, key]) => {
        const by = c.after[key] - c.before[key];
        return { text: `${label} ${by > 0 ? "+" : "-"}${Math.abs(by)}`, dir: Math.sign(by) };
      }),
});

const oldNames = (off: Piece[]) => off.map((p) => p.name).join(" + ");
const sells = (p: Piece) => p.price > 0 && p.price < 0xffff;

function kindOf(p: Piece): string {
  switch (p.place) {
    case HEAD:
      return "Head";
    case RIGHT:
      return p.reach ? "Weapon, one hand" : "Shield, one hand";
    case BOTH:
      return "Weapon, both hands";
    case BODY:
      return "Body";
    case FEET:
      return "Feet";
    case BUCKLE:
      return "Buckle";
    default:
      return "Item";
  }
}

type Base = Pick<CompareView, "kind" | "title" | "sub" | "price" | "purse" | "short"> & { place?: ListPlace };

/** The table for a piece: one member's figures in full, or a line for each who can wear it. */
function pieceView(base: Base, piece: Piece, members: Member[], only: Member | null, hand?: number): CompareView {
  const all = (only ? [only] : members).map((m) => wearing(m, piece, hand));
  const can = all.filter((c) => c.can);
  const cannot = all.filter((c) => !c.can).map((c) => c.member);
  const notes: string[] = [];
  const shot = piece.shot ? "The enemy's defence does not soften its shots." : "";
  if (!can.length) {
    return {
      ...base,
      layout: "one",
      heads: [],
      rows: [],
      verdict: only ? `${only.name} cannot wear it` : "Nobody here can wear it",
      tone: -1,
      notes: base.kind === "found" && sells(piece) ? [`A shop gives ${number(piece.price >> 1)} for it.`] : [],
      brief: [],
    };
  }
  if (can.length === 1) {
    const c = can[0]!;
    const words = verdictOf(c);
    const sums = sumsOf(c);
    if (sums) notes.push(sums);
    if (c.off.length && !c.same) {
      const back = c.off.filter(sells).reduce((n, p) => n + (p.price >> 1), 0);
      notes.push(
        `${oldNames(c.off)} ${c.off.length > 1 ? "come" : "comes"} off${back ? `; a shop gives ${number(back)} for ${c.off.length > 1 ? "them" : "it"}` : ""}.`,
      );
    }
    if (shot && !words.text.includes("shots")) notes.push(shot);
    if (piece.cast) notes.push(piece.cast);
    if (cannot.length) notes.push(`Not for ${list(cannot)}.`);
    return {
      ...base,
      sub: `${base.sub}${members.length < 2 || base.kind === "equip" ? "" : `, for ${c.member}`}`,
      layout: "one",
      heads: [`Now: ${oldNames(c.off) || (piece.place === RIGHT ? "a free hand" : "nothing")}`, `New: ${piece.name}`],
      rows: rowsFor(c),
      verdict: words.text,
      tone: words.tone,
      notes,
      brief: [briefOf(c)],
    };
  }
  const shown = FIGURES.filter(([, key]) => can.some((c) => c.after[key] !== c.before[key]));
  const gain = (c: Change) => c.after.damage + c.after.defence - c.before.damage - c.before.defence;
  const best = can.reduce((a, c) => (gain(c) > gain(a) ? c : a));
  const words = verdictOf(best);
  const sums = gain(best) > 0 ? sumsOf(best) : "";
  if (sums) notes.push(`For ${best.member}: ${sums.replace(/^A /, "a ")}`);
  if (shot) notes.push(shot);
  if (piece.cast) notes.push(piece.cast);
  if (cannot.length) notes.push(`Not for ${list(cannot)}.`);
  return {
    ...base,
    layout: "many",
    heads: shown.length ? shown.map(([label]) => label) : [FIGURES[0][0]],
    rows: can.map((c) => ({
      label: c.member,
      cells: (shown.length ? shown : [FIGURES[0]]).map(([, key]) => cell(c.before[key], c.after[key])),
    })),
    verdict:
      gain(best) > 0
        ? `Best for ${best.member}: ${words.text.charAt(0).toLowerCase()}${words.text.slice(1).replace(` ${best.member} `, " ")}`
        : "No gain for anyone",
    tone: gain(best) > 0 ? 1 : 0,
    notes,
    brief: can.map(briefOf),
  };
}

/** What an item does when used, where the figures tell: the technique routine it calls ($10CE2) at the item's own strength. */
function useView(base: Base, ram: Uint8Array, piece: Piece, members: Member[]): CompareView {
  const L = piece.strength;
  const heal = piece.casts === 0x08 ? 5 * L : piece.casts === 0x0a ? 2 * L : 0;
  const view = (verdict: string, rows: Row[] = [], notes: string[] = []): CompareView => ({
    ...base,
    layout: "one",
    heads: rows.length ? ["HP now", "HP after"] : [],
    rows,
    verdict,
    tone: 0,
    notes,
    brief: [],
  });
  if (heal && L) {
    let left = false;
    const rows = members.map((m): Row => {
      const [hp, max] = [u16(ram, m.base + HP_AT), u16(ram, m.base + HP_MAX_AT)];
      // The healing routines pass over the fallen and the poisoned ($10EFC, $10EBA).
      const barred = (ram[m.base + 1]! & (DOWN | POISONED)) !== 0;
      left ||= barred;
      return { label: m.name, cells: [cell(hp, barred ? hp : Math.min(max, hp + heal))] };
    });
    const everyone = piece.casts === 0x0a;
    return view(
      everyone ? `Heals each member by up to ${heal} HP` : `Heals one member by up to ${heal} HP`,
      rows,
      left ? ["It does nothing for the fallen or the poisoned."] : [],
    );
  }
  if (piece.casts === 0x0c && L) return view("Brings a fallen member back with full HP");
  if (piece.casts === 0x0e && L) return view("Cures one member of poison");
  if (piece.casts === 0xfc) return view("Takes the party out of a dungeon");
  return view(sells(piece) ? `A shop gives ${number(piece.price >> 1)} for it` : "Not something to wear or sell");
}

/** A technique's name as the cartridge has it: 16 bytes each, four techniques to a group. */
export const techniqueName = (rom: Uint8Array, t: Tables, index: number) =>
  nameAt(rom, t.techniques + index * 16, 8, t.japanese) || `No. ${index + 1}`;
const GROUPS = ["Melee", "Healing", "Time", "Order"];

/** Each technique's work at strength L, from its routine: the words for it, and what it is for. */
export function workOf(index: number, L: number): { does: string; size: number; what: string } {
  const harm = (each: number, what: string) => {
    const low = each * L;
    return { does: `${low}-${low + Math.floor((low * 127) / 256)} harm`, size: low, what };
  };
  const amount = (n: number, unit: string, what: string) => ({ does: `${n} ${unit}`, size: n, what });
  const plus = (what: string) => ({ does: `+${L}`, size: L, what });
  const chance = (base: number, what: string) => {
    const n = Math.min(255, base + 3 * L) + 1;
    return { does: `${Math.round((n * 100) / 256)}%`, size: n, what };
  };
  switch (index) {
    case 0:
      return harm(5, "one enemy");
    case 1:
      return harm(3, "a whole row");
    case 2:
      return harm(2, "every enemy");
    case 3:
      return harm(3, "a whole side");
    case 4:
      return amount(5 * L, "HP", "heals one");
    case 5:
      return amount(2 * L, "HP", "heals all");
    case 6:
      return chance(0x4d, "to revive");
    case 7:
      return chance(0x7f, "to cure poison");
    case 8:
      return plus("to speed");
    case 9:
      return { does: `+${Math.round((3 * L * 100) / 256)}%`, size: L, what: "to get away" };
    case 10:
      return chance(0x7f, "to stop spells");
    case 11:
      return chance(0x7f, "to stop blows");
    case 12:
      return plus("to each weapon");
    case 13:
      return chance(0x7f, "to kill one");
    case 14:
      return chance(0x7f, "own life for all");
    default:
      return plus("to defence");
  }
}
/** What the strength does not change, by group: the techniques bosses are proof against (Hugues Johnson's guide to the game). */
const PROOF: number[][] = [[], [], [9, 10, 11], [13]];

const strength = (bytes: Uint8Array, at: number) => (bytes[at]! + bytes[at + 1]! ? bytes[at]! + bytes[at + 1]! - 1 : 0);
/** The strength of a member's technique, both by number; 0 for one not known. */
export const strengthOf = (ram: Uint8Array, member: number, index: number) => strength(ram, TECHNIQUES + member * 0x20 + index * 2);

function techniqueView(ram: Uint8Array, rom: Uint8Array, t: Tables, members: Member[]): CompareView | null {
  const money = u32(ram, MONEY);
  const base = { price: "10 meseta", purse: purseAfter(money, 10), short: money < 10 };
  const idle: CompareView = {
    ...base,
    kind: "idle",
    title: "Techniques",
    sub: "Strength moved between four",
    layout: "one",
    heads: [],
    rows: [],
    verdict: "Pick a member and a group",
    tone: 0,
    notes: ["The panel then shows what each move of the cross gives and takes."],
    brief: [],
  };
  if (!(ram[CROSS]! & 0x80) || u32(ram, CROSS + 4) !== t.cross) return idle;
  // The cross works on a copy; the member's own eight bytes stay as they were until it is accepted.
  const from = (u16(ram, CROSS + 0x3a) - TECHNIQUES) & 0xffff;
  const member = members[from >> 5];
  const group = (from & 0x1f) >> 3;
  if (!member || from & 7) return idle;
  const up: string[] = [];
  const down: string[] = [];
  const rows = [0, 1, 2, 3].map((i): Row => {
    const index = group * 4 + i;
    const was = strength(ram, TECHNIQUES + from + i * 2);
    const now = strength(ram, CROSS + 0x30 + i * 2);
    const name = techniqueName(rom, t, index);
    if (now > was) up.push(name);
    if (now < was) down.push(name);
    const [a, b] = [workOf(index, was), workOf(index, now)];
    return { label: name, what: a.what, cells: [{ now: a.does, after: b.does, dir: Math.sign(b.size - a.size) }] };
  });
  const proof = PROOF[group]!.map((i) => techniqueName(rom, t, i));
  return {
    ...base,
    kind: "technique",
    title: `${member.name}: ${GROUPS[group]}`,
    sub: "Technique distribution",
    layout: "one",
    heads: ["Now", "After"],
    rows,
    verdict: up.length ? `${list(up)} up, ${list(down)} down` : "Each press makes two stronger, two weaker",
    tone: 0,
    notes: [
      "The TP cost stays the same. Going back leaves all as it was, for nothing.",
      ...(group === 1 ? ["HP healed is the most it can give."] : []),
      ...(proof.length ? [`${list(proof)} ${proof.length > 1 ? "do" : "does"} not work on bosses.`] : []),
    ],
    brief: [],
  };
}

const purseAfter = (money: number, price: number) => (price <= money ? `${number(money - price)} left` : `${number(price - money)} short`);

/** The equip page of the field menu: its scene goes by the generation. */
function onEquipPage(ram: Uint8Array): boolean {
  const scene = u16(ram, SCENE);
  return scene >= MENU_FIRST && scene <= MENU_LAST && !(scene & 1) && u16(ram, WINDOW_ROUTINE) === EQUIP_PAGE;
}

/** Everyone's figures as they stand, while nothing is chosen. */
function idleView(title: string, verdict: string, members: Member[], money: number | null, on = -1): CompareView {
  return {
    kind: "idle",
    title,
    sub: "As things stand",
    price: "",
    purse: money === null ? "" : `${number(money)} held`,
    short: false,
    layout: "many",
    heads: FIGURES.map(([label]) => label),
    rows: members.map((m) => ({
      label: m.name,
      cells: FIGURES.map(([, key]) => ({ now: "", after: number(m[key]), dir: 0 })),
      ...(m.index === on ? { on: true } : {}),
    })),
    verdict,
    tone: 0,
    notes: [],
    brief: [],
  };
}

function equipView(ram: Uint8Array, rom: Uint8Array, t: Tables, members: Member[]): CompareView | null {
  const step = u16(ram, STEP);
  const m = members[ram[MEMBER]!];
  if (!m) return null;
  const hand = step === 0x28;
  const row = hand ? ram[ITEM]! : ram[ROW]!;
  const index = row + (u16(ram, PAGE) >> 1) * 5;
  const word = m.bag[index];
  if (![0x0c, 0x14, 0x18, 0x28].includes(step) || row > 4 || word === undefined)
    return idleView(
      "Equip",
      members.length > 1 ? "Pick a member, then a piece" : "Pick a piece to see what it changes",
      members,
      null,
      m.index,
    );
  const piece = pieceOf(rom, t, word);
  const base: Base = {
    kind: "equip",
    title: piece.name,
    sub: kindOf(piece),
    price: m.name,
    purse: "",
    short: false,
    // The list stands at the right of the page, a row every 16 dots from 24.
    place: { row: { x: 208, y: 24 + 16 * row, width: 80, height: 16 }, list: { x: 208, y: 8, width: 80, height: 96 } },
  };
  const only = [m];
  if (!hand && word & 0x8000) return offView(base, m, index);
  if (piece.place === undefined) return useView(base, ram, piece, members);
  return { ...pieceView(base, piece, only, m, hand ? RIGHT + (ram[ROW]! & 2) : undefined) };
}

/** The piece at `index` coming off, by choosing it again on the equip page or by selling it. */
function offView(base: Base, m: Member, index: number, extra: Row[] = []): CompareView {
  const off = m.worn.filter((w) => w.index === index);
  const c = changeTo(m, off, null);
  const words = verdictOf(c);
  const rows = off.length ? rowsFor(c).filter((r) => r.label !== "Hits") : [];
  return {
    ...base,
    layout: "one",
    heads: ["Now", base.kind === "sell" ? "If sold" : "Taken off"],
    rows: [...extra, ...rows],
    verdict: off.length ? words.text : `${m.name} is not wearing it`,
    tone: off.length ? words.tone : 0,
    notes: [sumsOf(c)].filter(Boolean),
    brief: off.length ? [briefOf(c)] : [],
  };
}

/** Steps of the shops' routine ($A570): the stock's cursor; a piece chosen, too dear, a bag full, "cannot use it". */
const BUYING = 0x3c;
const chosenToBuy = (s: number) =>
  (s > BUYING && s <= 0x68) || (s >= 0x190 && s <= 0x1a0) || (s >= 0x1b0 && s <= 0x1c0) || (s >= 0x1d0 && s <= 0x1f8);
const WHO_CARRIES = 0x5c;
/** The three pages of "What's for sale?" and the rows before each. */
const SELLING: Record<number, number> = { 0xfc: 0, 0x214: 5, 0x224: 10 };
const chosenToSell = (s: number) => s >= 0x100 && s <= 0x128;

function shopView(ram: Uint8Array, rom: Uint8Array, t: Tables, members: Member[]): CompareView | null {
  const shop = ram[SHOP_KIND]!;
  if (SHOPS[shop] !== u16(ram, SCENE)) return null;
  const step = u16(ram, WINDOW_ROUTINE);
  const money = u32(ram, MONEY);
  const row = ram[ROW]!;
  const before = SELLING[step];
  if (before !== undefined || chosenToSell(step)) {
    const m = members[ram[MEMBER]!];
    const index = before === undefined ? u16(ram, ITEM) : row + before;
    const word = row > 4 && before !== undefined ? undefined : m?.bag[index];
    if (m && word !== undefined) {
      const piece = pieceOf(rom, t, word);
      const back = piece.price >> 1;
      const base: Base = { kind: "sell", title: piece.name, sub: `${kindOf(piece)}, ${m.name}'s`, price: "", purse: "", short: false };
      if (!sells(piece)) return { ...offView(base, m, -1), verdict: "The shop will not take it", tone: -1, heads: [] };
      return {
        ...offView(base, m, index, [{ label: "Meseta", cells: [cell(money, money + back)] }]),
        price: `+${number(back)}`,
        purse: "Half its price",
      };
    }
  }
  let word: number | null = null;
  if (step === BUYING && row < u16(ram, STOCK_COUNT) && row < 5) word = u16(ram, STOCK + row * 2);
  else if (chosenToBuy(step)) word = u16(ram, ITEM);
  // The word is a record's own offset: anything else is not a choice.
  if (word === null || word & 0xf00f || word > 0xac0) {
    return idleView(SHOP_TITLES[shop]!, "Pick a piece to see what it changes", members, money);
  }
  const piece = pieceOf(rom, t, word);
  const carried = members.reduce((n, m) => n + m.bag.filter((w) => (w & 0xff0) === piece.id).length, 0);
  const base: Base = {
    kind: "buy",
    title: piece.name,
    sub: `${kindOf(piece)}${carried ? `, you have ${carried}` : ""}`,
    price: `${number(piece.price)} meseta`,
    purse: purseAfter(money, piece.price),
    short: piece.price > money,
    // The stock's window: a row every 16 dots from 64 ($A9A2 and the picture).
    ...(step === BUYING
      ? { place: { row: { x: 160, y: 64 + 16 * row, width: 128, height: 8 }, list: { x: 152, y: 48, width: 144, height: 96 } } }
      : {}),
  };
  // Once the shop asks who will carry it, the member under the cursor alone.
  const who = step === WHO_CARRIES ? members[row] : undefined;
  const view =
    piece.place === undefined ? useView({ ...base, kind: "use" }, ram, piece, members) : pieceView(base, piece, members, who ?? null);
  return withBags(view, ram, who ? [who] : members);
}

/** What a full bag does to an offer: with room in none of these bags the shop refuses, which goes before all else. */
function withBags(view: CompareView, ram: Uint8Array, carriers: Member[]): CompareView {
  const full = carriers.filter((m) => u16(ram, BAGS + m.index * BAG_BYTES) >= BAG_FULL).map((m) => m.name);
  if (!full.length) return view;
  const says = `${full.length > 1 && full.length === carriers.length ? "Every" : list(full.map((name) => `${name}'s`))} bag is full: 15 things`;
  if (full.length < carriers.length) return { ...view, notes: [`${says}.`, ...view.notes] };
  return {
    ...view,
    purse: view.short ? view.purse : "Bag full",
    short: true,
    verdict: says,
    tone: -1,
    notes: [`${view.verdict}.`, ...view.notes],
    brief: full.map((name) => ({ name, notes: [{ text: "bag full", dir: -1 }] })),
  };
}

/** While the message of a chest just opened is up: what was in it. */
function foundView(ram: Uint8Array, rom: Uint8Array, t: Tables, members: Member[]): CompareView | null {
  if (u16(ram, TEXT) !== t.chestText || u16(ram, WINDOW_ROUTINE) & 0x8000) return null;
  const who = (u32(ram, t.who) & 0xffff) - LEADER - NAME_AT;
  const m = who % RECORD_BYTES === 0 ? members[who / RECORD_BYTES] : undefined;
  const word = m?.bag[m.bag.length - 1];
  if (!m || word === undefined) return null;
  const piece = pieceOf(rom, t, word);
  if (u32(ram, t.what) !== t.names + u16(rom, t.items + piece.id + 2)) return null;
  const base: Base = { kind: "found", title: piece.name, sub: `Found, in ${m.name}'s bag`, price: "", purse: "", short: false };
  return piece.place === undefined ? useView(base, ram, piece, members) : pieceView(base, piece, members, null);
}

/** The choice on the console's screen now, or null when there is none. */
export function compareView(ram: Uint8Array, rom: Uint8Array | null | undefined): CompareView | null {
  const step = u16(ram, WINDOW_ROUTINE);
  const scene = u16(ram, SCENE);
  if (step & 0x8000 || inBattle(ram)) return null;
  const t = tablesOf(rom);
  if (!t || !rom) return null;
  const members = membersOf(ram, rom, t);
  if (!members.length) return null;
  if (onEquipPage(ram)) return equipView(ram, rom, t, members);
  if (scene === TECHNIQUE_SHOP && ram[SHOP_KIND] === 5) return techniqueView(ram, rom, t, members);
  return shopView(ram, rom, t, members) ?? foundView(ram, rom, t, members);
}

interface Standing {
  id: number;
  name: string;
  level: number;
  /** HP, TP, damage, defence, speed, skill, luck. */
  figures: number[];
  hp: number;
  weapon: number;
  techniques: number[];
}
const LEVEL_LABELS = ["HP", "TP", "Damage", "Defence", "Speed", "Skill", "Luck"];

function standing(ram: Uint8Array, index: number, japanese: boolean): Standing {
  const base = LEADER + index * RECORD_BYTES;
  const id = ram[base + CHARACTER_ID]!;
  return {
    id,
    name: nameAt(ram, base + NAME_AT, 8, japanese) || String(index + 1),
    level: u16(ram, base + LEVEL_AT),
    figures: [
      u16(ram, base + HP_MAX_AT),
      // As panels.ts: points stored for a member who cannot cast are not shown.
      id & CASTERS ? u16(ram, base + TP_MAX_AT) : 0,
      u16(ram, base + ATTACK),
      u16(ram, base + DEFENCE),
      ram[base + SPEED]!,
      ram[base + SKILL]!,
      ram[base + LUCK]!,
    ],
    hp: u16(ram, base + HP_AT),
    weapon: u16(ram, base + 0x5c),
    techniques: Array.from({ length: 16 }, (_, i) => strength(ram, TECHNIQUES + index * 0x20 + i * 2)),
  };
}

/** Frames the table stays after the battle that gave the level, for a player who stands still. */
export const LEVEL_FRAMES = 480;
/** The menus' and the counters' own scenes. */
const isMenu = (scene: number) => scene >= MENU_FIRST && scene <= 0x232;

/** Watches the party through a battle and shows the figures before and after a level gained, which the game does not. */
export class LevelWatch {
  private last: Standing[] = [];
  private gained = new Map<number, { before: Standing; after: Standing }>();
  private battle = false;
  private until = -1;
  /** Where the leader stood when control came back. */
  private stood = -1;

  /** The player has seen the table. */
  dismiss(): void {
    this.gained.clear();
  }

  /** Time jumped, or another game: what was seen before says nothing of now. */
  clear(): void {
    this.last = [];
    this.gained.clear();
    this.battle = false;
    this.until = -1;
    this.stood = -1;
  }

  look(frame: number, ram: Uint8Array, rom: Uint8Array | null | undefined): CompareView | null {
    const scene = u16(ram, SCENE);
    const battle = inBattle(ram);
    if (battle && !this.battle) this.gained.clear();
    this.battle = battle;
    const count = u16(ram, PARTY_LESS_ONE) + 1;
    const now = count <= MAX_PARTY ? Array.from({ length: count }, (_, i) => standing(ram, i, isJapanese(rom))) : [];
    if (battle) {
      now.forEach((after, i) => {
        const before = this.last[i];
        if (before?.id === after.id && after.level > before.level && before.level > 0)
          this.gained.set(i, { before: this.gained.get(i)?.before ?? before, after });
      });
      this.until = frame + LEVEL_FRAMES;
      this.stood = -1;
    } else if (this.gained.size) {
      // The player has moved on: a menu or a shop opened, or a step taken.
      const free = u16(ram, ROUTINE) === ROUTINE_PLAY && (u16(ram, WINDOW_ROUTINE) & 0x8000) !== 0;
      const at = u32(ram, LEADER + LEADER_X);
      if (free && this.stood < 0) this.stood = at;
      if (isMenu(scene) || (free && at !== this.stood)) this.gained.clear();
    }
    this.last = now;
    if (!this.gained.size || frame > this.until) return null;
    return levelView([...this.gained.values()], rom);
  }
}

function levelView(gained: { before: Standing; after: Standing }[], rom: Uint8Array | null | undefined): CompareView {
  const t = tablesOf(rom);
  const base = { kind: "level" as const, price: "", purse: "", short: false, tone: 1, brief: [] };
  const down = gained.filter(({ after }) => after.hp < after.figures[0]!);
  const healed = down.length ? "A level does not refill HP." : "";
  if (gained.length > 1) {
    const cols = [0, 2, 3];
    return {
      ...base,
      title: "Levels gained",
      sub: `${gained.length} members`,
      layout: "many",
      heads: cols.map((i) => LEVEL_LABELS[i]!),
      rows: gained.map(({ before, after }) => ({
        label: `${after.name} ${after.level}`,
        cells: cols.map((i) => cell(before.figures[i]!, after.figures[i]!)),
      })),
      verdict: `${list(gained.map(({ after }) => after.name))} grew stronger`,
      notes: healed ? [healed] : [],
    };
  }
  const { before, after } = gained[0]!;
  // The weapon stays: only the strength in the blow grows.
  const hits = (after.figures[2]! - after.weapon + 30) / (before.figures[2]! - before.weapon + 30);
  const hurt = (before.figures[3]! + 30) / (after.figures[3]! + 30);
  const parts = [hits > 1 ? `Hits ${percent(hits)} harder` : "", hurt < 1 ? `hurt ${percent(hurt)} less by blows` : ""].filter(Boolean);
  const verdict = parts.join(", ") || "A little stronger";
  const own = (s: Standing) => s.figures[2]! - s.weapon + 30;
  const sums = [
    hits > 1 ? `A blow goes by the member's own damage plus 30: ${own(before)} to ${own(after)}.` : "",
    hurt < 1 ? `A blow taken goes by defence plus 30: ${before.figures[3]! + 30} to ${after.figures[3]! + 30}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const stronger = rom && t ? after.techniques.flatMap((n, i) => (n > before.techniques[i]! ? [techniqueName(rom, t, i)] : [])) : [];
  return {
    ...base,
    title: after.name,
    sub: `Level ${before.level} to ${after.level}`,
    layout: "one",
    heads: ["Before", "Now"],
    rows: LEVEL_LABELS.flatMap((label, i) =>
      before.figures[i] || after.figures[i] ? [{ label, cells: [cell(before.figures[i]!, after.figures[i]!)] }] : [],
    ),
    verdict: verdict.charAt(0).toUpperCase() + verdict.slice(1),
    notes: [healed, sums, stronger.length ? `Stronger: ${stronger.join(", ")}.` : ""].filter(Boolean),
  };
}
