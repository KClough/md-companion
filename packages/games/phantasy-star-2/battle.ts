// What a blow or a technique would take, and what each foe does: worked out with the cartridge's own
// tables and sums, never tried out. Pure; reads only.
//
// The sums, US revision 02 (names as in the public disassembly jon13doe/SEGA_ps2_disasm):
//   A member's blow ($27D4): (84 to 115 + strength) x 256 / (100 + 5 x the foe's defence), times the
//   weapon's attack + 2, / 256. Each hand that holds a weapon strikes once; the right one first.
//   The weapon table at $276C6, 12 bytes from item $56 on: power (0 a blade; else a gun, whose power x
//   92 to 107 / 100 passes any defence, $284C; 1 may paralyse) and 1 for a blade that strikes the
//   whole group, or a gun's number of shots at foes drawn by lot.
//   Hitting ($2762): 80, 90 or 100 in a hundred by the member's dexterity against the foe's agility.
//   A technique ($2836): its power x 84 to 115 / 100, no defence. Its chance is the first byte of
//   its row at $27878. Bits 5 and 6 of its second byte say what it works on, bio-monsters or robots,
//   as the same bits of the foe's byte +1 say what it is ($27AA). Power 255 ends a foe outright, but
//   never in a battle whose word $CB18 is 0.
//   A foe's blow ($2AA8): (68 to 131 + its attack) x 256 / (100 + 5 x the member's defence), times its
//   attack, / 256, never a miss; defending halves it. Its other act is its byte +$25, taken when a
//   byte drawn by lot is under +$26 (255: always).
// A record's words: hit points +2 and +4, agility +$14, dexterity +$18, strength +$1A, attack +$1C,
// defence +$1E. Hands at +$21 and +$22.

import { u16, u32 } from "../shared/bytes.ts";
import { ENEMY_GROUPS, ENEMY_RECORDS, PARTY_IDS, PARTY_LESS_ONE, RECORDS, RECORD_BYTES } from "./panels.ts";
import type { MemberView } from "../phantasy-star-4/panels.ts";

const ITEMS = 0x12d68;
const WEAPONS = 0x276c6;
const TECHNIQUES = 0x13568;
const CHANCES = 0x27878;

export interface Hit {
  low: number;
  high: number;
  /** In a hundred. */
  chance: number;
}
export interface Blow extends Hit {
  /** Reaches every foe of the group. */
  all: boolean;
  /** Shots at foes drawn by lot; 1 for the rest. */
  shots: number;
  /** A silent shot: it takes nothing and may paralyse a bio-monster. */
  stuns?: boolean;
}
export interface Reach {
  /** "Beats it" when even the least of it ends the strongest foe there. */
  ends: boolean;
  text: "" | "no effect" | "ends it";
  hit: Hit | null;
}
export interface FoeGroup {
  name: string;
  kind: string;
  foes: { hp: number; max: number }[];
  /** What its blow would take from the party's members, the least to the most. */
  blow: { low: number; high: number };
  /** Its other act, in words, and how often in a hundred; null when it has none. */
  other: { what: string; often: number } | null;
}
export interface Fighter {
  name: string;
  hp: number;
  hpMax: number;
  tp: number;
  tpMax: number;
  state: string;
  /** By group: what the hands would do, and the strongest attack technique that works and can be paid. */
  blows: { hit: Blow | null; ends: boolean }[];
  best: { name: string; cost: number; hit: Hit; all: boolean; ends: boolean }[];
}
export interface Fight {
  groups: FoeGroup[];
  party: Fighter[];
}

export function battleReads(rom: Uint8Array | null): rom is Uint8Array {
  return (
    !!rom &&
    rom.length === 0xc0000 &&
    u32(rom, 0x1da0) === WEAPONS &&
    u32(rom, 0x1f82) === TECHNIQUES + 5 &&
    u32(rom, 0x1fb2) === CHANCES &&
    u32(rom, 0x2800) === ITEMS + 14
  );
}

const share = (byte: number) => Math.round(((byte + 1) / 256) * 100);

/** Damage of a member's blade (item `id`) on a foe with `defence`. */
function blade(rom: Uint8Array, id: number, strength: number, defence: number): [number, number] {
  const attack = rom[ITEMS + id * 16 + 14] + 2;
  const one = (roll: number) => (Math.floor(((roll + strength) << 8) / (defence * 5 + 100)) * attack) >> 8;
  return [one(84), one(115)];
}

