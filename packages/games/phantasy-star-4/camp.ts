// The lists of the game's own menu (Start): the item, technique, skill or piece of gear under the cursor,
// what it does now and what each member would have after it. And the same sums for a battle's cures and
// strengthening techniques. Pure; reads the ROM and work RAM only.
//
// Read from the cartridge's own menu code (US, revision 00): the window's number at $EC90 says which list is
// open (group $689C0), its cursors are single bytes at $EC9F, $ECA0 and $ECA1, the page of a long list at
// $E206, the shown techniques and skills at $E210, the gear one member can wear at $E380 and the four pieces
// the Equip menu is about to set at $E300.

import { s16, u16, u32 } from "../shared/bytes.ts";
import { gearTraits, healing } from "./abilities.ts";
import { modeOf, partyOf, RECORD, RECORD_BYTES, routineOf } from "./bot/read.ts";
import { MODE_MAP } from "./map.ts";
import { itemAt, itemName, skillAt, skillName, techAt, techName, titled, type Ability } from "./romdata.ts";
import {
  ATTACK_AT,
  ATTRIBUTE_AT,
  BAG,
  BAG_SIZE,
  DEFENCE_AT,
  isAndroid,
  itemWords,
  MAGIC_DEFENCE_AT,
  SKILLS_AT,
  USES_AT,
  words,
} from "./sheets.ts";
import { compareGear, markBest, type Comparison } from "./shop.ts";
import { memberName } from "./panels.ts";

/** What one member has now and after a cure or a strengthening technique. */
export interface Outcome {
  id: number;
  /** "HP", "TP" or the figure's name. */
  figure: string;
  now: number;
  after: number;
  /** The most it can be (HP and TP). */
  most?: number;
  /** The amount varies a little: `after` is the middle. */
  about?: true;
  /** It changes nothing for this member, and why ("Full", "Down"). */
  none?: string;
  /** A state it ends ("Poison cured"), in place of figures. */
  says?: string;
  /** The member under the cursor. */
  aimed?: true;
}

const DOWN = 0x44;
const name = (ram: Uint8Array, id: number): string => titled(memberName(ram, id));

/**
 * What `a` does to each of `ids`: `strength` is the figure it heals or strengthens by (the user's own, or an
 * item's). `menu`: used from the game's menu, where androids take no cure but the skills' and their own.
 * Empty when the game gives no sum for it (or none that was read in its code).
 */
export function outcomesOf(ram: Uint8Array, ids: readonly number[], a: Ability, strength: number, menu: boolean): Outcome[] {
  return ids.flatMap((id): Outcome[] => {
    const base = RECORD + id * RECORD_BYTES;
    const status = ram[base + 0x16]!;
    const now = Math.max(0, s16(ram, base + 0x0e));
    const most = u16(ram, base + 0x10);
    const down = now === 0 || (status & DOWN) !== 0;
    const hp = { id, figure: "HP", now, after: now, most };
    const android = isAndroid(ram, id);
    // Targets 4 and 5 pass androids by, 6 and 7 are for them alone.
    if ((a.target === 4 || a.target === 5) && android) return [{ ...hp, none: "Nothing for an android" }];
    if ((a.target === 6 || a.target === 7) && !android) return [{ ...hp, none: "For androids only" }];
    const cures = (bit: number, was: string, well: string): Outcome[] => [
      down ? { ...hp, none: "Down" } : status & bit ? { ...hp, says: was } : { ...hp, none: well },
    ];
    switch (a.effect) {
      case 15:
      case 18: {
        const tp = a.effect === 15;
        const have = tp ? { id, figure: "TP", now: u16(ram, base + 0x12), after: 0, most: u16(ram, base + 0x14) } : hp;
        if (down) return [{ ...have, after: have.now, none: "Down" }];
        if (tp && !have.most) return [{ ...have, none: "Has no TP" }];
        if (have.now >= have.most) return [{ ...have, after: have.now, none: `${have.figure} full` }];
        const gives = healing(strength, a.power, menu);
        const after = Math.min(have.most, have.now + gives.middle);
        return [{ ...have, after, ...(have.now + gives.low < have.most ? { about: true as const } : {}) }];
      }
      case 19:
        return cures(1, "Poison cured", "Not poisoned");
      case 20:
        return cures(2, "Paralysis cured", "Not paralysed");
      case 21:
        // From the menu a quarter of the most; what a battle gives was not read.
        if (!down) return [{ ...hp, none: "Not down" }];
        return [menu ? { ...hp, now: 0, after: most >> 2 } : { ...hp, says: "Back on their feet" }];
      case 22:
        return [down || (menu && android && now < most) ? { ...hp, now: down ? 0 : now, after: most } : { ...hp, none: "Not down" }];
      case 9:
      case 10:
      case 11:
      case 12: {
        // Counted from the figure as it is without battle changes, so a second one adds nothing.
        const [figure, at, wide] = (
          {
            9: ["Attack", ATTACK_AT, true],
            10: ["Defence", DEFENCE_AT, true],
            11: ["Magic def.", MAGIC_DEFENCE_AT, true],
            12: ["Agility", ATTRIBUTE_AT.agility, false],
          } as const
        )[a.effect];
        const read = (off: number) => (wide ? u16(ram, off) : ram[off]!);
        const has = read(base + at);
        const after = read(base + at - (wide ? 2 : 1)) + strength;
        const row = { id, figure, now: has, after: wide ? after : after & 255 };
        return [down ? { ...row, none: "Down" } : row.after === has ? { ...row, none: "No more than now" } : row];
      }
      default:
        return [];
    }
  });
}

