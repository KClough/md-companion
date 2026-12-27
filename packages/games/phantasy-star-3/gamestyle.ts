// Phantasy Star III's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// The window font is at tile 0 plus the character's ASCII code (the names are kept in plain letters,
// panels.ts), each letter in colour 1 on colour 2 of the window's palette line. Two kinds of window: on
// the field and in towns, plain rounded boxes on plane A (one corner tile, $9B, mirrored with the flip
// bits, the rest filled with tile $1F; white on grey); in battle, boxes on the window plane whose
// corners and sides are mirrored left to right only ($96 to $9A; pale yellow on dark blue, a yellow and
// white edge).
//
// The Japanese cartridge's font has kana under the ASCII codes and its Latin letters, capitals only,
// elsewhere (japanese.ts). Its look is read from there and sent with each letter at its ASCII code, the
// small letters as capitals, so the panels wear it as they do the US cartridge's.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { base64ToBytes, bytesToBase64 } from "../shared/artmap.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { FALLBACK_MARKS } from "../shared/pixelfont.ts";
import { u16 } from "../shared/bytes.ts";
import { isJapanese, tileOf } from "./japanese.ts";
import { SCENE } from "./panels.ts";

/** Marks in the window font at their ASCII codes (drawn as text from video memory). */
const MARKS = new Set("!\"',-./:;?[]");

/**
 * True for a frame whose edges are lines that repeat along the box. The equip page writes its headings
 * over the top edge of its boxes, and such a letter would be repeated all round the panels.
 */
export function edgesAreLines(look: GameStyleView): boolean {
  const frame = base64ToBytes(look.frame);
  if (!frame || frame.length < 24 * 24) return false;
  for (let across = 8; across < 16; across++) {
    for (const along of [...Array(8).keys(), ...Array.from({ length: 8 }, (_, i) => 16 + i)]) {
      if (frame[along * 24 + across] !== frame[along * 24 + 8] || frame[across * 24 + along] !== frame[8 * 24 + along]) return false;
    }
  }
  return true;
}

/** The field's and towns' windows: found by their mirrored corners (shared findFrame). */
export const PS3_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x7a,
  charOf(code) {
    const ch = String.fromCharCode(code);
    return /[0-9A-Za-z]/.test(ch) || MARKS.has(ch) ? ch : "";
  },
  textColour: 1,
  backColour: 2,
  accept: edgesAreLines,
};

/** The battle's windows, on the window plane: named tiles, so no letter can stand in the edge. */
export const PS3_BATTLE_STYLE: GameStyleFacts = {
  ...PS3_STYLE,
  accept: undefined,
  frameTiles: [0x96, 0x97, 0x896, 0x98, 0x1f, 0x898, 0x99, 0x9a, 0x899],
};

/** The shops' windows (weapons, armour, supplies, techniques): named tiles, a cream edge on teal. */
export const PS3_SHOP_STYLE: GameStyleFacts = {
  ...PS3_STYLE,
  accept: undefined,
  frameTiles: [0x1099, 0x109a, 0x1899, 0x98, 0x1f, 0x898, 0x99, 0x9a, 0x899],
};
/** Marks a look as a shop's (the event's field "at"): it is worn at the counter only. */
export const SHOP_LOOK = "shop";
/** True while the console's screen is a shop's counter or the technique distribution. */
export function atShop(ram: Uint8Array): boolean {
  const scene = u16(ram, SCENE);
  return scene === 0x222 || scene === 0x224 || scene === 0x226 || scene === 0x22c;
}

function inBattle(machine: Pick<Genesis, "vdp">): boolean {
  const r = machine.vdp.reg;
  return (r[17]! & 0x1f) !== 0 || (r[18]! & 0x1f) !== 0;
}

/** The facts for the screen now shown: the battle's while the console shows its window plane, a shop's at its counter. */
export const ps3Style = (machine: Pick<Genesis, "vdp" | "ram">): GameStyleFacts =>
  inBattle(machine) ? PS3_BATTLE_STYLE : atShop(machine.ram) ? PS3_SHOP_STYLE : PS3_STYLE;

