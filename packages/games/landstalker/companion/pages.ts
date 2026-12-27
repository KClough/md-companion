// The pages drawn letter by letter on a canvas, in the look the panels wear: Status, the map of the place
// Nigel is in, Goals, Gear, Life Stocks and the shop. All that is read here is the size of the rows
// (Size 4 on a handheld's second screen) and never fainter than the rest. Pure drawing.

import { GAIN, LOSS } from "../../shared/comparetable.ts";
import type { MapZoom, PlanOf, ZoomPlan } from "../../shared/mapzoom.ts";
import { GOLD, Pen, SKY } from "../../sword-of-vermilion/companion/pages.ts";
import type { FoeRow, GearRow, GearView, MapLook, RoomView, ShopRow, StocksView } from "../status.ts";
import type { Spot, StoryView, WayView } from "../story.ts";
import type { AreaMark, AreaView } from "../world.ts";

/** What a tap has opened, kept between sessions; all of it waits for the first tap. */
export interface Guide {
  /** The way to the next goal and what to do there. */
  how: boolean;
  /** The answer of a puzzle. */
  answer: boolean;
  /** Chests, keys, switches and locks on the map of the place. */
  marks: boolean;
  /** Where gear lies. */
  gear: boolean;
  /** Where Life Stocks lie. */
  life: boolean;
}
export const QUIET: Guide = { how: false, answer: false, marks: false, gear: false, life: false };

const n = (v: number) => v.toLocaleString("en");
const count = (v: number, one: string) => `${n(v)} ${one}${v === 1 ? "" : "s"}`;

/** A pen for this game's letters: two tiles tall, eleven pixels and three below the line, so the lines stand further apart. */
export class TallPen extends Pen {
  static of(p: Pen): TallPen {
    return new TallPen(p.ctx, p.w, p.h, p.s, p.family, p.colour);
  }
  override get line(): number {
    return Math.round(this.body * 1.28);
  }
  override para(words: string, o: { x?: number; w?: number; colour?: string; px?: number; floor?: number } = {}): boolean {
    const px = o.px ?? this.body;
    const x = o.x ?? 0;
    const step = Math.round(px * 1.28);
    const lines = this.lines(words, (o.w ?? this.w) - x, px);
    if (this.y + lines.length * step > (o.floor ?? this.h)) return false;
    for (const line of lines) {
      this.text(line, x, this.y, o.colour, px);
      this.y += step;
    }
    return true;
  }
  /** The system's letters reach a little over the line the game's own keep to. */
  override text(words: string, x: number, y: number, colour = this.colour, px = this.body): number {
    return super.text(words, x, y + (this.family.includes("window-") ? 0 : px * 0.12), colour, px);
  }
  override smaller(): TallPen | null {
    const p = super.smaller();
    return p && TallPen.of(p);
  }
}
/** From the top of a heading's letters to where smaller ones on the same line begin. */
const beside = (p: Pen) => Math.round((p.head - p.body) * 1.1);

function clear(p: Pen): void {
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
}
/** Words in columns: the first on the left of its column, the rest ending at theirs. False when they do not fit above the foot. */
function row(p: Pen, words: string[], ends: number[], colour?: string): boolean {
  if (p.y + p.line > p.h) return false;
  for (const [i, w] of words.entries())
    if (i) p.right(w, ends[i]!, p.y, colour);
    else p.text(w, 0, p.y, colour);
  p.y += p.line;
  return true;
}

