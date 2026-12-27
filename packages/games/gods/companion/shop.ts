// The shop: everything on its shelf, what each thing does and what buying it changes. The figures are the
// game's own, from work RAM and the cartridge; the words are ours. No page in here.
import type { CompareCell, CompareRow, CompareTable } from "../../shared/comparetable.ts";
import { s16, u16, u32 } from "../../shared/bytes.ts";

/** Weapons and familiars are numbered from here on; below it are the things of the item table. */
export const WEAPON = 0xc0;
const WEAPONS = 11;
/** The three places a weapon can be carried in, and the weapons' records ($12D04). */
const HANDS = [0xef8c, 0xf01e, 0xf0b0];
const RECORD = 0xf552;
/** The item table: ten bytes each, and where its names start in the cartridge ($14780). */
const ITEMS = 0xf8c2;
const NAMES = 0xf160;
const FULL = 24;
const EXIT = 17;

export interface Weapon {
  id: number;
  name: string;
  base: number;
  power: number;
}
export interface Kit {
  hands: (Weapon | null)[];
  gold: number;
  energy: number;
  lives: number;
  /** What a hit of the familiar takes, and what it can take itself; null without one. */
  familiar: { life: number; harm: number } | null;
  shield: boolean;
  bag: number[];
  /** The marked slot: a purchase never goes there ($861E). */
  marked: number;
  arc: string;
  /** The firepower this level expects ($1274A). */
  want: number;
}

/** The cartridge these addresses were read from: its weapon and stock tables are where they should be. */
export const known = (rom: Uint8Array): boolean => rom.length > 0x12d08 && u32(rom, 0x12d04) === 0xfffff552 && u32(rom, 0x8d76) === 0x8da6;

const text = (from: Uint8Array, at: number): string => {
  let out = "";
  for (let i = at; i < at + 40 && from[i]; i++) out += String.fromCharCode(from[i]!);
  return out.trim();
};
const record = (id: number) => RECORD + 0x50 * id;

export function name(rom: Uint8Array, ram: Uint8Array, id: number): string {
  if (id >= WEAPON) return id < WEAPON + WEAPONS ? text(ram, record(id - WEAPON) + 0x20) : "";
  const names = u32(ram, NAMES);
  return names > 0 && names < rom.length ? text(rom, names + s16(ram, ITEMS + id * 10 + 8)) : "";
}
export const price = (ram: Uint8Array, id: number): number =>
  id >= WEAPON ? u16(ram, record(id - WEAPON) + 0x4a) : u16(ram, ITEMS + id * 10 + 6);

function weapon(ram: Uint8Array, id: number): Weapon | null {
  if (id >= WEAPONS) return null;
  const at = record(id);
  return { id, name: text(ram, at + 0x20), base: u16(ram, at + 6), power: u16(ram, at + 8) };
}

export function kit(ram: Uint8Array): Kit {
  const life = s16(ram, 0xf156);
  const second = s16(ram, 0xf53c);
  return {
    hands: HANDS.map((at) => weapon(ram, u16(ram, at))),
    gold: u32(ram, 0xf296),
    energy: Math.max(0, s16(ram, 0xef3e)),
    lives: u16(ram, 0xf1cc),
    familiar: life < 0 ? null : { life, harm: u16(ram, 0xf158) },
    shield: u16(ram, 0xef5a) !== 0,
    bag: [0, 2, 4, 6].map((i) => s16(ram, 0xf22e + i)),
    marked: u16(ram, 0xf236),
    arc: second === -1 ? "close" : second === -10 ? "wide" : "normal",
    want: u16(ram, 0xf362),
  };
}

/** What the game counts as firepower ($12CC6). */
export function firepower(k: Kit): number {
  let sum = 0;
  for (const w of k.hands) {
    if (!w) continue;
    const more = w.power - w.base;
    sum += w.base * (1 + Math.min(2, Math.max(0, more))) + Math.max(0, more - 2);
  }
  return sum;
}
/** Every hit takes this much more while the weapons are weaker than the level expects ($132A6). */
export const help = (k: Kit): number => Math.max(0, (k.want - firepower(k)) >> 3);

export interface Shot {
  harm: number;
  /** Thrown at one press, and in the air at most. */
  thrown: number;
  flying: number;
  /** It goes on through what it hits ($132BC). */
  on: boolean;
}
export function shot(ram: Uint8Array, k: Kit, w: Weapon): Shot {
  const at = record(w.id);
  // $12C3E: the throws. The bomb and the flame ($13188, $12C7E) do not grow in number.
  const grows = ![4, 5, 8, 9].includes(u32(ram, at + 0x10));
  const thrown = grows ? Math.min(3, Math.max(1, w.power - w.base + 1)) : 1;
  return { harm: w.power + help(k), thrown, flying: thrown * Math.max(1, u16(ram, at + 10)), on: ram[at + 0x49] === 0 };
}

