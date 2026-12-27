// A before-and-after table for a second screen: one line for each figure (or for each member), better
// and worse by an arrow and by colour, and under it the answer in a line. It is laid out in whole device
// pixels by `layout` (plain, so a game's tests can lay out its longest names and most lines) and drawn
// on a canvas in the look the panels wear. A game says what to compare; nothing here knows a game.
//
// Nothing is cut short. When the lines do not fit, the letters go down a Size, never under the small
// print's, and headings wrap; in a narrow box the parts then go under each other; then the notes go,
// last first; only a box still too small takes smaller letters.

import type { PagePanel } from "../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "./panelfit.ts";

/** One figure: `now` empty when there is nothing to compare with. `dir`: 1 better, -1 worse, 0 the same. */
export interface CompareCell {
  now: string;
  after: string;
  dir: number;
  /** The colour of a gain or a loss without its mark (a price the purse cannot pay). */
  plain?: boolean;
}
export interface CompareRow {
  label: string;
  /** A few smaller words under the label. */
  what?: string;
  cells: CompareCell[];
  /** The line the game's cursor is on. */
  on?: boolean;
}
export interface CompareTable {
  title: string;
  sub: string;
  price: string;
  purse: string;
  /** The shop will refuse: the price is more than the money held, or no bag has room. */
  short: boolean;
  /** "one": a line for each figure, now and after. "many": a line for each member, a column for each figure. */
  layout: "one" | "many";
  heads: string[];
  rows: CompareRow[];
  /** The answer, and whether it is good news (1), bad (-1) or neither. */
  verdict: string;
  tone: number;
  notes: string[];
}

export type Tone = "text" | "dim" | "good" | "bad" | "line" | "band";
export type Mark = "up" | "down" | "to";
export type Op =
  | { op: "text"; x: number; y: number; px: number; tone: Tone; text: string }
  | { op: "rect"; x: number; y: number; w: number; h: number; tone: Tone }
  | { op: "mark"; x: number; y: number; px: number; tone: Tone; mark: Mark };

/** Letter sizes as whole numbers: a letter's em is ten times this in device pixels. */
export interface Scales {
  small: number;
  body: number;
  head: number;
}
export type Measure = (text: string, px: number) => number;

/** Our own drawing of the marks, one bit a pixel of the letters: the arrows, and the "%" the game's font lacks. */
export const MARKS: Record<Mark | "%", { width: number; rows: number[] }> = {
  up: { width: 7, rows: [0, 0x10, 0x38, 0x7c, 0xfe, 0, 0] },
  down: { width: 7, rows: [0, 0xfe, 0x7c, 0x38, 0x10, 0, 0] },
  to: { width: 7, rows: [0, 0x10, 0x18, 0xfc, 0x18, 0x10, 0] },
  "%": { width: 7, rows: [0xc2, 0xc6, 0x0c, 0x18, 0x30, 0x66, 0x86] },
};

const toneOf = (dir: number): Tone => (dir > 0 ? "good" : dir < 0 ? "bad" : "text");

