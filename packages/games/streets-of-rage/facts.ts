// Streets of Rage: the fighters' moves and the foes on the street, for the second screen. Reads work RAM only.
// The harm of a move is the number the game holds in the attacking fighter ($34 of his record) as the move
// runs; it was read with each fighter in Round 1 of the World release, revision 00.
import { s16, u16 } from "../shared/bytes.ts";
import type { Foe, Read, Sheet } from "./pages.ts";
import { MODE_ADDR, MODE_PLAY, PLAYERS_ADDR } from "./wideview.ts";

const ME = 0xb800;
/** 0 Axel, 1 Adam, 2 Blaze. */
const FIGHTER_AT = ME + 0x50;
/** The control setting of the options screen: which pad button does what. */
const CONTROL_ADDR = 0xffc8;
/** The game's own list of the guardian whose bar it draws. */
const GUARDIAN_FLAG = 0xf500;
const GUARDIAN_AT = 0xf502;
/** Where the camera is along the street. */
const CAMERA = 0xe006;

export const NAMES = ["Axel", "Adam", "Blaze"] as const;

export const SHEET: Sheet = {
  fighters: ["Axel", "Adam", "Blaze"],
  moves: [
    { name: "One blow", press: "{attack}", harm: [1, 1, 1] },
    { name: "A whole row of blows", press: "{attack} again and again", harm: [5, 5, 5] },
    { name: "Hit behind you", press: "{attack} and {jump} together", harm: [3, 3, 2] },
    { name: "Jump straight up", press: "{jump}, then {attack}", harm: [3, 3, 2] },
    { name: "Jump forward", press: "Forward and {jump}, {attack}", harm: [3, 3, 2] },
    { name: "Held: strike", press: "{attack}", harm: [2, 2, 2] },
    { name: "Held: throw back", press: "Back and {attack}", harm: [4, 4, 4] },
    { name: "Held: over, then slam", press: "{jump}, then {attack}", harm: [5, 5, 5] },
  ],
  also: [["Police special", "{special} (one call)", "Clears ordinary foes"]],
  figures: [
    ["Walks in a second", [90, 75, 98]],
    ["Jumps up", [35, 45, 55]],
  ],
  note: "Harm is in the game's own units of a foe's strength.",
};

/** The pad buttons for Special, Attack and Jump under each of the game's three control settings. */
export function padButtons(ram: Uint8Array): { special: "A" | "B" | "C"; attack: "A" | "B" | "C"; jump: "A" | "B" | "C" } {
  const setting = u16(ram, CONTROL_ADDR);
  if (setting === 1) return { special: "C", attack: "A", jump: "B" };
  if (setting === 2) return { special: "B", attack: "C", jump: "A" };
  return { special: "A", attack: "B", jump: "C" };
}

/** A one-player street is running. */
const inStreet = (ram: Uint8Array): boolean => u16(ram, MODE_ADDR) === MODE_PLAY && ram[PLAYERS_ADDR] === 1;

export const read = (ram: Uint8Array): Read | null =>
  inStreet(ram) ? { fighter: Math.min(2, ram[FIGHTER_AT]), pad: padButtons(ram), foes: foesOf(ram) } : null;

/**
 * Everybody in the picture who still has strength. Kinds $20 to $5F are fighters (Round 1's foes are $20
 * to $26, its guardian $56); what lies on the ground and what flies has no strength or another number.
 */
export function foesOf(ram: Uint8Array): Foe[] {
  const out: Foe[] = [];
  const marked = ram[GUARDIAN_FLAG] ? u16(ram, GUARDIAN_AT) : 0;
  const mine = u16(ram, ME + 0x10);
  for (let slot = 0; slot < 30; slot++) {
    const base = 0xb900 + slot * 0x80;
    const kind = ram[base];
    const left = s16(ram, base + 0x32);
    const x = u16(ram, base + 0x10);
    const seen = x - u16(ram, CAMERA);
    if (kind < 0x20 || kind >= 0x60 || left <= 0 || left > 200 || seen < -16 || seen > 336) continue;
    const guardian = kind >= 0x50 || base === marked;
    const name = guardian ? "Guardian" : "Foe";
    out.push({ slot, kind, name, left, full: null, guardian, side: x < mine ? "left" : "right" });
  }
  return out;
}
