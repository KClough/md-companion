// The pages drawn letter by letter on a canvas, in the look the panels wear: the map of the area, the foes in
// the room, the weapons with their moves, and the spirit gems. Everything is the size of the rows (Size 4 on
// a handheld's second screen) and none of it is grey. Pure drawing.

import { GAIN, LOSS } from "../../shared/comparetable.ts";
import type { MapZoom, PlanOf, ZoomPlan } from "../../shared/mapzoom.ts";
import { GOLD, SKY } from "../../sword-of-vermilion/companion/pages.ts";
import type { Pen } from "../../sword-of-vermilion/companion/pages.ts";
import type { AreaView, SignKind } from "../atlas.ts";
import type { ArmsView, FoesView, GemsView, Guide, WayView } from "../guide.ts";
import { SPIRITS } from "../panels.ts";

const DARK = "#0b0911";
const UNSEEN = "#1c1a24";
/** Nothing, floor, a thing, water, wall, a drop; the room Ali is in lighter than the rest. */
const GROUND = ["", "#8f7d56", "#64563f", "#24487a", "#353a45", "#160f1c"];
const GROUND_HERE = ["", "#d2b87e", "#8a7658", "#3a72bd", "#525a69", "#1f1528"];
/** One colour a spirit, for its places and its gems. */
export const SPIRIT_COLOUR = ["#5fb4ff", "#ff6a4d", "#c9a6ff", "#7be07b"];

const SIGNS: Record<SignKind, { colour: string; key: string }> = {
  chest: { colour: GOLD, key: "chest" },
  opened: { colour: GOLD, key: "opened" },
  key: { colour: "#ffffff", key: "key" },
  gem: { colour: "#ff89ca", key: "gem" },
  lock: { colour: LOSS, key: "locked" },
  shut: { colour: "#ffffff", key: "shut" },
  switch: { colour: "#ff9f4a", key: "switch" },
  water: { colour: SPIRIT_COLOUR[0], key: SPIRITS[0] },
  fire: { colour: SPIRIT_COLOUR[1], key: SPIRITS[1] },
  mirror: { colour: SPIRIT_COLOUR[2], key: SPIRITS[2] },
  plant: { colour: SPIRIT_COLOUR[3], key: SPIRITS[3] },
};
const NOT_SEEN = "#5ce1e6";
const LEAVES = "#c9b3ff";
const LETTER: Partial<Record<SignKind, string>> = { water: "W", fire: "F", mirror: "S", plant: "P" };

function clear(p: Pen): void {
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
}

// ---- the map of the area

