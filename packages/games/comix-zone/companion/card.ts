// What the Moves and Health panels say, worked out from work RAM alone: which pad the game is
// reading, how the game's own Control screen has dealt out the buttons, what the three item slots
// hold, and the health costs measured on the running game by the checks. Pure: no
// page, no machine.

import { CONTROL, continues, FULL_HEALTH, health, hero, itemSlots, sixButtonPad } from "../memory.ts";

export type ReleaseName = keyof typeof CONTROL;

/** The release a ROM is, from its header: the serial's last digits and the region letter. */
export function releaseName(rom: Uint8Array | null): ReleaseName | null {
  if (!rom || rom.length < 0x200) return null;
  const serial = String.fromCharCode(...rom.subarray(0x183, 0x18e));
  if (serial.startsWith("G-4132")) return "japan";
  if (serial.startsWith("MK-1569 -50")) return "europe";
  if (serial.startsWith("MK-1569 -00")) return "us";
  return null;
}

/** What the game's Control screen calls the Custom button's five choices. */
export const CUSTOM = ["Block", "Shoulder smash", "Scissor kick", "Shaolin kick", "Macho yell"] as const;

/** The six ways the Control screen deals Attack, Jump and the third job to A, B and C, in its own order. */
const DEALS: readonly (readonly ("attack" | "jump" | "third")[])[] = [
  ["attack", "jump", "third"],
  ["attack", "third", "jump"],
  ["jump", "attack", "third"],
  ["jump", "third", "attack"],
  ["third", "attack", "jump"],
  ["third", "jump", "attack"],
];

export interface ButtonLine {
  /** The console button: "A", "B", "C", "X", "Y" or "Z". */
  button: string;
  /** What it does now, in a few words. */
  does: string;
}

export interface ItemLine {
  /** How it is used: "X", or "C, then A" on a three-button pad. */
  use: string;
  /** The item's name, "Empty", or "Item" for one not yet named here. */
  name: string;
  /** One line on what using it does to health, where that was measured. */
  note: string;
}

export interface Card {
  /** False before a page is in play: the title, the options, the opening. */
  playing: boolean;
  pad: "six" | "three";
  /** The console button that attacks, as dealt now (the moves are written with it). */
  attack: string;
  buttons: ButtonLine[];
  items: ItemLine[];
  health: number;
  full: number;
  continues: number;
}

const ITEMS: Record<number, { name: string; note: string }> = {
  // The rat from the cage, picked up like any item (Down, standing beside him on his table).
  0x000b: { name: "Rat", note: "" },
  0x3002: { name: "Dynamite", note: "Its blast hurts you too if you stand by it." },
  0x3003: { name: "Super-hero fist", note: "One blow that strikes all around you." },
  0x3004: { name: "Iced tea", note: "Gives back half a bar." },
  0x3005: { name: "Knife", note: "" },
  0x3006: { name: "Grenade", note: "Thrown ahead; it bursts where it lands." },
  // A question mark on the floor. In the one check made it was thrown and burst like a grenade.
  0x3007: { name: "Mystery item", note: "" },
};

/** The card for this moment. `release` null (the ROM was not given): the usual deal is assumed. */
export function card(ram: Uint8Array, release: ReleaseName | null): Card {
  const six = sixButtonPad(ram);
  const control = release ? CONTROL[release] : null;
  const deal = DEALS[control ? ram[control.buttons] : 0] ?? DEALS[0];
  const custom = CUSTOM[control ? ram[control.custom] : 0] ?? CUSTOM[0];
  const third = six ? custom : "Choose an item";
  const names = ["A", "B", "C"];
  const attack = names[deal.indexOf("attack")];
  const buttons: ButtonLine[] = deal.map((job, i) => ({
    button: names[i],
    does: job === "attack" ? "Attack" : job === "jump" ? "Jump" : third,
  }));
  const slots = itemSlots(ram);
  const items: ItemLine[] = slots.map((kind, i) => {
    const known = ITEMS[kind];
    const use = six ? "XYZ"[i] : `${names[deal.indexOf("third")]}, then ${attack}`;
    if (!kind) return { use, name: "Empty", note: "" };
    return { use, name: known?.name ?? "Item", note: known?.note ?? "" };
  });
  return {
    playing: hero(ram) !== null,
    pad: six ? "six" : "three",
    attack,
    buttons,
    items,
    health: Math.max(0, health(ram)),
    full: FULL_HEALTH,
    continues: Math.max(0, continues(ram)),
  };
}

export interface MoveLine {
  /** The presses, with the attack button as dealt ("Down + forward + A"). */
  press: string;
  does: string;
  /** Health it costs, 0 for none. */
  cost: number;
  /** A few words on when the cost is taken. */
  when?: string;
  /** What it costs each time it lands on something solid (a drum, the cage), where that is more than `cost`. */
  onSolid?: number;
}

/** The moves checked on the running game, written with the button that attacks now. */
export function moves(attack: string, pad: Card["pad"]): MoveLine[] {
  return [
    { press: attack, does: "Punch", cost: 0, onSolid: 8 },
    // Away from a target the same presses give the high kick.
    { press: `Down + forward + ${attack}`, does: "Low kick, up close", cost: 0, onSolid: 8 },
    { press: `Forward + ${attack}`, does: "High kick", cost: 0, onSolid: 8 },
    { press: `Up + ${attack}`, does: "Uppercut", cost: 0, onSolid: 16 },
    { press: `Down + ${attack}`, does: "Crouching hit", cost: 0, onSolid: 8 },
    { press: `Forward + ${attack} at a drum`, does: "Shoulder charge", cost: 32, when: "on a hit" },
    { press: `Hold ${attack}`, does: "Paper plane", cost: 180, when: "to fold it" },
    { press: "Down, on an item", does: "Pick it up", cost: 0 },
    ...(pad === "six" ? [{ press: "X, Y, Z", does: "Use an item", cost: 0 }] : []),
  ];
}

export interface CostLine {
  what: string;
  /** Health taken; negative for health given. */
  cost: number;
}

/** What takes and gives health, as measured (the first page; a full bar is 1279). */
export const COSTS: readonly CostLine[] = [
  { what: "A punch or kick on a solid thing", cost: 8 },
  { what: "An uppercut on a solid thing", cost: 16 },
  { what: "A shoulder charge or Custom move that lands", cost: 32 },
  { what: "A burning drum's flame", cost: 96 },
  { what: "Folding a paper plane", cost: 180 },
  { what: "Your paper plane flying back into you", cost: 256 },
  { what: "Standing in your dynamite's blast", cost: 512 },
  { what: "Iced tea", cost: -639 },
];

/** A cost as a share of a full bar: "0.6%", "14%", "half a bar". */
export function share(cost: number): string {
  const percent = (Math.abs(cost) / FULL_HEALTH) * 100;
  if (Math.abs(percent - 50) < 0.5) return "half a bar";
  return percent < 10 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}