/** What the two hands of the member at `base` do to a group whose first foe's record is at `foe`; null with no weapon in hand. */
export function blowOf(rom: Uint8Array, ram: Uint8Array, base: number, foe: number): Blow | null {
  const agility = Math.max(1, u16(ram, foe + 0x14));
  const defence = u16(ram, foe + 0x1e);
  const ratio = Math.floor((u16(ram, base + 0x18) << 8) / agility);
  let chance = ratio < 0x80 ? 0xcc : ratio < 0x180 ? 0xe5 : 0xff;
  if (ram[base] & 0x10) chance >>= 1;
  const strikes: Blow[] = [];
  let silent = false;
  const right = ram[base + 0x21] & 0x7f;
  const left = ram[base + 0x22] & 0x7f;
  const two = (rom[ITEMS + left * 16 + 12] & 7) === 3;
  for (const id of two ? [right] : [right, left]) {
    if (id < 0x56 || id > 0x7a) continue;
    const row = WEAPONS + (id - 0x56) * 12;
    const power = rom[row];
    if (power === 1) {
      silent = true;
      continue;
    }
    const [low, high] = power
      ? [Math.floor((power * 92) / 100), Math.floor((power * 107) / 100)]
      : blade(rom, id, u16(ram, base + 0x1a), defence);
    const all = !power && rom[row + 1] === 1;
    const shots = power ? Math.max(1, rom[row + 1]) : 1;
    strikes.push({ low, high, chance: share(chance), all, shots });
  }
  if (!strikes.length)
    return silent && ram[foe + 1] & 0x20 ? { low: 0, high: 0, chance: share(0x99), all: false, shots: 1, stuns: true } : null;
  return strikes.reduce((sum, one) => ({
    low: sum.low + one.low,
    high: sum.high + one.high,
    chance: sum.chance,
    all: sum.all && one.all,
    shots: Math.max(sum.shots, one.shots),
  }));
}

/** How far a technique reaches: one foe, its group or all, by the routine that carries it out ($1FF8 on). */
const REACHES: Record<number, "one" | "group" | "all"> = Object.fromEntries([
  ...[1, 2, 3, 0x0a, 0x0b, 0x0c, 0x0e, 0x10, 0x12, 0x13, 0x14, 0x18, 0x1a].map((id) => [id, "one"]),
  ...[4, 5, 6, 0x0f, 0x1b].map((id) => [id, "group"]),
  ...[7, 8, 9, 0x15, 0x16, 0x17, 0x19, 0x34].map((id) => [id, "all"]),
]);

/** What technique `id` of the member at `base` does to the foe at `foe`; null for one that does no harm. */
export function techniqueHit(
  rom: Uint8Array,
  ram: Uint8Array,
  id: number,
  base: number,
  foe: number,
): { all: boolean; reach: Reach } | null {
  const reach = REACHES[id];
  if (!reach) return null;
  const row = TECHNIQUES + id * 8;
  const power = id === 0x34 ? 400 : rom[row + 7];
  const deadly = power === 255;
  const works = (rom[row + 6] & ram[foe + 1] & 0x60) !== 0 && !(deadly && u16(ram, 0xcb18) === 0);
  let chance = rom[CHANCES + id * 10];
  if (ram[base] & 8) chance >>= 1;
  const most = strongest(ram, foe);
  const all = reach !== "one";
  if (!works) return { all, reach: { ends: false, text: "no effect", hit: null } };
  const hit = deadly
    ? { low: most, high: most, chance: share(chance) }
    : { low: Math.floor((power * 84) / 100), high: Math.floor((power * 115) / 100), chance: share(chance) };
  return { all, reach: { ends: hit.low >= most, text: deadly ? "ends it" : "", hit } };
}

/** Where each group's foes stand in the records: the first's address and how many were there. */
function groupsOf(ram: Uint8Array): { id: number; at: number[] }[] {
  const out: { id: number; at: number[] }[] = [];
  // The records keep a group's number of foes at the battle's start; one beaten holds no hit points.
  const second = u16(ram, 0xcb02);
  for (let g = 0; g < 2; g++) {
    const id = u16(ram, ENEMY_GROUPS + g * 4 + 2);
    if (!id || (g === 1 && !second)) continue;
    const from = g ? second : 0;
    const to = g ? 8 : second || 8;
    const at: number[] = [];
    for (let k = from; k < to; k++) {
      const base = ENEMY_RECORDS + k * RECORD_BYTES;
      if (u16(ram, base + 4)) at.push(base);
    }
    if (at.length) out.push({ id, at });
  }
  return out;
}
const alive = (ram: Uint8Array, at: number[]) => at.filter((a) => u16(ram, a + 2) > 0);
/** The most hit points any living foe of the same group as `foe` has left. */
function strongest(ram: Uint8Array, foe: number): number {
  const group = groupsOf(ram).find((g) => g.at.includes(foe));
  return Math.max(0, ...(group?.at ?? [foe]).map((a) => u16(ram, a + 2)));
}

/** A foe's other act in words: the routines behind $2C9E, by their number. */
function otherAct(ram: Uint8Array, at: number, id: number): string {
  const n = (ram[at + 0x25] << 24) >> 24;
  if (n < 0) {
    const power = -n & ~1;
    return `${Math.floor((power * 84) / 100)}-${Math.floor((power * 115) / 100)} to ${-n & 1 ? "all" : "one"}`;
  }
  return (
    {
      3: "paralyses",
      4: "poisons",
      5: "sends to sleep",
      6: `drains ${id === 4 ? 2 : id === 5 ? 4 : 6} HP`,
      7: "captures the party after 8 acts",
      8: "turns a member's mind",
      9: "heals a foe by 20",
      10: "heals a foe fully",
      12: "calls another",
      14: "takes all TP",
      15: "weakens attack by 20",
      16: "takes all defence",
      17: "weakens defence by 20",
      18: "weakens defence by 20",
      19: "kills outright",
    }[n] ?? ""
  );
}

