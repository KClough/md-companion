// Dune's pages that are laid out by plain code: the painter they share (words and rectangles in
// device pixels, so a page can be tested and drawn in Node), and the Goal and Rules pages.
// Every word stands at the look's body size, Size 4 on a handheld's second screen. A box too
// narrow takes smaller letters; one too low scrolls.

import type { PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { GAIN, LOSS, wrap } from "../../shared/comparetable.ts";
import type { Measure } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import type { DuneViews } from "../artmap.ts";
import type { BuildingFigures } from "../figures.ts";
import type { ComingUnits, GoalView, Named, Warning } from "../mission.ts";

export type Tone = "text" | "head" | "figure" | "good" | "bad" | "lit" | "line" | "band";
export type Op =
  | { op: "text"; x: number; y: number; px: number; tone: Tone; text: string }
  | { op: "rect"; x: number; y: number; w: number; h: number; tone: Tone };
/** What a tap does: `act` goes to the game's side, `pick` changes the page itself. */
export type Tap = { act: unknown } | { pick: Partial<Picks> };
/** What the player has open on the pages; the two that are kept have a key of their own. */
export interface Picks {
  /** The Build page's item looked at by a tap (a structure's or unit's type, -1 none), and the one the game's highlight was on last. */
  item: number;
  lit: number;
  rule: string;
  enemy: boolean;
}

export class Paper {
  readonly ops: Op[] = [];
  readonly taps: { x: number; y: number; w: number; h: number; tap: Tap }[] = [];
  /** What the page takes; wider than the box asks for smaller letters. */
  right = 0;
  y = 0;
  readonly u: number;
  readonly width: number;
  readonly height: number;
  /** The letters' Size: device pixels to a dot. */
  readonly k: number;
  private readonly measure: Measure;
  private readonly caps: boolean;
  constructor(width: number, height: number, k: number, measure: Measure, caps: boolean) {
    this.width = width;
    this.height = height;
    this.k = k;
    this.measure = measure;
    this.caps = caps;
    this.u = 10 * k;
  }
  private say(s: string): string {
    return this.caps ? s.toUpperCase() : s;
  }
  wide(s: string): number {
    return this.measure(this.say(s), this.u);
  }
  text(s: string, x: number, y: number, tone: Tone = "text"): void {
    if (!s) return;
    this.ops.push({ op: "text", x: Math.round(x), y: Math.round(y), px: this.u, tone, text: this.say(s) });
    this.right = Math.max(this.right, x + this.wide(s));
  }
  ends(s: string, x: number, y: number, tone: Tone = "text"): void {
    this.text(s, x - this.wide(s), y, tone);
  }
  rect(x: number, y: number, w: number, h: number, tone: Tone): void {
    this.ops.push({ op: "rect", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), tone });
  }
  /** The top of letters in the middle of a box: they are seven tenths of their size tall. */
  mid(y: number, h: number): number {
    return y + (h - this.u * 0.7) / 2;
  }
  /** An outlined box to tap, its words in the middle. */
  button(words: string, x: number, y: number, w: number, h: number, tone: Tone, tap: Tap, letters: Tone = "text"): void {
    const t = Math.max(1, Math.round(this.k * 0.75));
    this.rect(x, y, w, t, tone);
    this.rect(x, y + h - t, w, t, tone);
    this.rect(x, y, t, h, tone);
    this.rect(x + w - t, y, t, h, tone);
    this.text(words, x + (w - this.wide(words)) / 2, this.mid(y, h), letters);
    this.taps.push({ x, y, w, h, tap });
  }
  lineCount(s: string, w = this.width): number {
    return s ? wrap(this.say(s), this.u, w, this.measure).length : 0;
  }
  /** Words on as many lines as they need, from the page's own `y` on. */
  lines(s: string, tone: Tone = "text", x = 0, w = this.width): void {
    if (!s) return;
    for (const line of wrap(this.say(s), this.u, w, this.measure)) {
      this.text(line, x, this.y + this.u * 0.15, tone);
      this.y += this.u * 1.15;
    }
  }
  rule(): void {
    this.rect(0, this.y, this.width, Math.max(1, Math.round(this.k / 2)), "line");
  }
  gap(share = 0.35): void {
    this.y += this.u * share;
  }
}

/** Where each column of figures ends: `between` before each, after a first column of names. */
export function columnEnds(names: number, between: number, cols: readonly number[]): number[] {
  let x = names;
  return cols.map((c) => (x += between + c));
}

export const PAGES_STYLE = `
  .dune-page { width: 100%; height: 100%; overflow: hidden auto; color: #e8ebf2; }
  .dune-page canvas { display: block; }
`;