export interface StatusPage {
  room: NonNullable<RoomView>;
  eke: { left: number; heals: number } | null;
  worn: string[];
  foes: FoeRow[];
}
export function drawStatus(p: Pen, v: StatusPage): boolean {
  clear(p);
  const { room } = v;
  p.para("Nigel", { px: p.head });
  p.gap(0.3);
  const half = p.w / 2 + p.body * 0.5;
  const pair = (left: [string, string, string?], right?: [string, string]) => {
    for (const [i, c] of [left, right].entries()) if (c) p.text(c[1], p.text(`${c[0]} `, i * half, p.y, GOLD), p.y, c[2]);
    p.y += p.line;
  };
  pair(["Health", `${room.health} / ${room.max}`, room.health * 4 <= room.max ? LOSS : undefined], ["Gold", n(room.gold)]);
  pair(["Room", String(room.room)], ["Position", `${room.x}, ${room.y}`]);
  if (v.eke) {
    p.text(`${v.eke.left}`, p.text("EkeEke ", 0, p.y, GOLD), p.y, v.eke.left ? undefined : LOSS);
    p.text(`Each heals ${count(Math.round(v.eke.heals * 10) / 10, "heart")}`, half, p.y);
    p.y += p.line;
  }
  let fits = true;
  if (v.worn.length) fits = p.para(v.worn.join(", "));
  if (room.guide) fits = p.para(room.guide.hint, { colour: SKY }) && fits;
  if (v.foes.length) {
    p.gap();
    const wide = p.w - p.body * 0.3;
    const ends = [0, wide * 0.6, wide * 0.8, wide];
    fits = row(p, ["Foes here", "hearts", "blows", "harm"], ends, GOLD) && fits;
    for (const f of v.foes) fits = row(p, [f.count > 1 ? `${f.name} x${f.count}` : f.name, f.left, f.blows, f.harm], ends) && fits;
    fits = p.para("Blows: plain ones, bar not full. Harm: the most one hit takes, in hearts.") && fits;
  }
  return fits;
}

/** Tilted as the game shows it, or from straight above; both in the units of the Map's own two views. */
const flat = (look: MapLook, x: number, y: number): [number, number] => (look === "top" ? [x, y] : [2 * (x - y), x + y]);

/** Letters keep clear of the map: its box on the page. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How the map of a place lies in a box for a zoom; null: all rooms seen. */
export function areaPlan(v: AreaView, look: MapLook, w: number, h: number): PlanOf {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of v.rooms)
    r.rows.forEach((line, j) => {
      let i = 0;
      for (let k = 0; k < line.length; k += 2) {
        const length = line.charCodeAt(k + 1) - 48;
        if (line[k] !== ".")
          for (const [a, b] of [
            [i, j],
            [i + length, j],
            [i, j + 1],
            [i + length, j + 1],
          ]) {
            const [x, y] = flat(look, r.x + a! * v.step, r.y + b! * v.step);
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        i += length;
      }
    });
  const pad = look === "top" ? 2 : 5;
  const fit = Math.min(w / (right - left + 2 * pad), h / (bottom - top + 2 * pad), w / (look === "top" ? 24 : 70));
  const here = flat(look, v.nigel.x + 0.5, v.nigel.y + 0.5);
  const hold = (at: number, a: number, b: number, half: number) =>
    b - a + 2 * pad <= 2 * half ? (a + b) / 2 : Math.max(a - pad + half, Math.min(b + pad - half, at));
  return (zoom: MapZoom | null): ZoomPlan => {
    if (!zoom || zoom.cell <= fit) return { cell: fit, centre: { x: (left + right) / 2, y: (top + bottom) / 2 }, zoomed: false };
    const at = zoom.centre ?? { x: here[0], y: here[1] };
    return {
      cell: zoom.cell,
      centre: { x: hold(at.x, left, right, w / 2 / zoom.cell), y: hold(at.y, top, bottom, h / 2 / zoom.cell) },
      zoomed: true,
    };
  };
}
/** The zoom that shows the rooms round Nigel, or null where all of the place shows as large. */
export function nearZoom(plan: PlanOf, look: MapLook, w: number): MapZoom | null {
  const cell = Math.round(w / (look === "top" ? 56 : 170));
  return cell > plan(null).cell * 1.25 ? { cell, centre: null } : null;
}

const MARKS: Record<AreaMark["kind"], { colour: string; key: string }> = {
  chest: { colour: "#ffd200", key: "Yellow: chest" },
  opened: { colour: "#ffd200", key: "Empty box: opened" },
  key: { colour: "#ffffff", key: "White box: key" },
  switch: { colour: "#ff9f4a", key: "Orange: switch" },
  lock: { colour: "#ff6b5e", key: "Red cross: locked" },
  save: { colour: "#c9b3ff", key: "Violet: priest" },
  life: { colour: "#ff89ca", key: "Pink: Life Stock" },
};
const FRESH = "#5ce1e6";
const AWAY = "#c9b3ff";
const DARK = "#0b0911";
const GROUND = "#ffd358";