/** How the area lies in a box for a zoom; null: all of it. */
export function areaPlan(v: AreaView, w: number, h: number): PlanOf {
  const left = Math.min(...v.rooms.map((r) => r.x));
  const top = Math.min(...v.rooms.map((r) => r.y));
  const right = Math.max(...v.rooms.map((r) => r.x + r.w));
  const bottom = Math.max(...v.rooms.map((r) => r.y + r.h));
  const pad = 2;
  const fit = Math.min(w / (right - left + 2 * pad), h / (bottom - top + 2 * pad), w / 40);
  const hold = (at: number, a: number, b: number, half: number) =>
    b - a + 2 * pad <= 2 * half ? (a + b) / 2 : Math.max(a - pad + half, Math.min(b + pad - half, at));
  const here = v.ali ?? { x: (left + right) / 2, y: (top + bottom) / 2 };
  return (zoom: MapZoom | null): ZoomPlan => {
    if (!zoom || zoom.cell <= fit) return { cell: fit, centre: { x: (left + right) / 2, y: (top + bottom) / 2 }, zoomed: false };
    const at = zoom.centre ?? here;
    return {
      cell: zoom.cell,
      centre: { x: hold(at.x, left, right, w / 2 / zoom.cell), y: hold(at.y, top, bottom, h / 2 / zoom.cell) },
      zoomed: true,
    };
  };
}
/** The zoom that shows the rooms round Ali, or null where all of the area shows about as large. */
export function nearZoom(plan: PlanOf, w: number): MapZoom | null {
  const cell = Math.round(w / 130);
  return cell > plan(null).cell * 1.25 ? { cell, centre: null } : null;
}
interface KeyWord {
  words: string;
  colour?: string;
  /** Its sign on the map, drawn before the word. */
  sign?: SignKind | "door";
  x: number;
  line: number;
}
/** The box the map has on the page, and what stands under it: the way in words, then the signs that are on it. */
export function areaBox(
  p: Pen,
  v: AreaView,
  way: WayView | null,
): { box: { x: number; y: number; w: number; h: number }; lines: string[]; key: KeyWord[] } {
  const lines = way ? p.lines((way.way.length ? way.way : [way.goal]).join(" "), p.w) : [];
  const words: Omit<KeyWord, "x" | "line">[] = [
    ...(v.ways.some((w) => !w.out) ? [{ words: "not seen", colour: NOT_SEEN, sign: "door" as const }] : []),
    ...(v.ways.some((w) => w.out) ? [{ words: "leaves here", colour: LEAVES, sign: "door" as const }] : []),
    ...(v.links.length ? [{ words: "1-1: same door" }] : []),
    ...(Object.keys(SIGNS) as SignKind[])
      .filter((kind) => v.signs.some((m) => m.kind === kind))
      .map((kind) => ({ words: SIGNS[kind].key, colour: SIGNS[kind].colour, sign: kind })),
  ];
  const key: KeyWord[] = [];
  let x = 0;
  let line = 0;
  for (const word of words) {
    const wide = p.measure(word.words) + (word.sign ? p.body : 0);
    if (x && x + wide > p.w) {
      x = 0;
      line++;
    }
    key.push({ ...word, x, line });
    x += wide + p.body * 0.6;
  }
  const tall = lines.length + (key.length ? line + 1 : 0);
  const top = Math.round(p.head * 1.35);
  return { box: { x: 0, y: top, w: p.w, h: Math.max(40, p.h - top - tall * p.line - p.body * 0.4) }, lines, key };
}

