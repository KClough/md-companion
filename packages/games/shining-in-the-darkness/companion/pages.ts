// The Fight, Spells, Goals and Orders pages and the list beside the map, drawn letter by letter on a
// canvas in the look the panels wear. All that is read here is the size of the rows (Size 4 on a
// handheld's second screen) and never fainter than the rest. Pure drawing.

import { GAIN, LOSS } from "../../shared/comparetable.ts";
import { GOLD, Pen, SKY } from "../../sword-of-vermilion/companion/pages.ts";
import { rangeText } from "../battle.ts";
import type { AroundView, CasterView, FightView, FoeGroup, Range } from "../battle.ts";
import type { StoryView } from "../goals.ts";
import type { MapMark, MarkKind, OrdersView } from "../labyrinth.ts";
import type { Guide } from "../panels.ts";

/** The game's letters are capitals with nothing below the line: capitals always, and lines closer together. */
export class Caps extends Pen {
  static of(p: Pen): Caps {
    return new Caps(p.ctx, p.w, p.h, p.s, p.family, p.colour);
  }
  override get line(): number {
    return Math.round(this.body * 0.92);
  }
  override measure(words: string, px = this.body): number {
    return super.measure(words.toUpperCase(), px);
  }
  override text(words: string, x: number, y: number, colour = this.colour, px = this.body): number {
    return super.text(words.toUpperCase(), x, y, colour, px);
  }
  /** The game's letters have no full stop: the last one goes, and none is used inside. A square stays on one line. */
  override lines(words: string, width: number, px = this.body): string[] {
    return super.lines(words.replace(/\.$/, "").replace(/\((\d+), (\d+)\)/g, "($1,$2)"), width, px);
  }
  override para(words: string, o: { x?: number; w?: number; colour?: string; px?: number; floor?: number } = {}): boolean {
    const px = o.px ?? this.body;
    const x = o.x ?? 0;
    const lines = this.lines(words, (o.w ?? this.w) - x, px);
    const step = Math.round(px * 0.92);
    if (this.y + (lines.length - 1) * step + px * 0.7 > (o.floor ?? this.h)) return false;
    for (const line of lines) {
      this.text(line, x, this.y, o.colour, px);
      this.y += step;
    }
    return true;
  }
  override smaller(): Caps | null {
    const p = super.smaller();
    return p && Caps.of(p);
  }
  rule(): void {
    this.fill(0, this.y, this.w, Math.max(2, this.s.body / 2), "#4a5a8a");
    this.y += Math.round(this.body * 0.3);
  }
  begin(): void {
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.y = 0;
  }
}

/** The same canvas with letters a Size larger. */
export const larger = (p: Pen): Pen => new Pen(p.ctx, p.w, p.h, { ...p.s, body: p.s.body + 1, head: p.s.head + 1 }, p.family, p.colour);

const n = (v: number) => v.toLocaleString("en");
/** "2", "1-2", or "4+" where a blow may do nothing. */
const many = ([best, worst]: Range): string =>
  best > 99 ? "99+" : worst === Infinity ? `${best}+` : best === worst ? `${best}` : `${best}-${worst}`;

