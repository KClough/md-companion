// US Genesis cartridge. The inventory and stock tables and equipment rules come from
// jon13doe/SEGA_ps2_disasm (ps2.asm: Win_StoreInventory, SetCharEquipment,
// $ADBE, $AC42 and CheckIfDoublePrice).
import { u16, u32 } from "../shared/bytes.ts";

const STOCK = 0x1160e;
const ITEMS = 0x12d68;
const FOOTWEAR = 0xae1c;
const slots = ["Head", "Right hand", "Left hand", "Body", "Feet"];
const kinds = ["Item", "Headgear", "One-handed", "Two-handed", "Body armour", "Footwear"];
const stats = ["Attack", "Defence", "Agility"] as const;

export interface ShopChange {
  stat: (typeof stats)[number];
  now: number;
  after: number;
  difference: number;
}

export interface ShopOption {
  slot: string;
  replaces: string[];
  changes: ShopChange[];
}

export interface ShopMember {
  name: string;
  canUse: boolean;
  inventoryFull: boolean;
  options: ShopOption[];
}

export interface ShopView {
  id: number;
  name: string;
  kind: string;
  price: number;
  meseta: number;
  affordable: boolean;
  members: ShopMember[];
}

function record(id: number): number {
  return ITEMS + id * 16;
}

export function itemName(rom: Uint8Array, id: number): string {
  if (!id) return "Empty";
  const at = record(id);
  let name = "";
  for (const code of rom.subarray(at, at + 10)) {
    if (code === 0xc4) break;
    if (code >= 11 && code <= 36) name += String.fromCharCode(65 + code - 11);
    else if (code >= 37 && code <= 62) name += String.fromCharCode(97 + code - 37);
    else if (code >= 1 && code <= 10) name += String.fromCharCode(48 + code - 1);
    else if (code === 0x46) name += "-";
    else if (code === 0) name += " ";
    else return "";
  }
  return name.trim();
}

function memberName(ram: Uint8Array, base: number): string {
  return Array.from(ram.subarray(base + 0x38, base + 0x40), (c) => (c >= 0x27 && c <= 0x40 ? String.fromCharCode(c + 26) : " "))
    .join("")
    .trim();
}

function kindOf(rom: Uint8Array, id: number): number {
  return rom[record(id) + 12] & 7;
}

/** The five equipment bytes contain one item per slot. A two-handed weapon is entered
 * in both hand bytes; SetCharEquipment adds its bonuses twice. This matches the
 * game's status totals, including the additive agility increase from footwear. */
function bonuses(rom: Uint8Array, worn: number[]): number[] {
  let attack = 0;
  let defence = 0;
  for (const id of worn) {
    if (!id) continue;
    attack += rom[record(id) + 14];
    defence += rom[record(id) + 15];
  }
  const feet = worn[4];
  return [attack, defence, feet >= 0x3f && feet <= 0x46 ? rom[FOOTWEAR + feet - 0x3f] : 0];
}

function comparison(rom: Uint8Array, ram: Uint8Array, base: number, worn: number[], id: number, target: number[]): ShopOption {
  const next = worn.slice();
  const removed = new Set<number>();
  for (const slot of target) {
    if ((slot === 1 || slot === 2) && kindOf(rom, next[slot]) === 3) {
      // Replacing either half of an existing two-handed weapon clears both hands.
      removed.add(1);
      next[1] = 0;
      next[2] = 0;
    } else if (next[slot]) {
      removed.add(slot);
    }
    next[slot] = id;
  }

  const beforeBonus = bonuses(rom, worn);
  const afterBonus = bonuses(rom, next);
  const before = [u16(ram, base + 0x1c), u16(ram, base + 0x1e), u16(ram, base + 0x14)];
  // The menu removes the previous bonuses and adds the new ones before drawing
  // the status figures. Recalculate from the current figures, not initial stats.
  return {
    slot: target.length === 2 ? "Both hands" : slots[target[0]],
    replaces: removed.size ? Array.from(removed, (slot) => itemName(rom, worn[slot])) : ["Empty"],
    changes: stats.map((stat, i) => {
      const after = (before[i] - beforeBonus[i] + afterBonus[i]) & 0xffff;
      return { stat, now: before[i], after, difference: after - before[i] };
    }),
  };
}

function shopReads(rom: Uint8Array | null): rom is Uint8Array {
  return !!rom && rom.length === 0xc0000 && u32(rom, 0xf962) === ITEMS && u32(rom, 0x105c8) === STOCK;
}
/** The thing under the cursor of a shop's list, or 0 while no list is up. */
function underCursor(ram: Uint8Array, rom: Uint8Array): number {
  if ((ram[0xf600] & 0x1c) !== 0x10 || u16(ram, 0xde10) !== 0 || u16(ram, 0xde54) !== 0x28 || u16(ram, 0xde56) !== 2) return 0;
  const row = ram[0xde50];
  const stock = u16(ram, 0xf766);
  const id = stock >= 22 || row >= 6 ? 0 : rom[STOCK + 6 * stock + row];
  return id > 0x7f ? 0 : id;
}
/** Dezolis asks double of a leader in the Magic Cap. */
function priceOf(ram: Uint8Array, rom: Uint8Array, id: number): number {
  return u16(rom, record(id) + 10) * (u16(ram, 0xc658) && ram[0xc020] === 0x29 ? 2 : 1);
}