/** What stands under the map: only what is on it. */
export function areaKey(v: AreaView, numbers: boolean): string[] {
  return [
    "Gold dot: Nigel",
    ...(v.path.length ? ["Green: the way"] : []),
    ...(v.ways.some((w) => w.fresh) ? ["Blue: not taken yet"] : []),
    ...(numbers && v.ways.some((w) => !w.fresh) ? ["Arrow: out of here"] : []),
    ...(numbers && v.links.length ? ["Same number: same door"] : []),
    ...Object.entries(MARKS).flatMap(([kind, m]) => (v.marks.some((k) => k.kind === kind) ? [m.key] : [])),
  ];
}
/** The box the map has on the page, and the lines that stand under it. */
export function areaBox(p: Pen, v: AreaView, numbers: boolean): { box: Box; key: string[] } {
  const key: string[] = [];
  for (const part of areaKey(v, numbers)) {
    const last = key.at(-1);
    if (last !== undefined && p.measure(`${last}, ${part}`) <= p.w) key[key.length - 1] = `${last}, ${part}`;
    else key.push(part);
  }
  const top = Math.round(p.head * 1.35);
  return { box: { x: 0, y: top, w: p.w, h: Math.max(40, p.h - top - key.length * p.line - p.body * 0.3) }, key };
}