/** The fight now. False when it ran past the foot; `less` leaves out what matters least. */
export function drawFight(pen: Pen, v: FightView, less: number): boolean {
  const p = Caps.of(pen);
  p.begin();
  const run =
    v.run === 0
      ? "You cannot run from this fight"
      : v.run === 100
        ? "Running always works now"
        : `Running works ${v.run / 25} ${v.run > 25 ? "times" : "time"} in 4`;
  const first = v.first === "you" ? "You act first" : v.first ? "They act first" : "";
  const told = p.text(run, 0, 0, v.run === 0 ? LOSS : v.run === 100 ? GAIN : p.colour);
  p.right(first, p.w, 0, v.first === "you" ? GAIN : LOSS);
  p.y = Math.round(p.line * 1.1);
  const from = Math.max(...["Your blow", "Blows to fell", "Its blow"].map((l) => p.measure(l))) + p.body * 0.6;
  const wide = (p.w - from) / v.members.length;
  let whole = !first || told + p.body + p.measure(first) <= p.w;
  const at = (i: number) => from + i * wide;
  p.text("HP left", 0, p.y);
  v.members.forEach((m, i) => {
    const end = p.text(`${m.name} `, at(i), p.y, GOLD);
    const last = p.text(m.states.length ? m.states[0]! : n(m.hp), end, p.y, m.states.length ? LOSS : p.colour);
    whole &&= last <= at(i + 1);
  });
  p.y += p.line;
  for (const g of v.groups) whole = drawGroup(p, v, g, less, at) && whole;
  if (whole && less === 0) {
    p.gap(0.3);
    p.para(`For all of them: ${n(sum(v.groups, "exp"))} experience, ${n(sum(v.groups, "gold"))} gold`, { colour: GOLD });
  }
  return whole;
}
const sum = (groups: FoeGroup[], what: "exp" | "gold") => groups.reduce((t, g) => t + g[what] * g.hp.length, 0);

function drawGroup(p: Caps, v: FightView, g: FoeGroup, less: number, at: (i: number) => number): boolean {
  p.gap(0.15);
  p.rule();
  let whole = true;
  const end = p.text(g.hp.length > 1 ? `${g.name} x ${g.hp.length}` : g.name, 0, p.y, GOLD);
  const hp = `HP ${g.hp.join(" ")}${g.hp.length === 1 && g.full > 20 ? ` of ${n(g.full)}` : ""}`;
  // The hit points go under a name that leaves them no room.
  if (end + p.body * 0.6 + p.measure(hp) > p.w) p.y += p.line;
  p.right(hp, p.w, p.y);
  p.y += p.line;
  const row = (label: string, cell: (i: number) => [string, string] | null) => {
    p.text(label, 0, p.y);
    v.members.forEach((_, i) => {
      const c = cell(i);
      if (c) whole = p.text(c[0], at(i), p.y, c[1]) <= at(i + 1) && whole;
    });
    p.y += p.line;
  };
  row("Your blow", (i) => {
    const blow = g.yours[i];
    const m = v.members[i]!;
    return blow
      ? [`${m.blows > 1 ? `${m.blows} x ` : ""}${rangeText(blow.harm)}${m.group && g.hp.length > 1 ? " each" : ""}`, p.colour]
      : null;
  });
  row("Blows to fell", (i) => {
    const blow = g.yours[i];
    return blow ? [many(blow.fells), blow.fells[1] === 1 ? GAIN : blow.fells[0] > 9 ? LOSS : p.colour] : null;
  });
  row("Its blow", (i) => {
    const its = g.its[i];
    return its ? [rangeText(its), its[1] >= v.members[i]!.hp ? LOSS : p.colour] : null;
  });
  const say = (words: string, colour?: string) => {
    whole = p.para(words, { colour }) && whole;
  };
  if (g.slips) say("Seven of eight blows miss it, one that lands fells it, no spell harms it", LOSS);
  for (const c of g.casts.slice(0, less > 1 ? 1 : 3))
    say(
      `${c.who}: ${c.spell} ${rangeText(c.harm)} ${c.reach === "one" ? "to one" : c.reach === "group" ? "to each" : "to all"}, ${many(c.fells)} ${c.fells[1] === 1 ? "cast" : "casts"}`,
      SKY,
    );
  if (g.does.length) say(`Also: ${(less > 2 ? g.does.slice(0, 2) : g.does).join(", ")}`);
  if (g.states.length) say(`Now: ${g.states.join(", ")}`, GAIN);
  if (g.less.length && !g.slips && less < 1)
    say(g.less.length > 1 || !g.less[0]!.startsWith("Spells") ? `Takes only ${g.less.join(", ")}` : g.less[0]!);
  return whole && p.y <= p.h + p.body * 0.3;
}