/** Words on lines of at most `width`; a word is never broken. */
export function wrap(text: string, px: number, width: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && measure(`${last} ${word}`, px) <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * One try at given sizes: the marks to draw, and what they take. `narrow`, for a table of one now and
 * one after: the two headings go on lines of their own, and the figures under their label where the
 * box has no room for both side by side.
 */
function place(
  v: CompareTable,
  width: number,
  s: Scales,
  notes: number,
  measure: Measure,
  narrow = false,
  stretch = 0,
): { ops: Op[]; width: number; height: number } {
  const ops: Op[] = [];
  const [small, body, head] = [s.small * 10, s.body * 10, s.head * 10];
  const pad = body * 0.5;
  let widest = 0;
  const reach = (x: number) => {
    widest = Math.max(widest, x);
  };
  const text = (words: string, x: number, y: number, px: number, tone: Tone): number => {
    if (words) ops.push({ op: "text", x: Math.round(x), y: Math.round(y), px, tone, text: words });
    const end = x + measure(words, px);
    reach(end);
    return end;
  };
  /** Two ends of a line, or two lines when they would meet. Returns the height taken. */
  const ends = (left: [string, number, Tone], right: [string, number, Tone], y: number): number => {
    const w = measure(right[0], right[1]);
    const tall = Math.max(left[1], right[1]) * 1.15;
    const leftEnd = pad + measure(left[0], left[1]);
    if (right[0] ? leftEnd + body + w + pad <= width : leftEnd + pad <= width) {
      text(left[0], pad, y + (tall / 1.15 - left[1]) * 0.7, left[1], left[2]);
      if (right[0]) text(right[0], width - pad - w, y + (tall / 1.15 - right[1]) * 0.7, right[1], right[2]);
      return tall;
    }
    const lines = wrap(left[0], left[1], width - 2 * pad, measure);
    for (const [i, line] of lines.entries()) text(line, pad, y + i * left[1] * 1.15, left[1], left[2]);
    if (right[0]) text(right[0], pad, y + lines.length * left[1] * 1.15, right[1], right[2]);
    return (lines.length * left[1] + (right[0] ? right[1] : 0)) * 1.15;
  };

  // The heading: what it is and what it costs.
  const band: Op = { op: "rect", x: 0, y: 0, w: width, h: 0, tone: "band" };
  ops.push(band);
  let y = body * 0.3;
  y += ends([v.title, head, "text"], [v.price, head, "text"], y);
  y += ends([v.sub, small, "dim"], [v.purse, v.purse && v.short ? body : small, v.short ? "bad" : "dim"], y);
  y += body * 0.2;
  band.h = Math.round(y);
  y += body * 0.3;

  // The table. Every column is as wide as its widest words.
  if (v.rows.length) {
    const gap = body * 0.6;
    let labels = Math.max(...v.rows.map((r) => Math.max(measure(r.label, body), measure(r.what ?? "", small))));
    const mark = (MARKS.up.width / 10) * body;
    const columns = v.rows[0]!.cells.map((_, i) => {
      const cells = v.rows.map((r) => r.cells[i]!);
      const now = Math.max(...cells.map((c) => measure(c.now, body)));
      const after = Math.max(...cells.map((c) => measure(c.after, body)));
      return { now, after };
    });
    const one = v.layout === "one";
    // In the one-member table the headings stand over their own columns; else over the whole cell.
    // Two long names go on to more lines rather than widen the table past the box.
    let heads = v.heads.map((h) => [h]);
    if (one && v.heads.length && !narrow) {
      const c = columns[0]!;
      const most = v.heads.map((h) => measure(h, small));
      const least = v.heads.map((h, i) => Math.max(i ? c.after : c.now, ...h.split(" ").map((word) => measure(word, small))));
      const rest = width - 2 * pad - labels - gap * 2.4 - (c.now ? gap * 0.5 + mark + gap : 0) - mark;
      let spare = Math.max(0, rest - (least[0] ?? 0) - (least[1] ?? 0));
      const wides = least.map((n, i) => {
        const more = Math.min(
          Math.max(0, most[i]! - n),
          i ? spare : Math.max(spare / 2, spare - Math.max(0, (most[1] ?? 0) - (least[1] ?? 0))),
        );
        spare -= more;
        return n + more;
      });
      c.now = wides[0] ?? c.now;
      c.after = wides[1] ?? c.after;
      heads = v.heads.map((h, i) => wrap(h, small, wides[i]! + 0.5, measure));
    }
    const arrow = (c: { now: number }) => (c.now ? mark + gap : 0);
    const wide = (c: { now: number; after: number }, i: number) =>
      Math.max(c.now + (c.now ? gap * 0.5 : 0) + arrow(c) + c.after + gap * 0.5 + mark, one ? 0 : measure(v.heads[i]!, small));
    const figures = columns.reduce((n, c, i) => n + gap * 1.4 + wide(c, i), 0);
    const over = narrow && pad * 2 + labels + figures > width;
    // Over the figures, the few smaller words stand behind their label.
    const behind = over ? Math.max(...v.rows.map((r) => measure(r.label, body))) + gap : 0;
    if (over) {
      labels = 0;
      reach(pad * 2 + behind + Math.max(...v.rows.map((r) => measure(r.what ?? "", small))));
    }
    const total = labels + figures;
    reach(pad * 2 + total);
    const spare = Math.max(0, width - 2 * pad - total) / (columns.length + (one ? 1 : 0));
    const starts: number[] = [];
    let x = pad + labels;
    columns.forEach((c, i) => {
      x += gap * 1.4 + (one ? Math.min(spare, body * 2) : spare);
      starts.push(x);
      x += wide(c, i);
    });
    const afterAt = (i: number) =>
      starts[i]! + columns[i]!.now + (columns[i]!.now ? gap * 0.5 : 0) + arrow(columns[i]!) + (one ? Math.min(spare, body) : 0);
    if (v.heads.length && narrow) {
      const end = text(v.heads[0]!, pad, y, small, "dim");
      const to = (MARKS.to.width / 10) * small;
      const beside = end + small * 0.9 + to + measure(v.heads[1] ?? "", small) + pad <= width;
      if (!beside) y += small * 1.15;
      const x = beside ? end + small * 0.5 : pad;
      ops.push({ op: "mark", x: Math.round(x), y: Math.round(y), px: small, tone: "dim", mark: "to" });
      text(v.heads[1] ?? "", x + to + small * 0.4, y, small, "dim");
      y += small * 1.2;
    } else if (v.heads.length) {
      for (const [i, lines] of heads.entries())
        for (const [n, line] of lines.entries()) text(line, one && i ? afterAt(0) : starts[i]!, y + n * small * 1.1, small, "dim");
      y += small * (0.1 + 1.1 * Math.max(...heads.map((lines) => lines.length)));
    }
    const what = v.rows.some((r) => r.what);
    const tall = (over ? body * 2.2 : body * 1.3 + (what ? small * 1.1 : 0)) + stretch;
    for (const row of v.rows) {
      ops.push({ op: "rect", x: 0, y: Math.round(y), w: width, h: Math.max(1, Math.round(s.body / 2)), tone: "line" });
      if (row.on) ops.push({ op: "rect", x: 0, y: Math.round(y), w: Math.round(pad * 0.5), h: Math.round(tall), tone: "text" });
      const under = row.what && !over ? small * 1.1 : 0;
      const top = y + (tall - body * (over ? 2 : 0.85) - under) / 2;
      text(row.label, pad, top, body, "text");
      if (row.what) text(row.what, pad + behind, over ? top + (body - small) * 0.7 : top + body * 1.1, small, "dim");
      const middle = over ? top + body * 1.15 : y + (tall - body * 0.85) / 2;
      row.cells.forEach((c: CompareCell, i) => {
        if (c.now) {
          text(c.now, starts[i]!, middle, body, c.dir ? "text" : "dim");
          ops.push({ op: "mark", x: Math.round(afterAt(i) - gap - mark), y: Math.round(middle), px: body, tone: "dim", mark: "to" });
        }
        const end = text(c.after, afterAt(i), middle, body, c.dir ? toneOf(c.dir) : c.now ? "dim" : "text");
        if (c.dir && !c.plain) {
          const at = one
            ? Math.min(Math.max(end + gap, starts[i]! + wide(columns[i]!, i) + spare * 0.5), width - pad - mark)
            : end + gap * 0.5;
          ops.push({
            op: "mark",
            x: Math.round(at),
            y: Math.round(middle),
            px: body,
            tone: toneOf(c.dir),
            mark: c.dir > 0 ? "up" : "down",
          });
          reach(at + mark);
        }
      });
      y += tall;
    }
    ops.push({ op: "rect", x: 0, y: Math.round(y), w: width, h: Math.max(1, Math.round(s.body / 2)), tone: "line" });
    y += body * 0.4;
  }

  // The answer.
  const bar: Op = {
    op: "rect",
    x: 0,
    y: Math.round(y),
    w: Math.max(2, Math.round(body * 0.2)),
    h: 0,
    tone: v.tone ? toneOf(v.tone) : "dim",
  };
  const from = y;
  ops.push(bar);
  y += body * 0.1;
  for (const line of wrap(v.verdict, head, width - 2 * pad, measure)) {
    text(line, pad, y, head, v.tone < 0 ? "bad" : "text");
    y += head * 1.1;
  }
  for (const note of v.notes.slice(0, notes)) {
    y += small * 0.15;
    for (const line of wrap(note, small, width - 2 * pad, measure)) {
      text(line, pad, y, small, "dim");
      y += small * 1.15;
    }
  }
  bar.h = Math.round(y - from);
  return { ops, width: widest, height: y };
}

/** The members' table as a line for each figure that changes, for a box too narrow for its columns. */
function stacked(v: CompareTable): CompareTable {
  const rows = v.rows.flatMap((r) => r.cells.flatMap((c, i) => (c.dir || !c.now ? [{ ...r, what: v.heads[i]!, cells: [c] }] : [])));
  const heads = rows.some((r) => r.cells[0]!.now) ? ["Now", "After"] : [];
  const capitals = v.heads.every((h) => h === h.toUpperCase());
  return { ...v, layout: "one", heads: capitals ? heads.map((h) => h.toUpperCase()) : heads, rows };
}

/** The panel in a box of `width` by `height` device pixels. */
export function layout(
  v: CompareTable,
  width: number,
  height: number,
  scales: Scales,
  measure: Measure,
): { ops: Op[]; scales: Scales; notes: number } {
  const down = (by: number, least: number): Scales => {
    const step = (k: number) => Math.max(least, k - by);
    return { small: step(scales.small), body: step(scales.body), head: step(scales.head) };
  };
  const ways = v.layout === "many" ? [v, stacked(v)] : [v];
  // A narrow box (a column beside the game) keeps its letters: the last way again, its parts under each other.
  const all = [...ways.map((way) => [way, false] as const), [ways[ways.length - 1]!, true] as const];
  const tries: [readonly [CompareTable, boolean], Scales, number][] = [];
  for (const way of all)
    for (let by = 0; by <= Math.max(0, scales.head - scales.small); by++) tries.push([way, down(by, scales.small), v.notes.length]);
  for (const way of all) {
    for (let n = v.notes.length - 1; n >= 0; n--) tries.push([way, down(scales.head, scales.small), n]);
  }
  for (let k = scales.small - 1; k >= 1; k--)
    for (const notes of [v.notes.length, 0]) for (const way of all) tries.push([way, { small: k, body: k, head: k }, notes]);
  for (const [i, [[way, narrow], s, notes]] of tries.entries()) {
    const got = place(way, width, s, notes, measure, narrow);
    if ((got.height > height || got.width > width + 0.5) && i < tries.length - 1) continue;
    // Room to spare opens the lines of the table a little.
    const stretch = way.rows.length ? Math.min(s.body * 6, Math.max(0, (height - got.height) / way.rows.length)) : 0;
    return { ops: place(way, width, s, notes, measure, narrow, stretch).ops, scales: s, notes };
  }
  return { ops: [], scales, notes: 0 };
}

/** Colours for a gain and a loss that read on a dark or blue window and on the plain look's back. */
export const GAIN = "#8be9a0";
export const LOSS = "#ffaaa5";

const blend = (a: string, b: string, share: number): string => {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map(Number);
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((n, i) => Math.round(n * share + (y[i] ?? 0) * (1 - share))).join(",")})`;
};

function drawOps(ctx: CanvasRenderingContext2D, ops: Op[], family: string, themed: boolean, colours: Record<Tone, string>): void {
  const bits = (name: Mark | "%", x: number, y: number, px: number) => {
    const k = px / 10;
    MARKS[name].rows.forEach((row, r) => {
      for (let c = 0; c < 8; c++) if (row & (0x80 >> c)) ctx.fillRect(x + c * k, y + r * k, k, k);
    });
  };
  for (const o of ops) {
    ctx.fillStyle = colours[o.tone];
    if (o.op === "rect") ctx.fillRect(o.x, o.y, o.w, o.h);
    else if (o.op === "mark") bits(o.mark, o.x, o.y, o.px);
    else {
      ctx.font = `${o.px}px ${family}`;
      ctx.textBaseline = "alphabetic";
      let x = o.x;
      // The letters stand on the seventh of the ten dots; the "%" is drawn here in the game's look.
      o.text.split(themed ? "%" : /(?!)/).forEach((part, i) => {
        if (i) {
          bits("%", x, o.y, o.px);
          x += advance("%", o.px);
        }
        ctx.fillText(part, x, o.y + o.px * 0.7);
        x += ctx.measureText(part).width;
      });
    }
  }
}
const advance = (name: Mark | "%", px: number) => ((MARKS[name].width + 1) * px) / 10;

/** The same table for a font with no small letters. */
export function inCapitals<V extends CompareTable>(v: V): V {
  const up = (s: string) => s.toUpperCase();
  return {
    ...v,
    title: up(v.title),
    sub: up(v.sub),
    price: up(v.price),
    purse: up(v.purse),
    heads: v.heads.map(up),
    rows: v.rows.map((r) => ({
      ...r,
      label: up(r.label),
      ...(r.what ? { what: up(r.what) } : {}),
      cells: r.cells.map((c) => ({ ...c, now: up(c.now), after: up(c.after) })),
    })),
    verdict: up(v.verdict),
    notes: v.notes.map(up),
  };
}

/** What the panel says, for a screen reader. */
const spoken = (v: CompareTable) =>
  [
    v.title,
    v.sub,
    v.price,
    v.purse,
    ...v.rows.map((r) => `${r.label} ${r.cells.map((c) => (c.now ? `${c.now} to ${c.after}` : c.after)).join(", ")}`),
    v.verdict,
    ...v.notes,
  ]
    .filter(Boolean)
    .join(". ");

/**
 * The letters without a game's look, from the page's unit in device pixels. They go in steps of ten
 * pixels, so a small unit (a column beside the game on a common monitor) would round down to letters too
 * small to read: the unit is never taken under the one that gives Size 3, and Size 2 for the small print (where a column is narrow, all of it is Size 2).
 */
export function plainScales(unit: number): Scales {
  const size = (units: number) => Math.floor((Math.max(unit, 5.8) * units) / 10);
  const body = size(5.2);
  // From Size 4 (a handheld's second screen) the small print is never under Size 4.
  return { body, head: size(6.4), small: body >= 4 ? smallFor(body) : body - 1 };
}

/** The Size of the small print beside rows of Size `body`. */
export const smallFor = (body: number): number => Math.max(1, Math.min(body, Math.max(4, body - 1)));

export interface ComparePanelOptions<V> {
  /** The tab's name for a view. */
  tab(view: V): string;
  /** What a tap on this view asks of the game's logic (to put a level gained away), or null. */
  tap?(view: V): unknown;
  /** The game's named colour (its look's `accents`) the heading stands in; without it, a tint of the text. */
  band?: string;
  /** The panel's id and title, for a game that names the page itself. */
  id?: string;
  title?: string;
  /** A game whose look has no place for fainter words: the small print in the colour of the rest. */
  noDim?: boolean;
  /** Sizes above the look's to begin with; the table still goes down until it fits. */
  up?: number;
}

/**
 * The panel itself. Its letters follow the game's look: a theme that writes capitals only
 * (`text-transform: uppercase` on `.compare-table`) gets capitals here too.
 */
export const comparePanel = <V extends CompareTable>(options: ComparePanelOptions<V>): PagePanel<{ compare?: V | null }> => ({
  id: options.id ?? "compare",
  title: options.title ?? "Compare",
  tabLabel: ({ compare }) => (compare ? options.tab(compare) : null),
  draw(root, { compare }, size, tools) {
    if (!compare) return;
    let canvas = root.firstElementChild as HTMLCanvasElement | null;
    if (!canvas?.classList.contains("compare-table")) {
      canvas = document.createElement("canvas");
      canvas.className = "compare-table";
      canvas.setAttribute("role", "img");
      canvas.style.display = "block";
      root.replaceChildren(canvas);
    }
    const asked = options.tap?.(compare) ?? null;
    canvas.onclick = asked === null ? null : () => tools?.act(asked);
    const css = getComputedStyle(root);
    const capitals = getComputedStyle(canvas).textTransform === "uppercase";
    // The Sizes the game's look is worn at (panelstyle.ts); the plain look's from the same units.
    const [body, head] =
      (canvas.classList.contains("gs-on") ? (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale : undefined)
        ?.split(",")
        .map(Number) ?? [];
    const dpr = window.devicePixelRatio || 1;
    const plain = plainScales(size.mm * dpr);
    // The small print is a Size under the rows, but never under Size 4 where the rows are Size 4 or more:
    // on a handheld's second screen Size 3 is too small to read.
    const worn: Scales = body === undefined ? plain : { body, head: head ?? plain.head, small: smallFor(body) };
    const up = options.up ?? 0;
    const scales: Scales = up ? { body: worn.body + up, head: worn.head + up, small: smallFor(worn.body + up) } : worn;
    const themed = body !== undefined && css.fontFamily.includes("window-");
    if (drewAlready(canvas, [compare, scales, capitals, css.fontFamily, css.color, css.backgroundColor], size)) return;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    canvas.setAttribute("aria-label", spoken(compare));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const measure: Measure = (text, px) => {
      ctx.font = `${px}px ${css.fontFamily}`;
      const parts = text.split(themed ? "%" : /(?!)/);
      return parts.reduce((n, part) => n + ctx.measureText(part).width, 0) + (parts.length - 1) * advance("%", px);
    };
    const onTheme = canvas.classList.contains("gs-on");
    const back = onTheme ? css.getPropertyValue("--gs-back") || css.backgroundColor : "#141821";
    drawOps(
      ctx,
      layout(capitals ? inCapitals(compare) : compare, canvas.width, canvas.height, scales, measure).ops,
      css.fontFamily,
      themed,
      {
        text: css.color,
        dim: options.noDim ? css.color : blend(css.color, rgbOf(ctx, back), 0.8),
        good: GAIN,
        bad: LOSS,
        line: blend(css.color, rgbOf(ctx, back), 0.3),
        band: (onTheme && options.band && css.getPropertyValue(`--gs-${options.band}`).trim()) || blend(css.color, rgbOf(ctx, back), 0.1),
      },
    );
  },
});

/** Any colour the page gives, as "rgb(...)": the canvas reads it. */
function rgbOf(ctx: CanvasRenderingContext2D, colour: string): string {
  ctx.fillStyle = "#141821";
  ctx.fillStyle = colour.trim();
  const hex = String(ctx.fillStyle);
  const n = Number.parseInt(hex.slice(1), 16);
  return hex.startsWith("#") ? `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})` : hex;
}
