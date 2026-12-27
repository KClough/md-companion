// The Japanese copies' letters. Their window font holds kana where the US font holds the Latin
// alphabet (code 1 is the hiragana A, not "A"), so names read with the US table come out as wrong
// signs. The order below was read from the font tiles at $680 in video memory and checked on every
// name in the cartridge's own list (ROM $280CB0: the party members, then the enemies).
//
// The font has one HE for both alphabets, as they look the same. $F0 and $F1 are the two sound
// marks, written before the letter they belong to.

const HIRAGANA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんゃゅょ";
const KATAKANA = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフホマミムメモヤユヨラリルレロワンァィェォッャュョ";

const SIGNS = new Map<number, string>([
  [0, " "],
  ...[...HIRAGANA].map((c, i): [number, string] => [1 + i, c]),
  ...[...KATAKANA].map((c, i): [number, string] => [0x32 + i, c]),
  [0x76, "・"],
  // Three narrow tiles hold the last four letters of one member's name.
  [0x7b, "ォ"],
  [0x7c, "ーレ"],
  [0x7d, "ン"],
  [0x7e, "っ"],
  ...[..."23456789"].map((c, i): [number, string] => [0x9c + i, c]),
  [0xb0, "ー"],
]);
const HE = 0x1d;
const VOICED = 0xf0;
const HALF_VOICED = 0xf1;

/** The members' usual names in our own spelling, by member number, for a name that cannot be read. */
const USUAL_NAMES = ["Chaz", "Alys", "Hahn", "Rune", "Gryz", "Rika", "Demi", "Wren", "Raja", "Kyra", "Seth"];
export const usualName = (id: number): string => USUAL_NAMES[id] ?? String(id);

/** True for a Japanese copy, the Steam collection's included: the product code in the header, which no Tweak changes. */
export function isJapanese(rom: Uint8Array | null | undefined): boolean {
  return !!rom && String.fromCharCode(...rom.subarray(0x180, 0x189)) === "GM G-5524";
}

/** A name in the Japanese codes (without its end mark), or "" when any of it is not a known sign. */
export function kanaName(codes: Uint8Array): string {
  let out = "";
  let mark = "";
  for (const code of codes) {
    if (code === VOICED || code === HALF_VOICED) {
      if (mark) return "";
      mark = code === VOICED ? "\u3099" : "\u309a";
      continue;
    }
    // The shared HE takes the alphabet of the letter before it, katakana at the start of a name.
    const sign = code === HE ? (/[ぁ-ゖ]$/.test(out) ? "へ" : "ヘ") : SIGNS.get(code);
    if (sign === undefined) return "";
    const letter = (sign + mark).normalize("NFC");
    // A sound mark on a letter that takes none is not a name.
    if (mark && letter.length !== 1) return "";
    out += letter;
    mark = "";
  }
  return mark ? "" : out.trim();
}