/** The foes that may come where the party stands. */
export function drawAround(pen: Pen, v: AroundView, less: number): boolean {
  const p = Caps.of(pen);
  p.begin();
  if (!v.foes.length) return p.para("No foe comes by chance here.");
  p.para("Foes around here", { px: p.head, colour: GOLD });
  p.gap(0.4);
  const cells = v.foes.map((f) =>
    [f.name, n(f.hp), ...f.fells.map((r) => (r ? many(r) : "")), n(f.takes), n(f.exp), n(f.gold)].slice(0, less ? -1 : undefined),
  );
  const heads = ["", "HP", ...v.members, "Takes", "Exp", "Gold"].slice(0, less ? -1 : undefined);
  const wide = heads.map((h, i) => Math.max(p.measure(h), ...cells.map((c) => p.measure(c[i]!))));
  const spare = Math.min(p.body * 2, (p.w - wide.reduce((a, b) => a + b, 0)) / (heads.length - 1));
  if (spare < p.body * 0.3) return false;
  const ends: number[] = [];
  for (const [i, w] of wide.entries()) ends.push((ends[i - 1] ?? 0) + (i ? spare : 0) + w);
  heads.forEach((h, i) => {
    if (i) p.right(h, ends[i]!, p.y, GOLD);
  });
  p.y += Math.round(p.line * 1.15);
  for (const row of cells) {
    row.forEach((words, i) => {
      if (i) p.right(words, ends[i]!, p.y);
      else p.text(words, 0, p.y);
    });
    p.y += Math.round(p.line * 1.15);
  }
  p.gap();
  p.para(`Under ${v.members.length > 1 ? "each name" : "your name"}: blows to fell one from full, Takes: the most its blow does to anyone`);
  p.gap(0.3);
  p.para("In a fight this page comes by itself, with what each one has left.");
  return p.y <= p.h + p.body * 0.3;
}

/** One caster's spells, those that harm or the others, every level of each. */
export function drawSpells(pen: Pen, v: CasterView, others: boolean): boolean {
  const p = Caps.of(pen);
  p.begin();
  const end = p.text(v.name, 0, 0, GOLD, p.head);
  const facts = v.joined ? `Level ${v.level}, ${v.mp} MP, IQ ${v.iq}` : "Not in the party yet";
  p.text(facts, end + p.body, (p.head - p.body) * 0.7);
  p.y = Math.round(p.head * 1.05);
  const rows = v.spells.filter((s) => s.harms !== others);
  const left = (s: CasterView["spells"][number]) => (s.casts === null ? s.when : `${s.casts} ${s.casts === 1 ? "cast" : "casts"}`);
  const gap = p.body * 0.5;
  const what = Math.max(...rows.map((s) => p.measure(`${s.name} ${s.level}`))) + gap;
  const mp = what + Math.max(...rows.map((s) => p.measure(s.what))) + gap + p.measure("00");
  const when = mp + gap;
  p.text("Spell", 0, p.y, GOLD);
  p.text(others ? "What it does" : "Harm", what, p.y, GOLD);
  p.right("MP", mp, p.y, GOLD);
  p.text("Casts", when, p.y, GOLD);
  p.y += Math.round(p.line * 1.1);
  let whole = when + Math.max(...rows.map((s) => p.measure(left(s)))) <= p.w + 1;
  for (const [i, s] of rows.entries()) {
    if (i && rows[i - 1]!.name !== s.name) p.gap(0.12);
    const colour = s.learnt ? p.colour : SKY;
    p.text(`${s.name} ${s.level}`, 0, p.y, colour);
    p.text(s.what, what, p.y, colour);
    p.right(`${s.mp}`, mp, p.y, colour);
    p.text(left(s), when, p.y, s.casts === 0 ? LOSS : s.learnt ? GAIN : SKY);
    p.y += p.line;
  }
  if (p.y > p.h + p.body * 0.3) whole = false;
  p.gap(0.3);
  p.para("Blue: still to learn, and for levels 2 to 4 of a spell, which come with IQ, about when");
  return whole;
}