const ENEMY_KEY = "sfp.dune.enemy";
const RULE_KEY = "sfp.dune.rule";
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // no storage: the choice lasts until the page closes
  }
}
/** One set for every place a page is shown in, so a choice holds from page to page. */
const picks: Picks = { item: -1, lit: -1, rule: read(RULE_KEY) ?? "", enemy: read(ENEMY_KEY) === "1" };

/** A panel that is one page of plain code. `draw` lays it out at letters of Size `paper.k`. */
export function paperPanel(id: string, title: string, draw: (paper: Paper, view: DuneViews, picks: Picks) => void): PagePanel<DuneViews> {
  const panel: PagePanel<DuneViews> = {
    id,
    title,
    draw(root: HTMLElement, view: DuneViews, size: PanelSize, tools?: PanelTools) {
      let box = root.querySelector<HTMLElement>(":scope > .dune-page");
      if (!box) {
        box = el("div", "dune-page");
        box.append(el("canvas"));
        root.replaceChildren(box);
      }
      const canvas = box.firstElementChild as HTMLCanvasElement;
      const dpr = globalThis.devicePixelRatio || 1;
      const css = getComputedStyle(box);
      const themed = box.classList.contains("gs-on");
      const scale = themed ? (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale : undefined;
      // Without the game's look the letters are as large, in whole tens of pixels.
      const body = Number(scale?.split(",")[0]) || Math.max(2, Math.floor((Math.max(size.mm * dpr, 5.8) * 5.2) / 10));
      const width = Math.floor(size.width * dpr);
      const height = Math.floor(size.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx || width < 1 || height < 1) return;
      const measure: Measure = (text, px) => {
        ctx.font = `${px}px ${css.fontFamily}`;
        return ctx.measureText(text).width;
      };
      const lay = (k: number) => {
        const paper = new Paper(width, height, k, measure, css.textTransform === "uppercase");
        draw(paper, view, picks);
        return paper;
      };
      let k = body;
      let page = lay(k);
      while (page.right > width + 0.5 && k > 1) page = lay(--k);
      // The taps are new each time (an act may name a place that has moved); the picture only when it changes.
      canvas.onclick = (e) => {
        const r = canvas.getBoundingClientRect();
        const x = ((e.clientX - r.left) * canvas.width) / r.width;
        const y = ((e.clientY - r.top) * canvas.height) / r.height;
        const hit = page.taps.find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)?.tap;
        if (!hit) return;
        if ("act" in hit) {
          tools?.act(hit.act);
          return;
        }
        Object.assign(picks, hit.pick);
        if (hit.pick.enemy !== undefined) write(ENEMY_KEY, hit.pick.enemy ? "1" : "0");
        if (hit.pick.rule !== undefined) write(RULE_KEY, hit.pick.rule);
        panel.draw(root, view, size, tools);
      };
      const key = JSON.stringify([page.ops, width, height, css.fontFamily, css.color]);
      if (box.dataset.drawn === key) return;
      box.dataset.drawn = key;
      canvas.width = width;
      canvas.height = Math.max(1, Math.max(height, Math.ceil(page.y)));
      canvas.style.width = `${width / dpr}px`;
      canvas.style.height = `${canvas.height / dpr}px`;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", page.ops.flatMap((o) => (o.op === "text" ? [o.text] : [])).join(", "));
      const accent = (name: string, plain: string) => (themed && css.getPropertyValue(`--gs-${name}`).trim()) || plain;
      const colours: Record<Tone, string> = {
        text: css.color,
        head: accent("sand", "#c5cad6"),
        figure: accent("sky", "#ffd36b"),
        good: GAIN,
        bad: LOSS,
        lit: accent("yellow", "#ffd36b"),
        line: accent("sand", "#5a6478"),
        band: "#00000055",
      };
      ctx.textBaseline = "alphabetic";
      for (const o of page.ops) {
        ctx.fillStyle = colours[o.tone];
        if (o.op === "rect") ctx.fillRect(o.x, o.y, o.w, o.h);
        else {
          ctx.font = `${o.px}px ${css.fontFamily}`;
          ctx.fillText(o.text, o.x, o.y + o.px * 0.7);
        }
      }
    },
  };
  return panel;
}

/** The warnings as rows to tap; a tap takes the top screen there. */
export function drawWarnings(p: Paper, warnings: readonly Warning[], most: number): void {
  const h = p.u * 1.7;
  for (const w of warnings.slice(0, most)) {
    const both = `${w.text}. ${w.help}`;
    const pad = p.u * 0.5;
    const show = "Show";
    const words = w.help && p.wide(both) <= p.width - p.wide(show) - pad * 4 ? both : w.text;
    p.button("", 0, p.y, p.width, h, "bad", { act: { jump: { x: w.x, y: w.y } } });
    p.text(words, pad, p.mid(p.y, h), "bad");
    p.ends(show, p.width - pad, p.mid(p.y, h), "lit");
    p.y += h + p.u * 0.25;
  }
}

