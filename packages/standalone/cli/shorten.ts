// Removes comments and unneeded whitespace from a script of the built page (join.ts). The rest is copied unchanged.
//
// It reads the script token by token: strings, templates (with the code inside their ${ }), regular expressions,
// names, numbers and operators, so "//" in a string or a template is never taken for a comment. A run of line breaks
// becomes one, not none: a statement may end with its line, and a line number in an error report still leads to one
// line. Where it cannot tell a division from a regular expression it stops the build.

/** After these keywords a "/" starts a regular expression. After any other name it divides. */
const BEFORE_VALUE = new Set("return typeof case in delete void throw new else do instanceof yield await default extends".split(" "));
/** The parentheses after these keywords hold a condition, so what follows them is a new statement. */
const CONDITION = new Set(["if", "while", "for", "with"]);

const BLANK = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/y;
const STRING = /"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'/y;
const NUMBER = /0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y;
const NAME = /[#@]?(?:[\w$\x80-\uffff]|\\u[\da-fA-F]{4})+/y;
const PATTERN = /\/(?:[^/\\[\n]|\\[^\n]|\[(?:[^\]\\\n]|\\[^\n])*\])+\/[a-z]*/y;
/** A template's text up to its end or the next "${". */
const TEMPLATE = /[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*(?:`|\$\{)/y;

/** What a "/" means after the token before it. */
type After = "divide" | "pattern" | "unknown";

/**
 * True if two tokens would read differently without a blank between them. `a` is the last character of the first, `b`
 * the first of the second.
 */
function apart(a: string, b: string): boolean {
  const letter = /[\w$#@\\\x80-\uffff]/;
  if (letter.test(a)) return letter.test(b) || b === "." || b === "/";
  return a === "/" || b === "/" || (a === b && (a === "+" || a === "-")) || (a === "<" && b === "!") || (a === "-" && b === ">");
}

/** `js` without comments and unneeded whitespace. `name` is used in error messages. */
export function shorten(name: string, js: string): string {
  const out: string[] = [];
  /** The last character written. */
  let last = "";
  let i = 0;
  let after: After = "pattern";
  /** The token before this one if it was a word with no dot before it, else "". */
  let word = "";
  /** The open brackets: what a "/" means after each closes, or "template" for a "${". */
  const open: (After | "template")[] = [];
  const put = (text: string) => {
    out.push(text);
    last = text[text.length - 1];
  };
  const stop = (what: string): never => {
    throw new Error(`${name}: ${what}: "${js.slice(Math.max(0, i - 40), i + 40)}"`);
  };
  const take = (piece: RegExp): string => {
    piece.lastIndex = i;
    const got = piece.exec(js)?.[0] ?? "";
    i += got.length;
    return got;
  };
  /** Copies a template's text from `i` to its end or the next "${". */
  const template = () => {
    const text = take(TEMPLATE) || stop("a template without an end");
    put(text);
    if (text.endsWith("`")) after = "divide";
    else {
      open.push("template");
      after = "pattern";
    }
  };
  while (i < js.length) {
    const blank = take(BLANK);
    if (i >= js.length) break;
    if (blank.includes("\n")) {
      if (last && last !== "\n") put("\n");
    } else if (blank && last && apart(last, js[i])) put(" ");
    const c = js[i];
    const before = word;
    word = "";
    if (c === '"' || c === "'") {
      put(take(STRING) || stop("a string without an end"));
      after = "divide";
    } else if (c === "`") {
      i++;
      put(c);
      template();
    } else if (/\d/.test(c) || (c === "." && /\d/.test(js[i + 1] ?? ""))) {
      put(take(NUMBER));
      after = "divide";
    } else if (/[\w$#@\\\x80-\uffff]/.test(c)) {
      const own = js[i - 1] === "." && js[i - 2] !== ".";
      const got = take(NAME) || stop("a name that cannot be read");
      put(got);
      word = own ? "" : got;
      after = !own && BEFORE_VALUE.has(got) ? "pattern" : "divide";
      // `for await (` opens a condition as `for (` does.
      if (got === "await" && before === "for") word = "for";
    } else if (c === "/") {
      if (after === "unknown") stop("a division or a pattern, after a closing bracket");
      if (after === "pattern") {
        put(take(PATTERN) || stop("a pattern without an end"));
        after = "divide";
      } else {
        i++;
        put(c);
        after = "pattern";
      }
    } else if (c === "+" || c === "-") {
      // `++` and `--` leave `after` as it was: after a value they are postfix, and a "/" that follows divides.
      const twice = js[i + 1] === c;
      put(twice ? c + c : c);
      i += twice ? 2 : 1;
      if (!twice) after = "pattern";
    } else {
      i++;
      put(c);
      if (c === "(") open.push(CONDITION.has(before) ? "pattern" : "divide");
      else if (c === "[") open.push("divide");
      else if (c === "{") open.push("unknown");
      if (c === ")" || c === "]" || c === "}") {
        const was = open.pop() ?? stop("a bracket closed that was not opened");
        if (was === "template") template();
        else after = was;
      } else after = "pattern";
    }
  }
  if (open.length) stop("a bracket without an end");
  return out.join("");
}