export function drawArea(p: Pen, v: AreaView, look: MapLook, zoom: MapZoom | null): void {
  clear(p);
  const first = areaBox(p, v, true);
  // Numbers and the doors out of the place only where they have room to stand apart.
  const roomy = areaPlan(v, look, first.box.w, first.box.h)(zoom).cell * (look === "top" ? 8 : 16) >= p.body * 1.4;
  const { box, key } = roomy ? first : areaBox(p, v, false);
  const plan = areaPlan(v, look, box.w, box.h)(zoom);
  const { ctx } = p;
  const k = plan.cell;
  const at = (x: number, y: number): [number, number] => {
    const [a, b] = flat(look, x, y);
    return [box.x + box.w / 2 + (a - plan.centre.x) * k, box.y + box.h / 2 + (b - plan.centre.y) * k];
  };
  p.fill(box.x, box.y, box.w, box.h, DARK);
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  // Seen from above the squares are one unit, tilted they are two high.
  const one = k * (look === "top" ? 1 : 2);
  const quad = (x: number, y: number, w: number, h: number) => {
    const q = [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)];
    if (q.every((c) => c[1] < box.y) || q.every((c) => c[1] > box.y + box.h) || q.every((c) => c[0] < 0) || q.every((c) => c[0] > box.w))
      return;
    ctx.beginPath();
    for (const c of q) ctx.lineTo(...c); // the first one moves there
    ctx.closePath();
    ctx.fill();
  };
  // Nigel's room last, over a neighbour that shares a wall with it.
  for (const r of [...v.rooms].sort((a, b) => Number(a.here) - Number(b.here)))
    r.rows.forEach((line, j) => {
      let i = 0;
      for (let c = 0; c < line.length; c += 2) {
        const length = line.charCodeAt(c + 1) - 48;
        if (line[c] !== ".") {
          const level = Number.parseInt(line[c]!, 16);
          ctx.fillStyle = r.here ? shade(170, 0.36, 0.3 + level * 0.03) : shade(228, 0.24, 0.26 + level * 0.025);
          quad(r.x + i * v.step, r.y + j * v.step, length * v.step, v.step);
        }
        i += length;
      }
    });
  const inside = ([x, y]: [number, number], r: number) =>
    x >= box.x + r && x <= box.x + box.w - r && y >= box.y + r && y <= box.y + box.h - r;
  const m = roomy ? Math.max(p.body * 0.2, Math.min(p.body * 0.36, one * 0.9)) : p.body * 0.17;
  const block = (x: number, y: number, half: number, colour: string) => p.fill(x - half, y - half, half * 2, half * 2, colour);
  for (const w of v.ways) {
    const c = at(w.x + 0.5, w.y + 0.5);
    if (!inside(c, m)) continue;
    if (w.fresh) {
      block(...c, m + 2, DARK);
      block(...c, m, FRESH);
    } else if (roomy) {
      ctx.fillStyle = AWAY;
      ctx.beginPath();
      ctx.moveTo(c[0], c[1] - m * 1.2);
      ctx.lineTo(c[0] + m * 1.2, c[1] + m);
      ctx.lineTo(c[0] - m * 1.2, c[1] + m);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (v.path.length) {
    ctx.strokeStyle = GAIN;
    ctx.lineWidth = Math.max(4, m * 0.5);
    for (const hop of v.path) {
      const ends = [at(hop.from[0] + 0.5, hop.from[1] + 0.5), at(hop.to[0] + 0.5, hop.to[1] + 0.5)] as const;
      ctx.beginPath();
      ctx.moveTo(...ends[0]);
      ctx.lineTo(...ends[1]);
      ctx.stroke();
    }
    const next = at(v.path[0]!.to[0] + 0.5, v.path[0]!.to[1] + 0.5);
    if (inside(next, m * 2)) {
      ctx.beginPath();
      ctx.arc(...next, m * 1.8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  for (const t of v.marks) {
    const c = at(t.x + 0.5, t.y + 0.5);
    if (!inside(c, m)) continue;
    const { colour } = MARKS[t.kind];
    if (t.kind === "lock") {
      for (const [ink, wide] of [
        [DARK, m * 0.9],
        [colour, m * 0.5],
      ] as const) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = wide;
        ctx.beginPath();
        ctx.moveTo(c[0] - m, c[1] - m);
        ctx.lineTo(c[0] + m, c[1] + m);
        ctx.moveTo(c[0] + m, c[1] - m);
        ctx.lineTo(c[0] - m, c[1] + m);
        ctx.stroke();
      }
    } else if (t.kind === "switch") {
      for (const [ink, r] of [
        [DARK, m + 2],
        [colour, m],
      ] as const) {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(...c, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // A Life Stock's pink stands round its chest.
      block(...c, m + (t.kind === "life" ? m * 0.6 : 2), t.kind === "life" ? colour : DARK);
      if (t.kind !== "life") block(...c, m, colour);
      if (t.kind === "opened") block(...c, m * 0.55, DARK);
    }
  }
  if (roomy)
    for (const l of v.links) {
      const c = at(l.x + 0.5, l.y + 0.5);
      const words = String(l.n);
      const wide = p.measure(words);
      if (!inside(c, Math.max(wide, p.body) * 0.7)) continue;
      p.fill(c[0] - wide / 2 - 4, c[1] - p.body * 0.65, wide + 8, p.body * 1.3, DARK);
      p.text(words, c[0] - wide / 2, c[1] - p.body * 0.55, "#ffffff");
    }
  const me = at(v.nigel.x + 0.5, v.nigel.y + 0.5);
  if (inside(me, 0)) {
    for (const [ink, r] of [
      [DARK, m * 1.35],
      [GROUND, m],
    ] as const) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(...me, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  const title = `${v.name} `;
  const end = p.text(title, 0, 0, undefined, p.head);
  const told = `${v.seen} of ${v.total} rooms seen`;
  if (end + p.measure(told) <= p.w) p.right(told, p.w, beside(p), GOLD);
  for (const [i, line] of key.entries()) p.text(line, 0, box.y + box.h + p.body * 0.3 + i * p.line);
}
/** A colour from its hue, how strong and how light it is, as the canvas and our own checks both read it. */
function shade(hue: number, strong: number, light: number): string {
  const a = strong * Math.min(light, 1 - light);
  const f = (t: number) => {
    const k = (t + hue / 30) % 12;
    return Math.round(255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** The room Nigel is in with the numbered places of a puzzle on it. */
function drawSpots(p: Pen, room: NonNullable<RoomView>, spots: Spot[], top: number, height: number): void {
  const cells: [number, number, number][] = [];
  for (const [y, line] of room.rows.entries())
    for (let x = 0; x < line.length; x++) if (line[x] !== " ") cells.push([x, y, Number.parseInt(line[x]!, 16)]);
  const us = cells.map(([x, y]) => 2 * (x - y)),
    vs = cells.map(([x, y]) => x + y);
  const [left, right] = [Math.min(...us) - 2, Math.max(...us) + 2];
  const [high, low] = [Math.min(...vs), Math.max(...vs) + 2];
  const k = Math.min(p.w / (right - left), height / (low - high));
  const at = (x: number, y: number): [number, number] => [
    p.w / 2 + (2 * (x - y) - (left + right) / 2) * k,
    top + height / 2 + (x + y - (high + low) / 2) * k,
  ];
  const { ctx } = p;
  for (const [x, y, level] of cells) {
    ctx.fillStyle = shade(170, 0.36, 0.24 + level * 0.03);
    ctx.beginPath();
    ctx.moveTo(...at(x, y));
    ctx.lineTo(...at(x + 1, y));
    ctx.lineTo(...at(x + 1, y + 1));
    ctx.lineTo(...at(x, y + 1));
    ctx.closePath();
    ctx.fill();
  }
  const dot = (x: number, y: number, label: string, colour: string) => {
    const [a, b] = at(x + 0.5, y + 0.5);
    const wide = Math.max(p.measure(label) + p.body * 0.4, p.body * 0.9);
    if (!label) p.fill(a - p.body * 0.25, b - p.body * 0.25, p.body * 0.5, p.body * 0.5, colour);
    else {
      p.fill(a - wide / 2, b - p.body * 0.65, wide, p.body * 1.3, colour);
      p.text(label, a - p.measure(label) / 2, b - p.body * 0.55, "#000000");
    }
  };
  dot(room.x, room.y, "", "#ffffff");
  for (const s of spots) dot(s.x, s.y, s.label, GOLD);
}

/**
 * The next goal, the way to it and what to do there, and the puzzle of this room. False when something found
 * no room; while an answer stands here `less` leaves out what to do at the goal (1) and the way to it (2).
 */
export function drawGoals(p: Pen, v: StoryView & { key: string | null }, room: RoomView, guide: Guide, less: number): boolean {
  clear(p);
  const inset = p.body * 0.7;
  let whole = true;
  const say = (words: string, colour?: string) => {
    whole = p.para(words, { x: inset, colour }) && whole;
    p.gap(0.12);
  };
  p.para(`Next, ${v.done} of ${v.total} done`, { colour: GOLD });
  p.para(v.aim, { px: p.head });
  p.gap(0.3);
  const answers = guide.answer && (v.whole ?? v.help?.answer);
  if (guide.how) {
    if (v.key) say(v.key);
    if (less < 2 || !answers) say(v.way ?? "Looking for the way.", SKY);
    if (less < 1 || !answers) for (const line of v.how) say(line);
  } else say("Tap Show how for the way there and what to do.");
  if (guide.how && guide.answer && v.whole) {
    p.gap(0.3);
    p.para("The whole maze", { colour: GOLD });
    say(v.whole, GAIN);
  }
  if (v.help) {
    p.gap(0.3);
    whole = p.para("This room", { colour: GOLD }) && whole;
    if (guide.how || guide.answer) say(v.help.help);
    else
      say(
        v.help.answer
          ? "There is work to do here. Show how gives a hint, Show answer the answer."
          : "There is work to do here. Show how gives a hint.",
      );
    if (guide.answer && v.help.answer) {
      say(v.help.answer, GAIN);
      if (v.help.spots.length && room) {
        const left = p.h - p.y - p.body * 0.3;
        if (left < p.body * 6) whole = false;
        else drawSpots(p, room, v.help.spots, p.y + p.body * 0.2, Math.min(left, p.body * 11));
      }
    }
  }
  return whole;
}

export function drawGear(p: Pen, v: GearView, guide: Guide): boolean {
  clear(p);
  const half = p.w / 2 + p.body * 0.6;
  const wide = p.w / 2 - p.body * 0.6;
  let fits = true;
  let y = 0;
  if (guide.gear) {
    p.para("Still to find, the next one first", { colour: GOLD });
    p.gap(0.2);
    if (!v.missing.length) return p.para("You have it all.", { colour: GAIN });
    for (const m of v.missing) {
      // As many as fit whole: the rest move up as these are found.
      if (!p.para(`${m.name}: ${m.where}.`)) break;
      p.gap(0.12);
    }
    return true;
  }
  const lines = (rows: GearRow[], x: number) => {
    for (const r of rows) {
      const colour = r.worn ? GOLD : r.has ? undefined : SKY;
      p.text(r.name, x, y, colour);
      p.right(r.figure, x + wide, y, r.has && r.dir > 0 ? GAIN : r.has && r.dir < 0 ? LOSS : colour);
      y += p.line;
    }
  };
  for (let g = 0; g < v.groups.length; g += 2) {
    const from = y;
    let foot = y;
    v.groups.slice(g, g + 2).forEach((group, i) => {
      y = from;
      const end = p.text(group.title, i * half, y, undefined, p.head);
      if (group.note && end + p.body + p.measure(group.note) <= i * half + wide) p.right(group.note, i * half + wide, y + beside(p), GOLD);
      y += Math.round(p.head * 1.25);
      lines(group.rows, i * half);
      foot = Math.max(foot, y);
    });
    y = foot + p.body * 0.3;
  }
  p.y = y;
  fits = p.para("Gold: worn. White: in the bag. Blue: not found.") && fits;
  const better = v.groups.flatMap((g) => {
    const now = g.rows.find((r) => r.worn);
    const best = g.rows.filter((r) => r.has && r.dir > 0).sort((a, b) => g.rows.indexOf(b) - g.rows.indexOf(a))[0];
    return now && best ? [`${best.name}: ${now.figure} now, ${best.figure} after.`] : [];
  });
  for (const line of better) fits = p.para(line, { colour: GAIN }) && fits;
  return p.para(`A plain blow takes hearts: ${v.blow[0]} now, ${v.blow[1]} with four more Life Stocks.`) && fits;
}

export function drawLife(p: Pen, v: StocksView, here: string | null, way: WayView | null, guide: Guide): boolean {
  clear(p);
  let fits = true;
  const end = p.text("Life Stocks ", 0, 0, undefined, p.head);
  p.text(`${v.found} of ${v.total} found`, end, beside(p), GOLD);
  p.y = Math.round(p.head * 1.25);
  const half = p.w / 2 + p.body * 0.6;
  const wide = p.w / 2 - p.body * 0.6;
  /** Two columns, filled from top to bottom. */
  const columns = (rows: { left: string; right: string; colour?: string }[]) => {
    const tall = Math.ceil(rows.length / 2);
    rows.forEach((r, i) => {
      const x = i < tall ? 0 : half;
      const y = p.y + (i % tall) * p.line;
      if (p.text(r.left, x, y, r.colour) + p.measure(r.right) + p.body * 0.4 > x + wide) fits = false;
      p.right(r.right, x + wide, y, r.colour);
    });
    p.y += tall * p.line;
    if (p.y > p.h) fits = false;
  };
  const mine = v.areas.find((a) => a.name === here);
  if (guide.life) {
    if (!mine || mine.found === mine.total) p.para(mine ? "You have all of them here." : "None lies in this place.");
    else {
      p.para(`${count(mine.total - mine.found, "Life Stock")} left here, pink on the Area page. The nearest:`);
      fits = p.para(way?.way ?? "Looking for the way.", { colour: SKY });
      fits = p.para("Some come only after work in their room, or need gear found later.") && fits;
    }
    p.gap(0.3);
    p.para("For sale", { colour: GOLD });
    columns(v.shops.map((s) => ({ left: s.place, right: s.sold ? "bought" : `${n(s.price)} gold`, colour: s.sold ? GAIN : undefined })));
    return p.para("Kelketo stands by the way to Destel, Greedly by the way to the lake.") && fits;
  }
  p.para("In chests", { colour: GOLD });
  const open = v.areas.filter((a) => a.found < a.total);
  columns(open.map((a) => ({ left: a.name, right: `${a.found} of ${a.total}`, colour: a.name === here ? SKY : undefined })));
  if (open.length < v.areas.length)
    fits = p.para(`All found in ${count(v.areas.length - open.length, "place")}.`, { colour: GAIN }) && fits;
  return fits;
}

export function drawShop(p: Pen, v: { rows: ShopRow[]; gold: number }): boolean {
  clear(p);
  const end = p.text("For sale ", 0, 0, undefined, p.head);
  p.text(`you have ${n(v.gold)} gold`, end, beside(p), GOLD);
  p.y = Math.round(p.head * 1.3);
  const wide = p.w - p.body * 0.3;
  const ends = [0, wide * 0.54, wide * 0.72, wide];
  let fits = row(p, ["", "have", "price", "gold after"], ends, GOLD);
  for (const r of v.rows) {
    p.right(r.held, ends[1]!, p.y);
    p.right(n(r.price), ends[2]!, p.y, r.after < 0 ? LOSS : undefined);
    p.right(r.after < 0 ? `${n(-r.after)} short` : n(r.after), wide, p.y, r.after < 0 ? LOSS : GAIN);
    p.text(r.name, 0, p.y, GOLD);
    p.y += p.line;
    fits = p.para(r.does, { x: p.body * 0.7 }) && fits;
    p.gap(0.2);
  }
  return fits;
}