/** Whom an ability reaches, as member numbers: the user alone, or the whole party. */
export const reach = (a: Ability, user: number, party: readonly number[]): readonly number[] => (a.target === 3 ? [user] : party);

export interface CampView {
  kind: "item" | "equip" | "remove" | "technique" | "skill";
  title: string;
  /** What it does, in words. */
  text: string;
  /** Beside the title: how many there are, what it costs or how many uses are left. */
  has: string;
  /** The user of a technique or skill, and what is left after it: "Rune: TP 136, then 133". */
  pays?: string;
  /** False when it cannot be paid for. */
  enough: boolean;
  /** Gear: what it changes, the member whose menu is open first (`chosen`). */
  members: Comparison[];
  chosen?: string;
  /** A cure: what each member has now and after. */
  results: Outcome[];
}

const ROUTINE_MENU = 4;
const GROUP = 0x689c0;
const PAGE = 0xe206;
const LISTED = 0xe210;
const WEARABLE = 0xe380;
const ABOUT_TO_WEAR = 0xe300;
const EQUIP_PAGE = 0xe3e4;
const EQUIP_COUNT = 0xe3a8;
const EQUIP_MEMBER = 0xe3f2;
const EQUIP_FLAGS = 0xe3fd;
const within = (n: number, from: number, to: number): boolean => n >= from && n <= to;