/** The place a new weapon goes to ($12D30). */
function handFor(ram: Uint8Array, k: Kit, id: number): number {
  if (id === 2) return 2;
  if (u16(ram, record(id)) === 0) return 0;
  if (!k.hands[1]) return 1;
  if (!k.hands[2]) return 2;
  return k.hands[1].power >= k.hands[2].power ? 2 : 1;
}

interface Bought {
  after: Kit;
  /** The weapon that goes, and what the shop gives for it. */
  gone: Weapon | null;
  back: number;
  /** No slot for it: the shop takes no money. */
  full: boolean;
}
/** What the shop does with a purchase ($85B8, $868E), on a copy. */
export function buy(ram: Uint8Array, k: Kit, id: number): Bought {
  const after: Kit = { ...k, hands: k.hands.map((w) => w && { ...w }), bag: [...k.bag], familiar: k.familiar && { ...k.familiar } };
  const out: Bought = { after, gone: null, back: 0, full: false };
  const cost = price(ram, id);
  if (id >= WEAPON) {
    const n = id - WEAPON;
    const hand = handFor(ram, k, n);
    const there = k.hands[hand];
    // The money back is worked out from the place, even where the same weapon only grows.
    if (there && there.id !== n) out.back = ((there.power - there.base + 1) * price(ram, WEAPON + there.id)) >> 1;
    const same = after.hands.find((w) => w?.id === n);
    if (same) same.power++;
    else {
      out.gone = there ?? null;
      const w = weapon(ram, n)!;
      after.hands[hand] = { ...w, power: w.base };
    }
    after.gold += out.back - cost;
    return out;
  }
  const grow = (by: number) => {
    for (const w of after.hands) if (w) w.power += by;
  };
  const feed = (by: number) => {
    const sum = after.energy + by;
    after.energy = Math.min(FULL, sum);
    if (after.familiar && sum > FULL) after.familiar.life += (sum - FULL) * 32;
  };
  const eats: Record<number, number> = { 0x00: 12, 0x23: 24, 0x46: 2, 0x47: 4, 0x48: 3 };
  if (id in eats) feed(eats[id]!);
  else if (id === 0x02) grow(1);
  else if (id === 0x03) grow(2);
  else if (id === 0x25) after.shield = true;
  else if (id === 0x27) after.familiar = k.familiar ? { life: k.familiar.life + 1000, harm: k.familiar.harm + 1 } : { life: 1000, harm: 4 };
  else if (id === 0x29 && after.familiar) after.familiar.harm += 2;
  else if (id === 0x2a) after.lives++;
  else if (id === 0x33) after.arc = "normal";
  else if (id === 0x34) after.arc = "close";
  else if (id === 0x35) after.arc = "wide";
  else if (id !== 0x28) {
    const free = after.bag.findIndex((held, slot) => held < 0 && slot !== k.marked);
    if (free < 0) {
      out.full = true;
      return out;
    }
    after.bag[free] = id;
  }
  after.gold -= cost;
  return out;
}

/** A few words for the list, and a sentence for the page of one thing. */
const DOES: Record<number, [string, string]> = {
  0x00: ["+12 energy", "Half the energy bar. What is too much goes to a familiar."],
  0x02: ["+1 all weapons", "Each weapon you carry hits harder and throws one more, up to 3."],
  0x03: ["+2 all weapons", "Each weapon you carry hits harder by 2 and throws up to 3."],
  0x23: ["Full energy", "Fills the energy bar. What is too much goes to a familiar."],
  0x24: ["Kills all near", "Use it when you like. It kills what it meets, and takes 50 from a guardian."],
  0x25: ["Half the harm", "What hurts you takes half, until this world ends."],
  0x26: ["Safe 15 seconds", "Use it when you like. Nothing hurts you, and what comes close dies, but no guardian."],
  0x27: ["Fights with you", "It flies beside you and hits what comes near."],
  0x28: ["Familiar faster", "The familiar flies faster."],
  0x29: ["Familiar +2 harm", "The familiar hits harder."],
  0x2a: ["+1 life", "One more life."],
  0x2c: ["Stops all 10 sec", "Use it when you like. Monsters stand still for 10 seconds."],
  0x33: ["Normal spread", "How 2 or 3 thrown together part from each other."],
  0x34: ["Close spread", "2 or 3 thrown together stay close, so more of them hit one monster."],
  0x35: ["Wide spread", "2 or 3 thrown together go up, ahead and down."],
  0x46: ["+2 energy", ""],
  0x47: ["+4 energy", ""],
  0x48: ["+3 energy", ""],
};