/** The next goal, how to reach it, and what is easily missed. False when something found no room. */
export function drawGoals(pen: Pen, v: StoryView, guide: Guide, less: number): boolean {
  const p = Caps.of(pen);
  p.begin();
  const foot = p.h - p.line - p.body * 0.2;
  const inset = p.body * 0.7;
  let whole = true;
  const say = (words: string, o: { x?: number; colour?: string } = {}) => {
    whole = p.para(words, { ...o, floor: foot }) && whole;
  };
  if (guide.goal) {
    p.para(`Next, step ${v.step + 1} of ${v.steps + 1}`, { colour: GOLD });
    p.para(v.line, { px: p.head });
    p.gap();
    for (const line of v.how) {
      say(line, { x: inset });
      p.gap(0.2);
    }
  }
  if (!guide.missed && !(guide.goal && guide.how))
    say(guide.goal ? "Tap Show how for what to do there." : "Tap Show goal for what to do next, and where.");
  if (guide.missed) {
    p.gap(0.3);
    say("Easily missed on the floors you know", { colour: GOLD });
    if (!v.missed.length) say("Nothing rare is left behind.", { x: inset });
    // The map tells where each one is: the squares go first, then the oldest floors.
    for (const m of less > 1 ? v.missed.slice(-4) : v.missed) {
      say(m.place, { colour: SKY });
      say(less ? m.things.map((t) => t.replace(/ \(\d+,\d+\)$/, "")).join(", ") : m.things.join(", "), { x: inset });
    }
  }
  let x = v.trials.length ? p.text("Trials ", 0, p.h - p.body * 0.75, GOLD) : 0;
  for (const t of v.trials) x = p.text(t.name, x, p.h - p.body * 0.75, t.passed ? GAIN : p.colour) + p.body * 0.6;
  return whole && x <= p.w + p.body * 0.6;
}

/** What the smith makes of MITHRIL ORE, before and after; or where the ore lies. */
export function drawOrders(pen: Pen, v: OrdersView, guide: Guide): boolean {
  const p = Caps.of(pen);
  p.begin();
  const ore = `Mithril Ore: ${v.ores} held`;
  const purse = p.w - p.measure(`${n(v.gold)} gold`) - p.body;
  p.text(p.measure(`${ore}, one a piece`) <= purse ? `${ore}, one a piece` : ore, 0, 0, v.ores ? GAIN : p.colour);
  p.right(`${n(v.gold)} gold`, p.w, 0, GOLD);
  p.y = p.line;
  if (!v.open) p.para("The smith opens after the Trial of Wisdom");
  if (v.dark) p.para("Dark Block makes only cursed pieces", { colour: LOSS });
  p.gap(0.1);
  if (guide.ores) {
    p.gap(0.4);
    const left = v.left ?? [];
    p.para(left.length ? "Ore still in chests" : "No ore is left in a chest", { colour: GOLD });
    for (const l of left) p.para(`${l.place} ${l.at}`, { x: p.body * 0.4 });
    p.gap(0.4);
    return p.para("The smith is at the Trader's shop: order there, and fetch the piece on a later visit");
  }
  const all = v.members.flatMap((m) => m.rows);
  const gap = p.body * 0.6;
  const inset = p.body * 0.4;
  const price = inset + Math.max(...all.map((r) => p.measure(r.name))) + gap + Math.max(...all.map((r) => p.measure(n(r.price))));
  const what = price + gap;
  const now = what + p.measure("Wpn") + gap + p.measure("Now");
  const after = now + gap + p.measure("After");
  const more = after + gap;
  for (const [i, m] of v.members.entries()) {
    p.text(m.name, 0, p.y, GOLD);
    if (!i) {
      p.right("Price", price, p.y, GOLD);
      p.right("Now", now, p.y, GOLD);
      p.right("After", after, p.y, GOLD);
    }
    p.y += p.line;
    for (const r of m.rows) {
      const by = r.after - r.now;
      p.text(r.name, inset, p.y);
      p.right(n(r.price), price, p.y, r.price > v.gold ? LOSS : p.colour);
      p.text(r.what, what, p.y);
      p.right(`${r.now}`, now, p.y);
      p.right(`${r.after}`, after, p.y);
      p.text(r.worn ? "worn" : by > 0 ? `+${by}` : by < 0 ? `${by}` : "same", more, p.y, by > 0 ? GAIN : by < 0 ? LOSS : p.colour);
      p.y += p.line;
    }
  }
  p.gap(0.15);
  const whole = p.para("Tap Show ores for where ore lies");
  return whole && more + p.measure("+000") <= p.w;
}

