// Finds where a statement, or an item of a list or object, ends by matching brackets (join.ts, split.ts). Pure.

/** An identifier, as the source of a regular expression. */
export const NAME = "[A-Za-z_$][\\w$]*";

/** Tokens whose commas, brackets and semicolons do not count: comments and strings, and (PATTERN) regular expressions. */
const CLOSED = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/y;
const PATTERN = /\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y;

/** Matches text that ends in a keyword after which a "/" starts a regular expression, although a letter comes before it. */
const WORD = /(?:^|[^\w$.])(?:return|typeof|case|in|of)\s*$/;

/** Where the token at `i` ends: past a string, comment, template or regular expression, else one character on. */
function past(js: string, i: number, before: string): number {
  const pattern = js[i] === "/" && (/[(,=:[!&|?{};+>]/.test(before) || WORD.test(js.slice(Math.max(0, i - 12), i)));
  for (const piece of [CLOSED, ...(pattern ? [PATTERN] : [])]) {
    piece.lastIndex = i;
    if (piece.test(js)) return piece.lastIndex;
  }
  if (js[i] !== "`") return i + 1;
  for (i++; js[i] !== "`"; ) {
    if (i >= js.length) throw new Error("a template without an end");
    if (js.startsWith("${", i)) i = upTo(js, i + 2, "}") + 1;
    else i += js[i] === "\\" ? 2 : 1;
  }
  return i + 1;
}

/** The position of the next of `ends` outside every bracket, string, comment, template and regular expression. */
export function upTo(js: string, i: number, ends: string): number {
  let depth = 0;
  let before = "=";
  while (i < js.length) {
    const c = js[i];
    if (!depth && ends.includes(c)) return i;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    const next = past(js, i, before);
    if (c.trim() && !/^\/[/*]/.test(js.slice(i, i + 2))) before = js[next - 1];
    i = next;
  }
  throw new Error("a statement without an end");
}

/**
 * The items of the list or object that closes with `end`, where `i` is just inside its opening bracket: each from its
 * first character to its comma.
 */
export function partsOf(js: string, i: number, end: "]" | "}"): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const blank = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
  for (;;) {
    blank.lastIndex = i;
    blank.test(js);
    i = blank.lastIndex;
    if (js[i] === end) return out;
    const to = upTo(js, i, `,${end}`);
    out.push({ from: i, to });
    i = js[to] === "," ? to + 1 : to;
  }
}