export interface Offer {
  id: number;
  name: string;
  price: number;
  does: string;
  /** Better than what it replaces. */
  good: boolean;
  on: boolean;
}
export interface Shop {
  offers: Offer[];
  /** In the stock, but dearer than the gold in hand: the game leaves them out and never says so. */
  dear: { name: string; price: number }[];
  /** The weapons in hand, by name. */
  hands: string[];
  /** Cheap things that found no room: the shelf holds 17. */
  crowded: string[];
}

/** What the thing under the cursor is, or -1 on the way out. */
export function pointed(ram: Uint8Array): number {
  const slot = u16(ram, 0xeee0);
  const at = slot + u16(ram, 0xf294);
  return slot < EXIT && at < u16(ram, 0xf2a2) ? u16(ram, 0x0894 + at * 2) : -1;
}

const worth = (s: Shot) => s.harm * s.flying;
function offer(rom: Uint8Array, ram: Uint8Array, k: Kit, id: number, on: boolean): Offer {
  const line = { id, name: name(rom, ram, id), price: price(ram, id), on };
  if (id < WEAPON) return { ...line, does: DOES[id]?.[0] ?? "", good: false };
  const { after, gone } = buy(ram, k, id);
  const is = shot(ram, after, after.hands.find((w) => w?.id === id - WEAPON)!);
  const before = gone ?? k.hands.find((w) => w?.id === id - WEAPON);
  return { ...line, does: `Harm ${is.harm}, ${is.flying} fly`, good: !before || worth(is) > worth(shot(ram, k, before)) };
}

export function shop(rom: Uint8Array, ram: Uint8Array): Shop {
  const k = kit(ram);
  const count = Math.min(30, u16(ram, 0xf2a2));
  const first = u16(ram, 0xf294);
  const ids = Array.from({ length: count }, (_, i) => u16(ram, 0x0894 + i * 2));
  const at = pointed(ram);
  const crowded = ids.slice(0, first).map((id) => name(rom, ram, id));
  const offers = ids.slice(first).map((id) => offer(rom, ram, k, id, id === at));
  // $8BF0: the stock of this shop; $8C62: what was bought here is gone.
  const level = u16(ram, 0xeef8);
  const table = u16(ram, 0xef7e) ? 0x8d96 + level * 4 : 0x8d76 + (level * 2 + u16(ram, 0xf214) - 1) * 4;
  const list = u32(rom, table);
  const dear: Shop["dear"] = [];
  for (let i = 0; i < 30 && list > 0 && list < rom.length - 64; i++) {
    const id = u16(rom, list + i * 2);
    if (id === 0xffff) break;
    // No potion for weapons without a weapon, and nothing for a familiar without one ($8C6A).
    if ((k.hands.every((w) => !w) && (id === 0x02 || id === 0x03)) || (!k.familiar && (id === 0x28 || id === 0x29))) continue;
    if (price(ram, id) > k.gold && !ids.includes(id)) dear.push({ name: name(rom, ram, id), price: price(ram, id) });
  }
  return { offers, dear: dear.sort((a, b) => a.price - b.price), crowded, hands: k.hands.flatMap((w) => (w ? [w.name] : [])) };
}

export interface GodsCompare extends CompareTable {
  id: number;
}
const cell = (now: number | string, after: number | string, up = 1): CompareCell => ({
  now: String(now),
  after: String(after),
  dir: typeof now === "number" && typeof after === "number" ? Math.sign(after - now) * up : 0,
});
const row = (label: string, now: number | string, after: number | string): CompareRow => ({ label, cells: [cell(now, after)] });