export interface ToolView {
  name: string;
  effect: string;
  price: number;
  meseta: number;
  held: number;
  members: { name: string; hp: number; max: number; result: string; good: boolean; bag: number }[];
}
/** What each cure and pipe does: the routines from $9FC0 on ($9FFE and $A00A hold the amounts), pipes from $A200. */
const EFFECTS: Record<number, string> = {
  0x0e: "Takes the party back to a town.",
  0x0f: "Takes the party out of a dungeon.",
  0x10: "Keeps foes away for a while.",
  0x13: "Fills one member's HP.",
  0x14: "Cures poison.",
  0x15: "Fills everyone's HP.",
  0x16: "Revives one member with full HP.",
};
/** A tool shop's list: what the thing under the cursor would do for each member now. */
export function toolView(ram: Uint8Array, rom: Uint8Array | null): ToolView | null {
  if (ram.length < 0x10000 || u16(ram, 0xf760) !== 7 || !shopReads(rom)) return null;
  const id = underCursor(ram, rom);
  if (id < 0x0e || id > 0x16) return null;
  const heals = id === 0x11 ? u16(rom, 0x9ffe) : id === 0x12 ? u16(rom, 0xa00a) : id === 0x13 || id === 0x15 ? 9999 : 0;
  let held = 0;
  const members = bases(ram).map((base) => {
    const down = !u16(ram, base + 2);
    const hp = u16(ram, base + 2);
    const max = u16(ram, base + 4);
    for (let k = 0; k < 16; k++) if ((ram[base + 0x28 + k] & 0x7f) === id) held++;
    const gain = Math.min(heals, max - hp);
    const result = heals
      ? down
        ? "Fallen"
        : gain
          ? `+${gain} HP`
          : "Full"
      : id === 0x14
        ? ram[base] & 0x40
          ? "Cures poison"
          : "No poison"
        : id === 0x16
          ? down
            ? `Revives, ${max} HP`
            : "Alive"
          : "";
    return {
      name: memberName(ram, base),
      hp,
      max,
      result,
      good: result.startsWith("+") || /^(Cures|Revives)/.test(result),
      bag: ram[base + 0x27],
    };
  });
  return {
    name: itemName(rom, id),
    effect: EFFECTS[id] ?? `Gives one member up to ${heals} HP.`,
    price: priceOf(ram, rom, id),
    meseta: u32(ram, 0xc620),
    held,
    members,
  };
}

export interface CloneView {
  meseta: number;
  /** All of them together. */
  total: number;
  members: { name: string; level: number; hp: number; max: number; cost: number }[];
}
/** The Clone Lab: 20 meseta a level for each fallen member ($B768), who comes back with full hit points ($B73C). */
export function cloneView(ram: Uint8Array, rom: Uint8Array | null): CloneView | null {
  if (ram.length < 0x10000 || (ram[0xf600] & 0x1c) !== 0x10 || u16(ram, 0xf760) !== 3 || !shopReads(rom)) return null;
  const each = u16(rom, 0xb76c);
  if (u16(rom, 0xb76a) !== 0xc0fc) return null;
  const members = bases(ram).map((base) => {
    const hp = u16(ram, base + 2);
    const level = u16(ram, base + 0x0a);
    return { name: memberName(ram, base), level, hp, max: u16(ram, base + 4), cost: hp ? 0 : level * each };
  });
  return { meseta: u32(ram, 0xc620), total: members.reduce((sum, m) => sum + m.cost, 0), members };
}
/** The records of the party's members, in the party's order. */
function bases(ram: Uint8Array): number[] {
  const count = u16(ram, 0xc600) + 1;
  return count > 4 ? [] : Array.from({ length: count }, (_, i) => 0xc000 + (u16(ram, 0xc608 + i * 2) & 7) * 0x40);
}

/** Active gear-list cursor only. The selection latch at DEC2 changes only when
 * confirming; DE50's high byte tracks the highlighted row before purchase. */
export function shopView(ram: Uint8Array, rom: Uint8Array | null): ShopView | null {
  if (ram.length < 0x10000 || ![5, 6].includes(u16(ram, 0xf760)) || !shopReads(rom) || u32(rom, 0xad7e) !== FOOTWEAR) return null;

  const id = underCursor(ram, rom);
  if (!id) return null;
  const kind = kindOf(rom, id);
  const name = itemName(rom, id);
  if (kind < 1 || kind > 5 || !name) return null;

  const price = priceOf(ram, rom, id);
  const meseta = u32(ram, 0xc620);
  const eligible = rom[record(id) + 13];
  const memberCount = u16(ram, 0xc600) + 1;
  if (memberCount > 4) return null;
  const members: ShopMember[] = [];
  for (let i = 0; i < memberCount; i++) {
    const member = u16(ram, 0xc608 + i * 2);
    if (member >= 8) return null;
    const base = 0xc000 + member * 0x40;
    const memberLabel = memberName(ram, base);
    if (!memberLabel) return null;
    const canUse = (eligible & (1 << member)) !== 0;
    const worn = Array.from(ram.subarray(base + 0x20, base + 0x25), (v) => v & 0x7f);
    const targets = kind === 2 ? [[1], [2]] : kind === 3 ? [[1, 2]] : [[kind - 1]];
    members.push({
      name: memberLabel,
      canUse,
      inventoryFull: ram[base + 0x27] >= 16,
      options: canUse ? targets.map((target) => comparison(rom, ram, base, worn, id, target)) : [],
    });
  }
  return {
    id,
    name,
    kind: kind === 2 && u16(ram, 0xf760) === 6 ? "Hand armour" : kinds[kind],
    price,
    meseta,
    affordable: price <= meseta,
    members,
  };
}
