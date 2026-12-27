// The item, gear, element and spell names as the game itself shows them, in the language the player
// has chosen in it. The program keeps a long at $E710 pointing at the chosen language's record in the
// ROM; the record leads to the language's own name and to its list of item names. All of it is read
// from the cartridge while it runs, so no game text lives here: only which character each code draws.
//
// Every release keeps the same records in its own places. English, German, Spanish and French are
// ASCII with an accent as a code of its own after its letter. Japanese and Korean use the game's own
// codes, read from the pictures in the cartridge's font. A name holding a code not known here is
// left out, and the panels then give its number: never a wrong letter.

import { s16, u32 } from "../shared/bytes.ts";
import type { RomNames } from "./panels.ts";
import { ITEM_NAME_COUNT, formatName } from "./panels.ts";

/** Work RAM: the chosen language's record (a ROM address). */
export const LANGUAGE = 0xe710;
/** ROM: the address of the list of up to six language records, and of the spell names. */
export const LANGUAGES_AT = 0x2802e;
export const SPELLS_AT = 0x28032;
/** In a record: its own name, and its item names (a word per item, counted from the word itself). */
const OWN_NAME = 4;
const ITEM_LIST = 12;

const KANA = [
  ...("あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑをん" +
    "ぁぃぅぇぉゃゅょっ" +
    "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨ、。ラリルレロワヰヱヲン" +
    "ァィゥェォャュョッ"),
];
/** The Japanese font's further characters that names use, by the code after $FF. */
const KANJI: Record<number, string> = {
  0x23: "金",
  0x27: "赤",
  0x2b: "手",
  0x38: "黒",
  0x43: "青",
  0x44: "黄",
  0x45: "色",
  0x46: "緑",
  0x60: "水",
  0x61: "古",
  0x62: "文",
  0x63: "書",
  0x64: "字",
};
/** The Korean font's syllables that names use, by their number in it (kept in alphabetical order). */
const HANGUL = new Map(
  (
    "0가 5갑 8강 11걀 14건 16검 21겟 28고 30곤 31골 33공 34과 41국 46금 48기 52깨 56꿀 60나 69너 76녹 92다 95달 96닭 " +
    "99대 100더 102던 105도 107돈 109동 115두 119드 127딜 140락 144래 147러 151레 152렌 153렛 159로 161롱 163루 166르 " +
    "170리 172린 173릴 175마 178말 183맨 184머 203문 204물 207미 210바 211박 213반 217방 220버 222벌 225벼 227병 228보 " +
    "235분 236불 238브 239블 243빛 245빵 249사 252상 254색 256서 257석 261성 262세 264소 266손 268쇠 269수 275스 277슬 " +
    "282신 293아 303약 305어 320열 326오 327옥 330옷 339운 343워 348위 350육 352은 357의 358이 366자 371잡 372장 375저 " +
    "376적 389주 390죽 395즈 396지 397진 408쪽 409찌 414처 415철 416청 422치 425카 426캐 429크 431클 434타 436탄 437탈 " +
    "439터 443토 446트 447틀 448파 449판 452펜 454포 458피 475화 478황 481효 485흑"
  )
    .split(" ")
    .map((s): [number, string] => [Number(s.slice(0, -1)), s.slice(-1)]),
);
/** What the codes $7B to $7F put on the letter before them. */
const ACCENTS = ["\u0300", "\u0308", "\u0301", "\u0302", "\u0303"];
const VOICED = ["", "\u3099", "\u309a", "", ""];

/** The text at `at` up to its closing zero, or "" when it holds a code not known here. */
export function gameText(rom: Uint8Array, at: number, japanese: boolean): string {
  let out = "";
  for (let p = at; p > 0 && p < rom.length && out.length < 40; ) {
    const c = rom[p++];
    if (c === 0) return out.normalize("NFC").trim();
    let ch: string | undefined;
    if (c === 0xff && japanese) ch = KANJI[rom[p++]];
    else if (c === 0xfd && !japanese) {
      ch = HANGUL.get((rom[p] - 0x20) * 128 + rom[p + 1] - 0x20);
      p += 2;
    } else if (c >= 0x7b && c <= 0x7f) ch = (japanese ? VOICED : ACCENTS)[c - 0x7b];
    else if (c === 0x2d && japanese) ch = "ー";
    else if (c >= 0x20 && c < 0x7b) ch = String.fromCharCode(c);
    else if (c >= 0x80 && japanese) ch = KANA[c - 0x80];
    if (!ch) return "";
    out += ch;
  }
  return "";
}

/** The names in the language chosen in the game, or null before it has one. */
export function shownNames(rom: Uint8Array, ram: Uint8Array): RomNames | null {
  if (rom.length < 0x200000 || ram.length < 0x10000) return null;
  const record = u32(ram, LANGUAGE);
  const list = u32(rom, LANGUAGES_AT);
  if (list < 0x200 || list > rom.length - 24 || ![0, 1, 2, 3, 4, 5].some((i) => u32(rom, list + i * 4) === record)) return null;
  if (record > rom.length - 16) return null;
  const japanese = gameText(rom, u32(rom, record + OWN_NAME), false) === "JAPANESE";
  const pick = (from: number, i: number, own: boolean) => {
    const at = from + i * 2;
    return at + 2 <= rom.length ? formatName(gameText(rom, at + s16(rom, at), own)) : "";
  };
  const names = u32(rom, record + ITEM_LIST);
  const items = [""];
  // Numbers the game has no name for hold a dot, dashes or zeros.
  for (let id = 1; id <= ITEM_NAME_COUNT; id++) items.push(pick(names, id, japanese).replace(/^[.0ー-]+$/, ""));
  const spells = Array.from({ length: 16 }, (_, i) => pick(u32(rom, SPELLS_AT), i, false));
  return { items, spells };
}