/** One thing of the shop, before and after. */
export function compare(rom: Uint8Array, ram: Uint8Array, id: number): GodsCompare | null {
  const title = name(rom, ram, id);
  if (!title) return null;
  const k = kit(ram);
  const { after, gone, back, full } = buy(ram, k, id);
  const cost = price(ram, id);
  const short = cost > k.gold;
  const rows: CompareRow[] = [];
  const notes: string[] = [];
  let sub = "";
  const weaponRows = (now: Weapon | null | undefined, then: Weapon, label: string) => {
    const a = now ? shot(ram, k, now) : null;
    const b = shot(ram, after, then);
    rows.push(row(`${label}arm per hit`, a?.harm ?? 0, b.harm));
    return { a, b };
  };
  if (id >= WEAPON) {
    const had = k.hands.find((w) => w?.id === id - WEAPON);
    const { a, b } = weaponRows(gone ?? had, after.hands.find((w) => w?.id === id - WEAPON)!, "H");
    rows.push(row("Thrown at once", a?.thrown ?? 0, b.thrown), row("Can fly at once", a?.flying ?? 0, b.flying));
    const go = (s: Shot) => (s.on ? "flies on" : "stops");
    rows.push({
      label: "After a hit",
      cells: [{ now: a ? go(a) : "", after: go(b), dir: a ? Number(b.on) - Number(a.on) : 0 }],
    });
    sub = had ? "You have it: one more makes it stronger" : gone ? `Takes the place of your ${gone.name}` : "You have room for it";
    if (back) notes.push(`${gone ? `Your ${gone.name} brings` : "The shop also gives you"} ${back} gold back.`);
  } else {
    if ([0x02, 0x03].includes(id))
      for (const [i, w] of k.hands.entries()) {
        if (!w) continue;
        const { a, b } = weaponRows(w, after.hands[i]!, `${w.name}: h`);
        rows.push(row(`${w.name}: can fly`, a!.flying, b.flying));
      }
    if (id in { 0x00: 1, 0x23: 1, 0x46: 1, 0x47: 1, 0x48: 1 }) rows.push(row(`Energy, of ${FULL}`, k.energy, after.energy));
    if (after.lives !== k.lives) rows.push(row("Spare lives", k.lives, after.lives));
    if (after.familiar && (after.familiar.harm !== k.familiar?.harm || after.familiar.life !== k.familiar?.life)) {
      rows.push(row("Familiar: harm per hit", k.familiar?.harm ?? 0, after.familiar.harm));
      rows.push(row("Familiar: can take", k.familiar?.life ?? 0, after.familiar.life));
    }
    if ([0x33, 0x34, 0x35].includes(id)) rows.push(row("Spread", k.arc, after.arc));
    if (after.arc === k.arc && [0x33, 0x34, 0x35].includes(id)) notes.push("You have this one now.");
    if (id === 0x25 && k.shield) notes.push("You have one now. Two do no more than one.");
    if (after.bag.some((held, i) => held !== k.bag[i]) || full) {
      sub = "You carry it until you use it";
      rows.push({
        label: "Slots free, of 4",
        cells: [{ ...cell(k.bag.filter((x) => x < 0).length, after.bag.filter((x) => x < 0).length), plain: true, dir: 0 }],
      });
    }
    if (k.energy >= FULL && rows[0]?.label.startsWith("Energy"))
      notes.push(
        k.familiar ? "Your energy is full: all of it goes to the familiar." : "Your energy is full: this does nothing for you now.",
      );
    else if (DOES[id]?.[1]) notes.push(DOES[id][1]);
  }
  const money = { ...cell(k.gold, short ? k.gold : after.gold), dir: 0 };
  rows.push({ label: "Gold", cells: [money] });
  if ((id >= WEAPON || id === 0x02 || id === 0x03) && help(k) + help(after) > 0)
    notes.push(`The game helps weak weapons in secret: +${help(k)} on every hit now, +${help(after)} after.`);
  const verdict = short
    ? `You need ${cost - k.gold} more gold.`
    : full
      ? "No room. The marked slot does not count. Your gold stays."
      : `${after.gold} gold left.`;
  return {
    id,
    title,
    sub,
    price: `Costs ${cost}`,
    purse: `Gold ${k.gold}`,
    short,
    layout: "one",
    heads: ["Now", "After"],
    rows,
    verdict,
    tone: short || full ? -1 : 1,
    notes,
  };
}

/** What the hero carries, for the page outside a shop. */
export function carried(rom: Uint8Array, ram: Uint8Array): { id: number; name: string; does: string }[] {
  const k = kit(ram);
  const lines = k.hands.flatMap((w) => {
    if (!w) return [];
    const s = shot(ram, k, w);
    return [{ id: WEAPON + w.id, name: w.name, does: `Harm ${s.harm} a hit, up to ${s.flying} fly, ${s.on ? "fly on" : "stop"}` }];
  });
  if (k.familiar) lines.push({ id: 0x27, name: "Familiar", does: `Harm ${k.familiar.harm}, can take ${k.familiar.life}` });
  for (const id of k.bag)
    if (id >= 0 && id < 0x82) lines.push({ id, name: name(rom, ram, id), does: DOES[id]?.[0] ?? "To carry somewhere" });
  return lines;
}
