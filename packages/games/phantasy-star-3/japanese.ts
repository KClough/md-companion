// The Japanese copies' letters. The US cartridge keeps its names in ASCII; the Japanese one in codes
// of its own, which are also the font's tile numbers in video memory: the digits from $01, hiragana
// from $30, katakana from $67 and the Latin capitals from $A0. The order was read from those tiles and
// checked on the cartridge's own names (the members' starting records from ROM $1E039, the 180
// enemies from $3BE42). The sound marks, $F4 and $F0, come before the letter they belong to.

const HIRAGANA = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんぁぃぅぇぉゃゅょっ";
const KATAKANA = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンァィゥェォャュョッ";
const CAPITALS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const run = (from: number, signs: string) => [...signs].map((c, i): [number, string] => [from + i, c]);
/** Every sign by its code. */
const SIGNS = new Map<number, string>([
  ...run(0x01, "0123456789"),
  [0x10, "ー"],
  [0x13, "・"],
  [0x1f, " "],
  ...run(0x30, HIRAGANA),
  ...run(0x67, KATAKANA),
  ...run(0xa0, CAPITALS),
]);
const VOICED = 0xf4;
const HALF_VOICED = 0xf0;

/** True for a Japanese copy: the product code in the header, which no Tweak changes. */
export function isJapanese(rom: Uint8Array | null | undefined): boolean {
  return !!rom && String.fromCharCode(...rom.subarray(0x180, 0x187)) === "GM 5503";
}

/** A name in the Japanese codes (without its end mark), or "" when any of it is not a known sign. */
export function kanaName(codes: Uint8Array): string {
  let out = "";
  let mark = "";
  for (const code of codes) {
    if (code === VOICED || code === HALF_VOICED) {
      mark = code === VOICED ? "\u3099" : "\u309a";
      continue;
    }
    const sign = SIGNS.get(code);
    if (sign === undefined) return "";
    // One enemy's name has a mark on a letter that takes none: the letter alone.
    const letter = (sign + mark).normalize("NFC");
    out += letter.length === 1 ? letter : sign;
    mark = "";
  }
  return mark ? "" : out.trim();
}

/** The font tile of a character the panels' own words are set in; the small letters are the capitals. */
export function tileOf(ch: string): number | undefined {
  if (/[0-9]/.test(ch)) return 0x01 + Number(ch);
  if (/[A-Za-z]/.test(ch)) return 0xa0 + CAPITALS.indexOf(ch.toUpperCase());
  return MARKS[ch];
}
/** The marks the font has: its comma, long dash, full stop, question and exclamation marks. */
const MARKS: Record<string, number> = { "-": 0x10, ".": 0x13, ",": 0x14, "?": 0x15, "!": 0x16 };
