// Streets of Rage 3, the US release: the fighters' moves and the foes on the street, for the second screen.
// Reads work RAM, and the names from the cartridge. The harm of a move is what the game holds in the
// fighter's record ($34, the low six bits) as the move runs, read with each fighter in Stage 1. The other
// releases hit differently and are shown no figures.
import { u16 } from "../shared/bytes.ts";
import type { Foe, Read, Sheet } from "../streets-of-rage/pages.ts";

/** P1's record, and the others'. */
const ME = 0xdf00;
const FOES = { at: 0xe100, step: 0x100, count: 14 };
/** In a record: place along the street, whose it is (the number of the name), strength left and full. */
const X = 0x02;
const WHO = 0x1f;
const LEFT = 0x6c;
const FULL = 0x6d;
const CAMERA = 0x8890;
/** The names over the bars: 8 letters each, two bytes a letter, each letter $8D up. */
const NAMES = 0x32f7;
/** Numbers 1 to 4 are the four fighters; 5 to 10 the others who can be played. */
const FIRST_FOE = 11;

export function nameOf(rom: Uint8Array, who: number): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += String.fromCharCode((rom[NAMES + who * 16 + i * 2] - 0x8d) & 255);
  // A blank reads as "(".
  const words = out.replaceAll("(", " ").trim();
  return /^[A-Z0-9 .-]+$/.test(words) ? words.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase()) : "";
}

export const SHEET: Sheet = {
  fighters: ["Axel", "Blaze", "Skate", "Zan"],
  moves: [
    { name: "One blow", press: "{attack}", harm: [2, 2, 2, 2] },
    { name: "Dash blow", press: "Forward twice, {attack}", harm: ["1-6", "2-10", "8-12", 8] },
    { name: "Hit behind you", press: "{behind}, or {attack} and {jump}", harm: ["2-4", 6, "2-4", 4] },
    { name: "Y attack", press: "{y}", harm: [3, "2-4", "2-4", 3] },
    { name: "Special", press: "{special}", harm: [8, 8, 8, 2] },
    { name: "Forward special", press: "Forward and {special}", harm: ["2-4", "1-4", "2-10", "3-6"] },
    { name: "Jump straight up", press: "{jump}, then {attack}", harm: ["4-6", 8, 8, 6] },
    { name: "Jump forward", press: "Forward and {jump}, {attack}", harm: [6, 6, 6, "1-6"] },
    { name: "Jump, strike down", press: "{jump}, Down and {attack}", harm: [4, 4, 4, 2] },
  ],
  also: [["Special, meter empty", "{special}", "Costs you 3"]],
  figures: [["Walks in a second", [75, 90, 97, 90]]],
  note: "Harm is for each hit, in the game's own units: your full bar is 52. Buttons as the game's options come.",
  six: true,
  defaults: { pad: { X: ["10"], Y: ["11"], Z: ["3"] } },
};
const PAD = { special: "A", attack: "B", jump: "C", y: "Y", behind: "Z" };

export function foesOf(rom: Uint8Array, ram: Uint8Array): Foe[] {
  const out: Foe[] = [];
  const mine = u16(ram, ME + X);
  for (let slot = 0; slot < FOES.count; slot++) {
    const base = FOES.at + slot * FOES.step;
    const kind = ram[base + WHO];
    const left = ram[base + LEFT];
    const full = ram[base + FULL];
    const x = u16(ram, base + X);
    const seen = x - u16(ram, CAMERA);
    if (!u16(ram, base) || kind < FIRST_FOE || kind > 63 || left < 1 || left > full || seen < -16 || seen > 336) continue;
    const name = nameOf(rom, kind);
    if (!name) continue;
    // Large: more strength than a fighter's own full bar.
    out.push({ slot, kind, name, left, full, guardian: full > 52, side: x < mine ? "left" : "right" });
  }
  return out;
}

/** The reader for the US release, or null for any other copy. */
export function reader(rom: Uint8Array | null, playing: (ram: Uint8Array) => boolean) {
  // The header's region letter, and the first name where the US release has it.
  if (!rom || rom[0x1f0] !== 0x55 || nameOf(rom, 1) !== "Axel") return null;
  return (ram: Uint8Array): Read | null => {
    const fighter = ram[ME + WHO] - 1;
    if (!playing(ram) || fighter < 0 || fighter > 3) return null;
    return { fighter, pad: PAD, foes: foesOf(rom, ram) };
  };
}