/** Units that are several men each: their names are no plurals. */
const SQUADS = new Set(["Infantry", "Troopers"]);
/** "10 Tanks", "1 Launcher", "2 squads of Troopers". */
export function countOf(n: Named): string {
  const one = SQUADS.has(n.name) ? "squad" : n.name;
  const name = n.count === 1 || one.endsWith("s") ? one : one.endsWith("y") ? `${one.slice(0, -1)}ies` : `${one}s`;
  return `${n.count} ${name}${one === "squad" ? ` of ${n.name}` : ""}`;
}
const listOf = (all: readonly Named[]) => all.map(countOf).join(", ");

/** What the mission asks for, in a sentence. */
export function goalWords(g: GoalView): string {
  if (g.quota && g.left === null) return `Bring your credits to ${g.quota} by harvesting spice.`;
  if (g.quota) return `Bring your credits to ${g.quota}, or bring down every enemy building.`;
  return "Bring down every enemy building.";
}

/** A sentence for each house, for what it builds in, and for what is on its way. */
export function enemyWords(g: GoalView): string[] {
  const out: string[] = [];
  for (const e of g.enemies) {
    const has = [...e.units, ...e.turrets];
    if (has.length) out.push(`${e.name}: ${listOf(has)}.`);
    if (e.factories.length) out.push(`More come from ${listOf(e.factories)} until you bring them down.`);
  }
  const comes = (c: ComingUnits) => `${listOf(c.units)} in ${Math.max(1, Math.round(c.seconds / 60))} min`;
  // The next two of each: the rest is far off.
  const theirs = g.coming.filter((c) => !c.mine).slice(0, 2);
  const yours = g.coming.filter((c) => c.mine).slice(0, 2);
  if (theirs.length) out.push(`On the way: ${theirs.map(comes).join("; ")}.${theirs.some((c) => c.again) ? " And again after that." : ""}`);
  if (yours.length) out.push(`Help for you: ${yours.map(comes).join("; ")}.`);
  return out;
}

export function drawGoal(p: Paper, view: DuneViews, at: Picks): void {
  const g = view.goal;
  if (!g?.on) {
    p.lines("Shown on the battlefield.");
    return;
  }
  p.lines(`Mission ${g.mission}: ${goalWords(g)}`, "head");
  p.gap();
  const row = (label: string, value: string, share: number | null, tone: Tone = "figure") => {
    p.text(label, 0, p.y + p.u * 0.15);
    p.ends(value, p.width, p.y + p.u * 0.15, tone);
    p.y += p.u * 1.1;
    if (share === null) return;
    const h = p.u * 0.45;
    p.rect(0, p.y, p.width, h, "band");
    p.rect(0, p.y, p.width * Math.max(0, Math.min(1, share)), h, tone);
    p.y += h + p.u * 0.35;
  };
  if (g.quota) {
    row("Credits", `${Math.min(g.credits, g.quota)} of ${g.quota}`, g.credits / g.quota);
    const silos = Math.ceil((g.quota - g.room) / 1000);
    if (g.room > 0 && silos > 0)
      p.lines(`You can store ${g.room}. Build ${silos === 1 ? "a Spice Silo" : `${silos} Spice Silos`} or the rest is lost.`, "bad");
  }
  if (g.left !== null) row("Enemy buildings left", String(g.left), null);
  // The enemy's list needs the room these two take.
  if (!at.enemy) {
    if (g.left !== null) p.lines("Turrets, walls and units need not fall. A building you capture counts too.");
    p.lines("You lose when your last building falls.");
  }
  p.gap();
  const words = at.enemy ? "Hide what the enemy brings" : "Show what the enemy brings";
  p.button(words, 0, p.y, p.width, p.u * 1.8, at.enemy ? "lit" : "line", { pick: { enemy: !at.enemy } });
  p.y += p.u * 2;
  if (at.enemy) for (const s of enemyWords(g)) p.lines(s);
}

/** What a repair of `part` of a building's strength costs and how long it takes: 14 strength for a share of the price, twice a second. */
export function repairOf(b: BuildingFigures, part: number): { cost: number; seconds: number } {
  const share = Math.floor(2048 / b.armour);
  const each = (b.price * share + 0x50) >> 8;
  const steps = Math.ceil((b.armour * part) / 14);
  return { cost: each * steps, seconds: Math.round(steps / 2) };
}

