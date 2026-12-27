// What the cartridge works out for a weapon, an armour, a shop and a spell caster, read from its own
// tables. Pure: ROM bytes in, plain values out; nothing of the game is stored here.
//
// An item is a 16-byte entry at $3E58C, numbered from 1 in a bag: its kind (0 a spell, 2 a weapon or
// a thing to use, 3 an ability, 4 armour, 5 a shield), its name's number, and from byte 9 a short
// script: $1E n is the to-hit roll with n added, $02 dice bonus the damage (the dice byte holds the
// count and the sides), $20 n an armour class, $21 n a shield's worth. A thing that works by being
// carried (kind 6: rings, a cloak, gauntlets, a girdle) has its script run for the bag's owner
// ($136CA): $08 n is added to the armour class, $0A n to the to-hit roll, $1D n to the damage.
// Byte 5 is how far a thing reaches, $FF for a weapon of the hand. The routines that run them:
// armour class $13810, to hit $1427E, damage $13CEC, who may use $C850, a shop's stock $CDD2 and
// $D106, spell slots $1DFA2.

const ITEMS = 0x3e58c;
const NAMES = 0x4fad2;
export const LAST_ITEM = 0xe7;
/** Item kinds, as byte 0 of an entry. */
export const Kind = { spell: 0, weapon: 2, ability: 3, armour: 4, shield: 5, worn: 6 } as const;
/** The one worn thing the game counts once however many are carried ($1372C). */
export const RING_OF_PROTECTION = 0x79;
/** Classes as the party record numbers them. */
export const Class = { cleric: 1, fighter: 2, magicUser: 3, thief: 4, dwarf: 5, elf: 6, halfling: 7 } as const;

const s8 = (v: number) => (v << 24) >> 24;

export interface Item {
  id: number;
  kind: number;
  name: string;
  /** Added to the to-hit roll; `dice` is [count, sides], [0, 0] for a thing that is no weapon. */
  hit: number;
  dice: [number, number];
  bonus: number;
  /** The armour class a suit gives (-1 for none) and what a shield takes off. */
  ac: number;
  shield: number;
  /** True for a weapon that reaches a foe who does not stand beside the party. */
  ranged: boolean;
  /** What a worn thing adds while it is carried: to the armour class, the to-hit roll and the damage. */
  worn: Worn;
}

export interface Worn {
  ac: number;
  hit: number;
  damage: number;
}

export interface Attack {
  /** Added to the d20. */
  add: number;
  least: number;
  most: number;
}

export interface Stocked {
  id: number;
  price: number;
  sell: number;
  /** The level and the step of the story from which the shop shows it. */
  level: number;
  story: number;
}