/** The marks' colours on the map and in its list. */
export const MARK_COLOUR: Record<MarkKind, string> = {
  way: "#7ce08f",
  hole: "#c79bff",
  door: "#ff9f4a",
  wall: "#ff8ad8",
  place: "#62e0f0",
  foe: "#ff7a6a",
  chest: "#ffd23a",
};

/** The steps of the way back. */
export const BACK_COLOUR = "#ffdc62";

export interface MapSide {
  cells: string;
  marks: readonly MapMark[];
  /** The ways the player asked for, each in its own colour. */
  ways: readonly { words: string; colour: string }[];
  party: { x: number; y: number } | null;
}

/**
 * Beside the map: the ways, then every mark by its letter, the nearest first, or without marks what the
 * colours mean. False when it does not all fit and `all` is asked; else the last line says how many are left out.
 */
export function drawSide(pen: Pen, { cells, marks, ways, party }: MapSide, all: boolean): boolean {
  const p = Caps.of(pen);
  p.begin();
  for (const way of ways) {
    p.para(way.words, { colour: way.colour });
    p.gap(0.3);
  }
  if (!marks.length) return drawKey(p, cells);
  const box = Math.round(p.body * 0.9);
  const far = (m: MapMark) => (party ? Math.abs(m.x - party.x) + Math.abs(m.y - party.y) : 0);
  const rows = [...new Map([...marks].sort((a, b) => far(b) - far(a)).map((m) => [m.words, m])).values()].sort((a, b) => far(a) - far(b));
  for (const [i, m] of rows.entries()) {
    const lines = p.lines(m.words, p.w - box * 1.2);
    const foot = i === rows.length - 1 ? p.h : p.h - p.line;
    if (p.y + (lines.length - 1) * p.line + p.body * 0.7 > foot) {
      if (!all) p.text(`${rows.length - i} more`, 0, p.y);
      return false;
    }
    p.fill(0, p.y, box, p.body * 0.86, MARK_COLOUR[m.kind]);
    p.text(m.letter, (box - p.measure(m.letter)) / 2, p.y, "#000000");
    for (const line of lines) {
      p.text(line, box * 1.2, p.y);
      p.y += p.line;
    }
  }
  return true;
}

/** The colours of what the map shows of this floor. */
function drawKey(p: Caps, cells: string): boolean {
  const box = Math.round(p.body * 0.7);
  const rows: [string, string, string][] = [
    ["", "#ffffff", "Party"],
    ["u", "#5fd07a", "Stairs up"],
    ["v", "#e57350", "Stairs down"],
    ["d", "#5bb4e5", "Open door"],
    ["l", "#e09840", "Shut door"],
    ["c", "#f0c446", "Chest"],
    ["o", "", "Opened chest"],
    ["f", "#48d8e8", "Fountain"],
    ["p", "#9858c8", "Pit"],
    ["s", "#9586c4", "Other"],
  ];
  for (const [code, colour, words] of rows) {
    if (code && !cells.includes(code)) continue;
    if (p.y + p.body * 0.7 > p.h) return false;
    if (colour) p.fill(0, p.y, box, box, colour);
    else {
      p.fill(0, p.y, box, box, "#f0c446");
      p.fill(p.s.body, p.y + p.s.body, box - 2 * p.s.body, box - 2 * p.s.body, "#000000");
    }
    p.text(words, box * 1.5, p.y);
    p.y += Math.round(p.line * 1.12);
  }
  return true;
}