/** The thing under the cursor of the game's menu, or null when no such list is open. */
export function campView(rom: Uint8Array, ram: Uint8Array, guide = true): CampView | null {
  if (modeOf(ram) !== MODE_MAP || routineOf(ram) !== ROUTINE_MENU || u32(ram, 0xec94) !== GROUP || !(ram[0xec9b]! & 1)) return null;
  const window = u16(ram, 0xec90);
  const [first, second, third] = [ram[0xec9f]!, ram[0xeca0]!, ram[0xeca1]!];
  const party = partyOf(ram);
  const androids = party.some((id) => isAndroid(ram, id));
  const aim = (results: Outcome[]): Outcome[] => results.map((r) => (r.id === party[third] ? { ...r, aimed: true as const } : r));
  const view = (v: Partial<CampView> & Pick<CampView, "kind" | "title">): CampView => ({
    text: "",
    has: "",
    enough: true,
    members: [],
    results: [],
    ...v,
  });
  const compare = (id: number): Comparison[] => {
    const members = party.map((m) => compareGear(rom, ram, m, id));
    markBest(members);
    return members;
  };

  if (within(window, 0x07, 0x33)) {
    const id = ram[BAG + 8 * u16(ram, PAGE) + first]!;
    if (!id || id > 160) return null;
    const item = itemAt(rom, id);
    const gear = within(item.kind, 1, 7);
    const count = ram.subarray(BAG, BAG + BAG_SIZE).filter((x) => x === id).length;
    // Only things used up do anything from the menu; gear's powers are for battle. The two the guild's jobs
    // ask for are cures in name only.
    const results = item.kind === 8 && id !== 145 && id !== 147 ? outcomesOf(ram, party, item.use, item.use.cost, true) : [];
    return view({
      kind: "item",
      title: itemName(rom, id),
      text: gear ? gearTraits(item) : itemWords(item, id, androids, guide),
      has: `${count} in the bag`,
      members: gear ? compare(id) : [],
      results: within(window, 0x30, 0x33) ? aim(results) : results,
    });
  }

  const tech = within(window, 0x51, 0x64);
  if (tech || within(window, 0x80, 0x8b)) {
    const user = party[first];
    const id = ram[LISTED + 8 * u16(ram, PAGE) + second]!;
    if (user === undefined || !id || id > (tech ? 40 : 54)) return null;
    const base = RECORD + user * RECORD_BYTES;
    const a = tech ? techAt(rom, id) : skillAt(rom, id);
    // The menu heals by the figure with gear but without battle changes, one byte before the battle's own.
    const own = [0, ATTRIBUTE_AT.strength, ATTRIBUTE_AT.mental, ATTRIBUTE_AT.agility, ATTRIBUTE_AT.dexterity];
    const strength = ram[base + (own[tech ? 2 : a.cost & 0x7f] ?? ATTRIBUTE_AT.mental) - 1]!;
    const at = Array.from(ram.subarray(base + SKILLS_AT, base + SKILLS_AT + 8)).indexOf(id);
    const have = tech ? u16(ram, base + 0x12) : at < 0 ? 0 : ram[base + USES_AT + at * 2]!;
    const cost = tech ? a.cost : 1;
    const usable = (a.where & 2) !== 0;
    const results = usable ? outcomesOf(ram, reach(a, user, party), a, strength, true) : [];
    const targets = tech ? within(window, 0x61, 0x64) : within(window, 0x88, 0x8b);
    return view({
      kind: tech ? "technique" : "skill",
      title: tech ? techName(rom, id) : skillName(rom, id),
      text: `${words(a, strength, androids)}${usable ? "" : ". Only in battle"}`,
      has: tech ? `${cost} TP` : `${have} left`,
      enough: have >= cost,
      ...(usable
        ? {
            pays:
              have < cost
                ? `${name(ram, user)} has ${tech ? `only ${have} TP` : "no use left"}`
                : `${name(ram, user)}: ${tech ? `TP ${have}, then ${have - cost}` : `${have - cost} left after it`}`,
          }
        : {}),
      results: targets ? aim(results) : results,
    });
  }

  const taking = window === 0xc0;
  if (taking || within(window, 0x98, 0xbf)) {
    const member = u16(ram, EQUIP_MEMBER);
    if (!party.includes(member)) return null;
    const worn = Array.from(ram.subarray(RECORD + member * RECORD_BYTES + 0x4c, RECORD + member * RECORD_BYTES + 0x50));
    const setting = Array.from(ram.subarray(ABOUT_TO_WEAR, ABOUT_TO_WEAR + 4));
    if (taking) {
      // The same window lists what is worn while the cursor is elsewhere; only with the cursor on it can a piece come off.
      const flags = ram[EQUIP_FLAGS]!;
      const open = ram[0xec9a]! >= (u16(ram, 0xe3f0) === 1 ? 6 : 7);
      const slot = [2, 0, 1, 3][third];
      if (flags & 2 || !(flags & 1 || open) || slot === undefined || !worn[slot]) return null;
      const off = worn.map((piece, i) => (i === slot ? 0 : piece));
      return view({
        kind: "remove",
        title: itemName(rom, worn[slot]!),
        text: "Taken off, it goes into the bag",
        has: "",
        chosen: memberName(ram, member),
        members: [compareGear(rom, ram, member, 0, off)],
      });
    }
    const n = 8 * u16(ram, EQUIP_PAGE) + second;
    const id = n < u16(ram, EQUIP_COUNT) ? ram[WEARABLE + n]! : 0;
    if (!id || id > 160) return null;
    const item = itemAt(rom, id);
    // The hand the game asks for: its own four pieces, when they are the worn ones with this one put in.
    const asked = setting.includes(id) && setting.every((piece, i) => piece === id || piece === worn[i] || !piece) ? setting : undefined;
    const members = compare(id);
    const at = party.indexOf(member);
    if (asked) members[at] = { ...compareGear(rom, ram, member, id, asked), best: members[at]!.best };
    return view({
      kind: "equip",
      title: itemName(rom, id),
      text: gearTraits(item),
      has: `${ram.subarray(BAG, BAG + BAG_SIZE).filter((x) => x === id).length} in the bag`,
      chosen: memberName(ram, member),
      members: [members[at]!, ...members.filter((_, i) => i !== at)],
    });
  }
  return null;
}