export const RULES: readonly { id: string; name: string; lines(facts: NonNullable<DuneViews["facts"]>): string[] }[] = [
  {
    id: "slabs",
    name: "Slabs",
    lines({ buildings: b }) {
      const trap = b[9]!;
      const mend = repairOf(trap, 0.5);
      return [
        "A building on bare rock starts at half strength. Each slab under it gives back its share.",
        `A Windtrap without slabs makes ${-trap.power / 2} power, not ${-trap.power}. Its four slabs cost ${b[1]!.price}. Repairing it costs ${mend.cost}.`,
        "A damaged factory builds slowly: at half strength it takes twice as long.",
        "From mission 3 on, a building without all its slabs wears down to half strength again.",
        "Everything on the ground drives fastest over slabs.",
      ];
    },
  },
  {
    id: "repair",
    name: "Repair",
    lines({ buildings: b }) {
      const r = repairOf(b[12]!, 0.5);
      return [
        "Repair gives a building 28 strength a second.",
        `A Refinery at half strength: ${r.cost} credits and ${r.seconds} seconds. A new one costs ${b[12]!.price}.`,
        "It stops when your credits run out.",
        "Too little power wears every building down, to half strength at worst, and the map goes dark.",
        "A damaged Windtrap makes less power, so repair it first.",
      ];
    },
  },
  {
    id: "spice",
    name: "Spice",
    lines({ buildings: b }) {
      return [
        "A full harvester brings 700 credits.",
        "Spice does not grow back. Thick spice can be harvested twice.",
        "A round swelling in the sand is a bloom: driven over or shot, it spills new spice up to five squares around. The unit that drives onto it is lost, so shoot it.",
        `A Refinery holds ${b[12]!.store} credits, a Spice Silo ${b[17]!.store}. What comes in above that is lost.`,
        "A destroyed harvester spills its load: send another there.",
        "Sandworms stay in the sand. Rock and slabs are safe.",
      ];
    },
  },
  {
    id: "capture",
    name: "Capture",
    lines({ units: u }) {
      return [
        "Anyone on foot can take a building under a quarter of its strength: Soldiers, Infantry, Trooper and Troopers.",
        "It is yours at once, with the strength it has left. Repair it. The men are used up.",
        `In a stronger building they do damage instead: twice their own life. Infantry takes ${u[2]!.armour * 2} off.`,
        "The enemy can take yours the same way.",
        "A captured building counts as a fallen one for the mission.",
      ];
    },
  },
  {
    id: "fight",
    name: "Fight",
    lines() {
      return [
        "Guns that fire twice fire once when half their life is gone. Pull them back in time.",
        "Below half its life a unit drives a quarter slower.",
        "A gun turret reaches 4 squares: a Siege Tank stands off at 5. A rocket turret reaches 7: a Sonic Tank stands off at 8, a Launcher at 9.",
        "Trike and Quad are equally fast.",
        "On the Build page: green shots, it wins one against one; red, it loses; white, too close to say.",
      ];
    },
  },
];

export function drawRules(p: Paper, view: DuneViews, at: Picks): void {
  if (!view.facts) {
    p.lines("Shown on the battlefield.");
    return;
  }
  const open = RULES.find((r) => r.id === at.rule) ?? RULES[0]!;
  const gap = p.u * 0.25;
  const spare = (p.width - gap * (RULES.length - 1) - RULES.reduce((n, r) => n + p.wide(r.name), 0)) / RULES.length;
  const h = p.u * 1.8;
  let x = 0;
  // Two rows of tabs where one is too narrow for the names.
  const two = spare < p.u * 0.6;
  for (const [i, r] of RULES.entries()) {
    const w = two ? (p.width - gap * (i < 3 ? 2 : 1)) / (i < 3 ? 3 : 2) : p.wide(r.name) + spare;
    if (two && i === 3) {
      x = 0;
      p.y += h + gap;
    }
    p.button(r.name, x, p.y, w, h, r === open ? "lit" : "line", { pick: { rule: r.id } }, r === open ? "lit" : "text");
    x += w + gap;
  }
  p.y += h + p.u * 0.5;
  for (const s of open.lines(view.facts)) {
    p.rect(0, p.y + p.u * 0.35, p.u * 0.3, p.u * 0.3, "head");
    p.lines(s, "text", p.u * 0.7, p.width - p.u * 0.7);
    p.gap(0.3);
  }
}

export const goalPanel = paperPanel("goal", "Goal", drawGoal);
export const rulesPanel = paperPanel("rules", "Rules", drawRules);