/** The Japanese font's Latin letters, digits and marks by their tile. */
const JAPANESE_TILES = new Map([..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-.,?!"].map((c) => [tileOf(c)!, c]));
export const PS3_JAPANESE_STYLE: GameStyleFacts = {
  ...PS3_STYLE,
  lastCode: Math.max(...JAPANESE_TILES.keys()),
  charOf: (code) => JAPANESE_TILES.get(code) ?? "",
};
export const PS3_JAPANESE_BATTLE_STYLE: GameStyleFacts = {
  ...PS3_JAPANESE_STYLE,
  accept: undefined,
  frameTiles: [0x26, 0x27, 0x826, 0x28, 0x1f, 0x828, 0x29, 0x2a, 0x829],
};

export const PS3_JAPANESE_SHOP_STYLE: GameStyleFacts = {
  ...PS3_JAPANESE_STYLE,
  accept: undefined,
  frameTiles: [0x1029, 0x102a, 0x1829, 0x28, 0x1f, 0x828, 0x29, 0x2a, 0x829],
};
const japaneseStyle = (machine: Pick<Genesis, "vdp" | "ram">): GameStyleFacts =>
  inBattle(machine) ? PS3_JAPANESE_BATTLE_STYLE : atShop(machine.ram) ? PS3_JAPANESE_SHOP_STYLE : PS3_JAPANESE_STYLE;

/** Marks the Japanese font lacks, or has only as a thin line ("/", tile $1E), drawn here a row lower than an ordinary cell, as this font's letters stand. */
const OWN_MARKS: Record<string, number[]> = {
  "/": [0, ...FALLBACK_MARKS["/"]!.slice(0, 7)],
  ":": [0, ...FALLBACK_MARKS[":"]!.slice(0, 7)],
  ";": [0, 0, 0x18, 0x18, 0, 0x18, 0x18, 0x30],
  "'": [0, 0x18, 0x18, 0x30, 0, 0, 0, 0],
  '"': [0, 0x6c, 0x6c, 0x48, 0, 0, 0, 0],
  "[": [0, 0x3c, 0x30, 0x30, 0x30, 0x30, 0x30, 0x3c],
  "]": [0, 0x3c, 0x0c, 0x0c, 0x0c, 0x0c, 0x0c, 0x3c],
};

/** The letters of a look read by the Japanese facts, each moved to its ASCII code. */
export function atAsciiCodes(glyphs: string): string {
  const tiles = base64ToBytes(glyphs) ?? new Uint8Array(0);
  const out = new Uint8Array(PS3_STYLE.lastCode * 8);
  for (let code = 1; code <= PS3_STYLE.lastCode; code++) {
    const ch = PS3_STYLE.charOf(code);
    if (!ch) continue;
    const tile = tileOf(ch);
    out.set(tile === undefined ? (OWN_MARKS[ch] ?? []) : tiles.subarray((tile - 1) * 8, tile * 8), (code - 1) * 8);
  }
  return bytesToBase64(out);
}

/** Sends the look of the copy that is running. */
export function styleWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  const japanese = isJapanese(machine.rom);
  return gameStyleWatch(japanese ? japaneseStyle : ps3Style)(machine, {
    push: (kind, fields, data) =>
      sink.push(
        kind,
        {
          ...fields,
          ...(japanese && fields.glyphs ? { glyphs: atAsciiCodes(fields.glyphs) } : {}),
          ...(atShop(machine.ram) ? { at: SHOP_LOOK } : {}),
        },
        data,
      ),
    get holding() {
      return sink.holding;
    },
  });
}

/** False for a look that holds a Japanese copy's kana at the ASCII codes, as earlier versions kept on the device: it has no full stop. */
export function lettersAreLatin(look: GameStyleView): boolean {
  const code = 0x2e;
  const tile = base64ToBytes(look.glyphs)?.subarray((code - 1) * 8, code * 8) ?? [];
  return tile.some((row) => row !== 0);
}
