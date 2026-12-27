// The Goals and Elements pages, drawn letter by letter on a canvas in the look the panels wear. All that
// is read here is the size of the rows (Size 4 on a handheld's second screen). Pure drawing.

import { GAIN, LOSS } from "../../shared/comparetable.ts";
import { GOLD, Pen, SKY } from "../../sword-of-vermilion/companion/pages.ts";
import type { MagicView } from "../compare.ts";
import type { Guide } from "../panels.ts";
import type { Spot, StoryView } from "../story.ts";

/** Lines closer together: this game's letters are capitals with nothing below the line. */
class Close extends Pen {
  static of(p: Pen): Close {
    return new Close(p.ctx, p.w, p.h, p.s, p.family, p.colour);
  }
  override get line(): number {
    return Math.round(this.body * 0.92);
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
}

/** The things of a puzzle where they stand in the room, each with its number or mark. */
function drawSpots(p: Pen, spots: Spot[], top: number, height: number): void {
  const across = spots.map((s) => s.x - s.y),
    down = spots.map((s) => (s.x + s.y) / 2);
  const [left, right] = [Math.min(...across), Math.max(...across)];
  const [high, low] = [Math.min(...down), Math.max(...down)];
  // Half a stone's width: as wide as its words need, or as a full grid whose stones touch.
  const words = Math.max(...spots.map((s) => p.measure(s.label))) / 2 + p.body * 0.8;
  const step = Math.min((height - words) / ((low - high) / 32 || 1), (p.w - 2 * words) / ((right - left) / 32 || 1), p.body * 2.6);
  const stone = Math.max(words, Math.min(step, height / ((low - high) / 32 + 1)));
  const at = (s: Spot): [number, number] => [
    p.w / 2 + ((s.x - s.y - (left + right) / 2) / 32) * step,
    top + height / 2 + (((s.x + s.y) / 2 - (high + low) / 2) / 32) * step,
  ];
  for (const s of spots) {
    const [x, y] = at(s);
    const r = stone * 0.92;
    p.ctx.beginPath();
    p.ctx.moveTo(x, y - r / 2);
    p.ctx.lineTo(x + r, y);
    p.ctx.lineTo(x, y + r / 2);
    p.ctx.lineTo(x - r, y);
    p.ctx.closePath();
    const plain = !s.label || s.label === "X";
    p.ctx.fillStyle = plain ? "#333d52" : GOLD;
    p.ctx.fill();
    if (s.label) p.text(s.label, x - p.measure(s.label) / 2, y - p.body * 0.35, plain ? "#ffffff" : "#000000");
  }
}

/**
 * The next goal with its how, and the puzzle of this room. False when something found no room; `less` leaves
 * out the detours (1), and what to do at the goal while an answer stands here (2).
 */
export function drawGoals(pen: Pen, v: StoryView, guide: Guide, less: number): boolean {
  const p = Close.of(pen);
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
  const foot = p.h - p.body * 1.1;
  const inset = p.body * 0.7;
  let whole = true;
  const say = (words: string, colour?: string) => {
    whole = p.para(words, { x: inset, colour, floor: foot }) && whole;
  };
  p.para(v.part ? `Next, ${v.part} done` : "Next", { colour: GOLD });
  p.para(v.aim, { px: p.head });
  p.gap(0.2);
  if (guide.how) {
    if (v.way) say(v.way, SKY);
    if (less < 2 || !v.help || !guide.answer) for (const line of v.how) say(line);
  } else say("Tap Show how for the way there and what to do.");
  if (v.help) {
    p.gap();
    p.para("This room", { colour: GOLD, floor: foot });
    // A hint is a help too: it waits for its tap like the rest.
    if (guide.how || guide.answer) say(v.help.help);
    else say(v.help.answer ? "A puzzle. Show how gives a hint, Show answer the answer." : "A puzzle. Show how gives a hint.");
    if (v.help.answer) {
      if (!guide.answer) {
        if (guide.how) say("Tap Show answer for the answer.");
      } else {
        say(v.help.answer, GAIN);
        if (v.help.spots) {
          const room = foot - p.y - p.body * 0.4;
          if (room < p.body * 4) whole = false;
          else {
            const height = Math.min(room, p.body * 8);
            drawSpots(p, v.help.spots, p.y + p.body * 0.2, height);
            p.y += height + p.body * 0.4;
          }
        }
      }
    }
  }
  if (guide.how && !less && v.detours.length && p.y + p.line * 2.4 < foot) {
    p.gap();
    p.para("Worth a detour on this floor", { colour: GOLD });
    for (const d of v.detours) if (!p.para(d, { x: inset, floor: foot })) break;
  }
  p.text(`More life found: ${v.lives} of 10`, 0, p.h - p.body * 0.75, GOLD);
  return whole;
}

const ELEMENT_COLOUR = ["#8fd0ff", "#ff8a6a", "#e0b070", "#7aa8ff"];

/** The four elements held, and all fifteen mixes. False when it ran past the foot. */
export function drawElements(pen: Pen, v: MagicView, guide: Guide): boolean {
  const p = Close.of(pen);
  p.ctx.clearRect(0, 0, p.w, p.h);
  p.y = 0;
  const gap = p.body * 0.5;
  const held = v.elements.map((e) => `${e.name} ${e.uses}`);
  const room = held.reduce((sum, words) => sum + p.measure(words), 0);
  const between = Math.max(gap, (p.w - room) / (held.length - 1));
  held.reduce((x, words, i) => p.text(words, x, 0, v.elements[i]!.uses ? ELEMENT_COLOUR[i]! : LOSS) + between, 0);
  p.y = p.line;

  const known = (mask: number, tried: boolean) => tried || guide.spells || mask === v.chosen;
  const letters = v.elements.map((e) => e.name.charAt(0));
  const cell = Math.max(...letters.map((l) => p.measure(l))) + p.body * 0.25;
  const names = v.mixes.map((m) => (known(m.mask, m.tried) ? m.name : "not tried"));
  const nameAt = cell * 4 + gap * 0.6;
  const doesAt = nameAt + Math.max(...names.map((n) => p.measure(n))) + gap;
  const end = p.w - gap * 0.3;
  p.text("Mix", 0, p.y, GOLD);
  p.text(`Your sword: ${v.sword}`, doesAt, p.y, GOLD);
  p.right("Casts", end, p.y, GOLD);
  p.y += p.line;
  let fits = true;
  v.mixes.forEach((m, i) => {
    if (m.mask === v.chosen) p.fill(0, p.y - p.body * 0.11, p.w, p.line, "#4f6288");
    letters.forEach((l, e) => {
      if (m.mask & (1 << e)) p.text(l, cell * e + gap * 0.2, p.y, ELEMENT_COLOUR[e]);
    });
    p.text(names[i]!, nameAt, p.y);
    if (known(m.mask, m.tried)) fits = p.text(m.does, doesAt, p.y) <= end - p.measure("99") && fits;
    p.right(String(m.casts), end, p.y, m.casts ? GAIN : LOSS);
    p.y += p.line;
  });
  return p.para("Life off a goblin from the front. One use of each element a cast.") && fits;
}