export function rules(rom: Uint8Array) {
  const r16 = (a: number) => (rom[a] << 8) | rom[a + 1];
  const r32 = (a: number) => ((rom[a] << 24) | (rom[a + 1] << 16) | (rom[a + 2] << 8) | rom[a + 3]) >>> 0;
  const text = (a: number) => {
    let s = "";
    for (; rom[a] >= 32 && rom[a] < 127 && s.length < 48; a++) s += String.fromCharCode(rom[a]);
    return s.trim();
  };
  const known = (id: number) => id >= 1 && id <= LAST_ITEM;

  function item(id: number): Item {
    const e = ITEMS + (id - 1) * 16;
    const out: Item = {
      id,
      kind: rom[e],
      name: text(NAMES + r16(NAMES + rom[e + 1] * 2)),
      hit: 0,
      dice: [0, 0],
      bonus: 0,
      ac: -1,
      shield: 0,
      ranged: false,
      worn: { ac: 0, hit: 0, damage: 0 },
    };
    const op = rom[e + 9];
    if (op === 0x1e && rom[e + 11] === 0x10 && rom[e + 12] === 2) {
      out.hit = s8(rom[e + 10]);
      out.dice = [rom[e + 13] >> 4, rom[e + 13] & 15];
      out.bonus = s8(rom[e + 14]);
    } else if (op === 0x26 && rom[e + 11] === 2) {
      // A sword that tests the foe: a number below zero names the test, and the sword then adds 1 at
      // least ($144AC on); any other number is what it adds (the sword of flames: nothing).
      out.hit = s8(rom[e + 10]) < 0 ? 1 : s8(rom[e + 10]);
      out.dice = [rom[e + 12] >> 4, rom[e + 12] & 15];
      out.bonus = s8(rom[e + 13]);
    } else if (op === 0x20) out.ac = rom[e + 10];
    else if (op === 0x21) out.shield = rom[e + 10];
    out.ranged = out.dice[0] > 0 && rom[e + 5] !== 0xff;
    if (out.kind === Kind.worn)
      // Each of these steps has one number after it; any other step ends the reading.
      for (let a = e + 9; a < e + 15; a += 2) {
        const n = s8(rom[a + 1]);
        if (rom[a] === 0x08) out.worn.ac += n;
        else if (rom[a] === 0x0a) out.worn.hit += n;
        else if (rom[a] === 0x1d) out.worn.damage += n;
        else if (rom[a] !== 0x07 && rom[a] !== 0x04) break;
      }
    return out;
  }

  /** One byte an item, one bit a class; armour to worn things have a list of their own. */
  const mayUse = (id: number, cls: number) =>
    known(id) && !!((id >= 0x68 && id <= 0x81 ? rom[0x3f620 + id - 0x68] : rom[0x3f537 + id - 1]) & (1 << cls));
  const strengthStep = (strength: number) => s8(rom[0x13cd2 + Math.min(strength, 25)]);
  const dexterityStep = (dexterity: number) => s8(rom[0x2052 + Math.min(dexterity, 18)]);

  /** What the worn things of a bag add together; a second ring of protection adds nothing. */
  function worn(bag: readonly number[]): Worn {
    const out: Worn = { ac: 0, hit: 0, damage: 0 };
    let ring = false;
    for (const id of bag) {
      if (!known(id) || rom[ITEMS + (id - 1) * 16] !== Kind.worn) continue;
      if (id === RING_OF_PROTECTION && ring) continue;
      if (id === RING_OF_PROTECTION) ring = true;
      const w = item(id).worn;
      out.ac += w.ac;
      out.hit += w.hit;
      out.damage += w.damage;
    }
    return out;
  }

  /**
   * Armour class from the bag: the best suit carried (9 with none) less the best shield less the
   * dexterity step, 9 at most, and then what worn things take off. Nothing is put on. A magic-user gets nothing from either, a thief
   * nothing from a shield or from more than leather.
   */
  function armourClass(cls: number, dexterity: number, bag: readonly number[]): number {
    let suit = 0x7f;
    let shield = 0;
    if (cls !== Class.magicUser && cls !== 0)
      for (const id of bag) {
        if (!known(id)) continue;
        const it = item(id);
        if (it.kind === Kind.armour && !(cls === Class.thief && id > 0x6b) && it.ac < suit) suit = it.ac;
        if (it.kind === Kind.shield && cls !== Class.thief && it.shield > shield) shield = it.shield;
      }
    return Math.min(9, (suit === 0x7f ? 9 : suit) - shield - dexterityStep(dexterity)) + worn(bag).ac;
  }

  /** True for something that rolls to hit and does damage. */
  const isWeapon = (id: number) => known(id) && item(id).dice[0] > 0;

  /**
   * With a weapon in hand: what is added to the d20 and the damage from least to most. Strength
   * counts for the items the routine tests by number, which leaves out the plain bow alone. The worn things of
   * `bag` count for both.
   */
  function attack(strength: number, id: number, bag: readonly number[] = []): Attack {
    const it = item(id);
    const counted = id - 1 > 0x45 && id - 1 < 0x68;
    const w = worn(bag);
    const bonus = (counted ? Math.max(0, it.bonus + strengthStep(strength)) : it.bonus) + w.damage;
    return {
      add: it.hit + (counted ? strengthStep(strength) : 0) + w.hit,
      least: it.dice[0] + bonus,
      most: it.dice[0] * it.dice[1] + bonus,
    };
  }

  /** A shop's whole list (0 armour, 1 weapons, 2 magic) at a step of the story: prices rise by a quarter a step. */
  function shopList(shop: number, story: number): Stocked[] {
    const out: Stocked[] = [];
    for (let a = r32(0xcede + shop * 4); a > 0 && a < rom.length - 8 && r32(a) && out.length < 64; a += 8) {
      if (s8(rom[a + 1]) < 0) continue;
      const buy = r16(a + 4);
      const sell = r16(a + 6);
      out.push({ id: rom[a], story: rom[a + 2], level: rom[a + 3], price: buy + (buy >> 2) * story, sell: sell - (sell >> 2) * story });
    }
    return out;
  }
  /** The level a shop counts with: the party's (for magic, its magic-users' and elves') or the story's own, whichever is more. */
  const shopLevel = (story: number, level: number) => Math.max(level, rom[0xd192 + Math.min(story, 4)]);
  const shopTitle = (shop: number) => text(r32(0xc55e + shop * 4));

  /** Spells a caster may hold of each circle, first to sixth, at a level; none for the other classes. */
  function slots(cls: number, level: number): number[] {
    const table = cls === Class.cleric ? 0x14e7c : cls === Class.magicUser ? 0x15054 : cls === Class.elf ? 0x15306 : 0;
    const most = cls === Class.elf ? 10 : 14;
    if (!table || level < 1 || level > most) return [0, 0, 0, 0, 0, 0];
    const row = r32(table + (level - 1) * 4);
    return Array.from(rom.subarray(row, row + 6));
  }

  return { item, known, mayUse, strengthStep, dexterityStep, worn, armourClass, isWeapon, attack, shopList, shopLevel, shopTitle, slots };
}
export type Rules = ReturnType<typeof rules>;