const KINDS: Record<number, string> = { 0x20: "Bio-monster", 0x40: "Robot", 0x60: "Bio and robot" };

/** The battle under way, or null outside one or before its records are filled. */
export function fightView(
  ram: Uint8Array,
  rom: Uint8Array | null,
  party: MemberView[],
  names: ((id: number) => string) | null,
): Fight | null {
  if (!battleReads(rom) || ram[0xf600] !== 0x14 || !party.length) return null;
  const members = Array.from(
    { length: u16(ram, PARTY_LESS_ONE) + 1 },
    (_, i) => RECORDS + (u16(ram, PARTY_IDS + i * 2) & 7) * RECORD_BYTES,
  );
  const found = groupsOf(ram).filter((g) => alive(ram, g.at).length);
  if (!found.length || members.length !== party.length) return null;
  const standing = members.filter((m) => u16(ram, m + 2) > 0);
  const groups = found.map(({ id, at }): FoeGroup => {
    const foe = alive(ram, at)[0];
    const attack = u16(ram, foe + 0x1c);
    const blows = standing.map((m) => {
      const one = (roll: number) => (Math.floor(((roll + attack) << 8) / (u16(ram, m + 0x1e) * 5 + 100)) * attack) >> 8;
      return [one(68), one(131)];
    });
    const often = ram[foe + 0x26] === 255 ? 100 : Math.round((ram[foe + 0x26] / 256) * 100);
    const what = ram[foe + 0x25] ? otherAct(ram, foe, id) : "";
    return {
      name: names?.(id) || "Foe",
      kind: KINDS[ram[foe + 1] & 0x60] ?? "",
      foes: at.map((a) => ({ hp: u16(ram, a + 2), max: u16(ram, a + 4) })),
      blow: { low: Math.min(...blows.map((b) => b[0])), high: Math.max(...blows.map((b) => b[1])) },
      other: what && often ? { what, often } : null,
    };
  });
  return {
    groups,
    party: party.map((m, i): Fighter => {
      const base = members[i];
      const id = (base - RECORDS) / RECORD_BYTES;
      const count = ram[base + 0x25] & 31;
      const known = Array.from({ length: Math.min(16, count) }, (_, k) => ram[0xc810 + id * 32 + k] & 63);
      const best: Fighter["best"] = [];
      const blows = found.map(({ at }, g) => {
        const foe = alive(ram, at)[0];
        const most = strongest(ram, foe);
        const hit = m.down ? null : blowOf(rom, ram, base, foe);
        let top: Fighter["best"][number] | null = null;
        for (const t of m.down ? [] : known) {
          const cost = rom[TECHNIQUES + t * 8 + 5];
          // Megid takes half the party's own hit points, and a sure end is no figure: neither is put forward.
          if (cost > m.tp || t === 0x34) continue;
          const made = techniqueHit(rom, ram, t, base, foe);
          if (!made?.reach.hit || made.reach.text) continue;
          if (!top || made.reach.hit.high > top.hit.high || (made.reach.hit.high === top.hit.high && cost < top.cost))
            top = { name: techniqueName(rom, t), cost, hit: made.reach.hit, all: made.all, ends: made.reach.ends };
        }
        if (top) best[g] = top;
        return { hit, ends: !!hit && hit.low >= most };
      });
      const state = m.down ? "down" : (m.conditions?.[0] ?? (m.poisoned ? "poisoned" : ram[base] & 8 ? "silenced" : ""));
      return {
        name: m.name,
        hp: m.hp,
        hpMax: m.hpMax,
        tp: m.tp,
        tpMax: m.tpMax,
        state,
        blows,
        best: found.map((_, g) => best[g] ?? null!),
      };
    }),
  };
}

export function techniqueName(rom: Uint8Array, id: number): string {
  let name = "";
  for (const code of rom.subarray(TECHNIQUES + id * 8, TECHNIQUES + id * 8 + 5)) {
    if (code < 11 || code > 36) break;
    name += String.fromCharCode(54 + code);
  }
  return name;
}

/** What technique `id`, under the cursor, would do to each group of foes; empty for one that does no harm. */
export function techniqueReach(
  ram: Uint8Array,
  rom: Uint8Array | null,
  id: number,
  caster: number,
  names: ((id: number) => string) | null,
): { name: string; most: number; all: boolean; reach: Reach }[] {
  if (!battleReads(rom) || ram[0xf600] !== 0x14) return [];
  return groupsOf(ram).flatMap((g) => {
    const foe = alive(ram, g.at)[0];
    const made = foe === undefined ? null : techniqueHit(rom, ram, id, RECORDS + caster * RECORD_BYTES, foe);
    return made ? [{ name: names?.(g.id) || "Foe", most: strongest(ram, foe), all: made.all, reach: made.reach }] : [];
  });
}