export function drawArea(p: Pen, v: AreaView, way: WayView | null, zoom: MapZoom | null): void {
  clear(p);
  const { box, lines, key } = areaBox(p, v, way);
  const plan = areaPlan(v, box.w, box.h)(zoom);
  const k = plan.cell;
  const { ctx } = p;
  const X = (x: number) => box.x + box.w / 2 + (x - plan.centre.x) * k;
  const Y = (y: number) => box.y + box.h / 2 + (y - plan.centre.y) * k;
  p.fill(box.x, box.y, box.w, box.h, DARK);
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  const off = (x: number, y: number, w: number, h: number) =>
    X(x + w) < box.x || X(x) > box.x + box.w || Y(y + h) < box.y || Y(y) > box.y + box.h;
  // Ali's room last, over a neighbour that shares a wall with it.
  for (const r of [...v.rooms].sort((a, b) => Number(!!a.rows) - Number(!!b.rows) || Number(a.here) - Number(b.here))) {
    if (off(r.x, r.y, r.w, r.h)) continue;
    if (!r.rows) {
      p.fill(X(r.x) + 1, Y(r.y) + 1, r.w * k - 2, r.h * k - 2, UNSEEN);
      continue;
    }
    const colours = r.here ? GROUND_HERE : GROUND;
    r.rows.forEach((row, j) => {
      let x = r.x;
      for (let i = 0; i < row.length; i += 2) {
        const run = row.charCodeAt(i + 1) - 48;
        const colour = colours[Number(row[i])];
        const y = r.y + j;
        // Edges on whole pixels, so that no seam shows between the rows.
        const [left, top] = [Math.round(X(x)), Math.round(Y(y))];
        if (colour) p.fill(left, top, Math.round(X(x + run)) - left, Math.round(Y(y + 1)) - top, colour);
        x += run;
      }
    });
  }
  const m = Math.max(p.body * 0.18, Math.min(p.body * 0.36, k * 1.3));
  const inside = (x: number, y: number, r: number) => x >= box.x + r && x <= box.x + box.w - r && y >= box.y + r && y <= box.y + box.h - r;
  const block = (x: number, y: number, half: number, colour: string) => p.fill(x - half, y - half, half * 2, half * 2, colour);
  const disc = (x: number, y: number, r: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const line = (points: [number, number][], wide: number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = wide;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const q of points.slice(1)) ctx.lineTo(...q);
    ctx.stroke();
  };
  for (const w of v.ways) {
    const [x, y] = [X(w.x), Y(w.y)];
    if (!inside(x, y, m)) continue;
    block(x, y, m * 0.9 + 2, DARK);
    block(x, y, m * 0.9, w.out ? LEAVES : NOT_SEEN);
  }
  for (const hop of v.path) {
    const ends: [number, number][] = [
      [X(hop.from[0]), Y(hop.from[1])],
      [X(hop.to[0]), Y(hop.to[1])],
    ];
    line(ends, Math.max(8, m * 0.8), DARK);
    line(ends, Math.max(4, m * 0.45), GAIN);
  }
  const roomy = m >= p.body * 0.3;
  const sign = (kind: SignKind, x: number, y: number, m: number, roomy: boolean) => {
    const { colour } = SIGNS[kind];
    const letter = LETTER[kind];
    if (letter) {
      disc(x, y, m * (roomy ? 1.35 : 1) + 2, DARK);
      if (!roomy) disc(x, y, m, colour);
      else p.text(letter, x - p.measure(letter) / 2, y - p.body * 0.4, colour);
    } else if (kind === "lock") {
      for (const [wide, ink] of [
        [m, DARK],
        [m * 0.5, colour],
      ] as const) {
        const cross = (d: number) =>
          line(
            [
              [x - m, y - m * d],
              [x + m, y + m * d],
            ],
            wide,
            ink,
          );
        cross(1);
        cross(-1);
      }
    } else if (kind === "shut") {
      p.fill(x - m * 1.3 - 2, y - m * 0.4 - 2, m * 2.6 + 4, m * 0.8 + 4, DARK);
      p.fill(x - m * 1.3, y - m * 0.4, m * 2.6, m * 0.8, colour);
    } else if (kind === "switch") {
      disc(x, y, m + 2, DARK);
      disc(x, y, m, colour);
    } else {
      block(x, y, m + 2, DARK);
      block(x, y, m, colour);
      if (kind === "opened") block(x, y, m * 0.55, DARK);
    }
  };
  for (const s of v.signs) if (inside(X(s.x), Y(s.y), m)) sign(s.kind, X(s.x), Y(s.y), m, roomy);
  for (const l of v.links) {
    const [x, y] = [X(l.x), Y(l.y)];
    const words = String(l.n);
    const wide = p.measure(words);
    if (k < p.body / 14 || !inside(x, y, p.body * 0.6)) continue;
    p.fill(x - wide / 2 - 4, y - p.body * 0.6, wide + 8, p.body * 1.15, DARK);
    p.text(words, x - wide / 2, y - p.body * 0.45, "#ffffff");
  }
  const first = v.path[0];
  if (first) {
    ctx.strokeStyle = GAIN;
    ctx.lineWidth = Math.max(4, m * 0.45);
    ctx.beginPath();
    ctx.arc(X(first.to[0]), Y(first.to[1]), m * 1.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (v.ali) {
    const [x, y] = [X(v.ali.x), Y(v.ali.y)];
    disc(x, y, m * 1.5, DARK);
    disc(x, y, m * 1.15, "#ffffff");
  }
  ctx.restore();
  const end = p.text(`${v.name} `, 0, 0, undefined, p.head);
  const told = `${v.seen} of ${v.total} rooms seen`;
  if (end + p.measure(told) <= p.w) p.right(told, p.w, Math.round((p.head - p.body) * 0.7), GOLD);
  const under = box.y + box.h + p.body * 0.4;
  for (const [i, words] of lines.entries()) p.text(words, 0, under + i * p.line, GAIN);
  for (const w of key) {
    const y = under + (lines.length + w.line) * p.line;
    const at = p.body * 0.36;
    if (w.sign === "door") block(w.x + at, y + at, p.body * 0.24, w.colour!);
    else if (w.sign) sign(w.sign, w.x + at, y + at, p.body * 0.3, true);
    p.text(w.words, w.x + (w.sign ? p.body : 0), y, w.colour);
  }
}

// ---- foes

/** Words in columns: the first from the left edge, the others ending at theirs. */
function row(p: Pen, words: string[], ends: number[], colour?: string): boolean {
  if (p.y + p.body > p.h) return false;
  for (const [i, w] of words.entries())
    if (i) p.right(w, ends[i], p.y, colour);
    else p.text(w, 0, p.y, colour);
  p.y += p.line;
  return true;
}
function bar(p: Pen, share: number, high: number): void {
  p.fill(0, p.y, p.w, high, "#3a1010");
  p.fill(0, p.y, p.w * Math.max(0, Math.min(1, share)), high, "#e04040");
  p.y += high + p.body * 0.35;
}

export function drawFoes(p: Pen, v: FoesView, guide: Guide): boolean {
  clear(p);
  let fits = true;
  p.para(`In hand: ${v.weapon}, takes ${v.harm} a hit`, { colour: GOLD });
  p.para(`Ali: ${v.hp} of ${v.hpMax} health`, { colour: v.hp * 4 <= v.hpMax ? LOSS : undefined });
  p.gap(0.5);
  const big = v.rows.find((r) => r.guardian);
  if (big) {
    p.text(big.name, 0, p.y, undefined, p.head);
    const words = `${big.hp} of ${big.most}`;
    p.text(words, p.w - p.measure(words, p.head), p.y, GOLD, p.head);
    p.y += Math.round(p.head * 1.3);
    bar(p, big.hp / big.most, p.body * 1.1);
    p.para(`${big.blows} hits to go${big.harm ? `. One of its hits takes up to ${big.harm}` : ""}`);
    p.gap(0.4);
  }
  if (v.how) {
    if (guide.boss) for (const words of v.how) fits = p.para(words, { colour: GAIN }) && fits;
    else p.para("Show how: how this guardian is beaten.", { colour: SKY });
    p.gap(0.4);
  }
  const rest = v.rows.filter((r) => r !== big);
  if (!v.rows.length) p.para("No foes in this room.");
  if (rest.length) {
    const ends = [0, p.w * 0.58, p.w * 0.78, p.w];
    row(p, ["Foes here", "health", "hits", "harm"], ends, GOLD);
    for (const r of rest)
      fits = row(p, [r.count > 1 ? `${r.name} x${r.count}` : r.name, `${r.hp}/${r.most}`, r.blows, r.harm || "?"], ends) && fits;
    p.gap(0.3);
    fits = p.para("Hits: yours to beat one. Harm: one plain hit of its.") && fits;
  }
  return fits;
}

// ---- weapons and moves

export function drawArms(p: Pen, v: ArmsView, buttons: { A: string; B: string; C: string }): boolean {
  clear(p);
  let fits = true;
  const half = p.w / 2 + p.body * 0.5;
  const wide = p.w / 2 - p.body * 0.5;
  const ends = [wide * 0.76, wide];
  const top = p.y;
  p.text("Weapon", 0, top, GOLD);
  p.right("uses", ends[0], top, GOLD);
  p.right("harm", ends[1], top, GOLD);
  p.y += p.line;
  for (const r of v.rows) {
    const colour = r.inHand ? GOLD : r.held ? undefined : SKY;
    p.text(r.name, 0, p.y, colour);
    p.right(!r.held ? "none" : r.uses !== null ? String(r.uses) : r.id === 1 ? "" : "endless", ends[0], p.y, colour);
    p.right(r.harm.replace(" to ", "-"), ends[1], p.y, colour);
    p.y += p.line;
  }
  const left = p.y;
  p.y = top;
  p.text(v.moves.length ? "Moves" : "No moves with this", half, p.y, GOLD);
  if (v.moves.length) p.right("harm", p.w, p.y, GOLD);
  p.y += p.line;
  for (const m of v.moves) {
    const press = m.press.replace(/\{([ABC])\}/g, (_, b: "A" | "B" | "C") => buttons[b]);
    const harm = p.measure(m.harm.replaceAll(" to ", "-"));
    if (half + p.measure(`${press}: ${m.does} `) + harm <= p.w) p.text(m.does, p.text(`${press}: `, half, p.y, SKY), p.y);
    else {
      fits = p.para(press, { x: half, colour: SKY }) && fits;
      p.text(m.does, half, p.y);
    }
    p.right(m.harm.replaceAll(" to ", "-"), p.w, p.y);
    p.y += p.line;
  }
  p.y = Math.max(left, p.y) + p.body * 0.3;
  if (v.near)
    fits =
      p.para(
        `Lying here: ${v.near.name}${v.near.uses ? `, ${v.near.uses === 255 ? "endless" : `${v.near.uses} uses`}` : ""}. A hit takes ${v.near.now} now, ${v.near.harm} with it.`,
        {
          colour: GAIN,
        },
      ) && fits;
  const more = v.next ? ` At ${v.next.at}: knife and swords +${v.next.bonus}.` : "";
  return p.para(`Hearts: ${v.hearts} of 200${v.bonus ? `, +${v.bonus} harm` : ""}.${more}`, { colour: GOLD }) && fits;
}

// ---- gems

export function drawGems(p: Pen, v: GemsView, guide: Guide): boolean {
  clear(p);
  let fits = true;
  const stone = (x: number, y: number, kind: number) => {
    const s = p.body * 0.32;
    p.fill(x, y + p.body * 0.08, s * 2, s * 2, SPIRIT_COLOUR[kind]);
  };
  if (!guide.gems) {
    v.rows.forEach((r, i) => {
      stone(0, p.y + p.head * 0.1, i);
      p.text(r.spirit, p.body, p.y, undefined, p.head);
      const words = `${r.count} of 15`;
      p.text(words, p.w - p.measure(words, p.head), p.y, GOLD, p.head);
      p.y += Math.round(p.head * 1.25);
      const each = p.w / 15;
      for (let n = 0; n < 15; n++) p.fill(n * each + 2, p.y, each - 4, p.body * 0.5, n < r.count ? SPIRIT_COLOUR[i] : "#33303d");
      p.y += p.body * 0.8;
      fits = p.para(`${r.now}${r.next ? `. ${r.next[0].toUpperCase()}${r.next.slice(1)}` : ""}.`) && fits;
      p.gap(0.45);
    });
    fits = p.para("Each gem also gives 5 spirit points.", { colour: GOLD }) && fits;
    return p.para("Show where: the gems not taken yet, by place.", { colour: SKY }) && fits;
  }
  p.para(`${v.found} of ${v.total} known gems taken`, { colour: GOLD });
  if (v.nearest) for (const words of v.nearest) fits = p.para(words, { colour: GAIN }) && fits;
  p.gap(0.4);
  const half = p.w / 2 + p.body * 0.5;
  const tall = Math.ceil(v.left.length / 2);
  const top = p.y;
  v.left.forEach((l, i) => {
    const x = i < tall ? 0 : half;
    const y = top + (i % tall) * p.line;
    const end = p.text(l.area, x, y);
    const right = x + p.w / 2 - p.body * 0.5;
    const step = Math.min(p.body * 0.85, (right - end) / l.kinds.length);
    for (const [n, kind] of l.kinds.entries()) stone(right - (l.kinds.length - n) * step, y, kind);
  });
  p.y = top + tall * p.line + p.body * 0.3;
  if (p.y > p.h) fits = false;
  return p.para(`Blue ${SPIRITS[0]}, red ${SPIRITS[1]}, violet ${SPIRITS[2]}, green ${SPIRITS[3]}. Pink on the Area page.`) && fits;
}
