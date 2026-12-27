import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../../player/controls.ts";
import { type Hands, handsNow } from "../../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../../player/keymap.ts";
import {
  ART_STORE_KEY,
  artPictureFromEvent,
  base64ToBytes,
  decodeArtMap,
  recallArtPicture,
  rememberArtPicture,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext, type Point } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { type Fold, fold, foldedSize, foldPoint } from "../../shared/foldedmap.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { panelStyle, type PanelStyleText } from "../../shared/panelstyle.ts";
import { RISTAR_STYLE } from "../gamestyle.ts";
import {
  bonusName,
  CHUNK,
  type Guardian,
  guardian,
  type Mark,
  type Place,
  place,
  type Prizes,
  prizes,
  type RoundMap,
  roundMap,
  type Self,
  secret,
  self,
  SIGN_AT,
  swapped,
  timeLeft,
  type Treasures,
  treasures,
} from "../round.ts";

/** What the player asked to see, each kept: what chests and walls hold, how a guardian is beaten. */
export interface Asked {
  secrets: boolean;
  how: boolean;
}
export type PanelView = {
  place: Place | null;
  self: Self | null;
  map: RoundMap | null;
  treasures: Treasures | null;
  guardian: Guardian | null;
  prizes: Prizes[] | null;
  time: number | null;
  swapped: boolean;
  /** The key of the round's picture ("" while there is none), and whether it is in the storage. */
  art: string;
  stored: boolean;
  shown: Asked;
  gameStyle: GameStyleView | null;
};
interface Press {
  show: keyof Asked;
}

// The game's letters are slanted, so names and headings wear them; figures and sentences are in plain letters.
const PLAIN = "font-family:system-ui,sans-serif;font-weight:bold";
export const text: PanelStyleText = {
  bodyMm: 5.2,
  headMm: 6.4,
  heads: [".rs h3"],
  muted: [],
  buttons: [],
  backAccent: "night",
  accept: RISTAR_STYLE.accept,
  extraCss: (on, surface) => `
 ${on} .rs, ${on} .rs * {${PLAIN}}
 ${on} .rs {color:var(--gs-white,#eee);line-height:1.25}
 ${on} .rs h3 {font-family:var(--gs-font),system-ui,sans-serif;font-weight:normal;color:var(--gs-text);text-transform:uppercase;line-height:1.3}
 ${surface} .pp-nav, ${surface} .pp-nav button, ${surface} .pp-tabs button, ${surface} .pp-list button {text-transform:uppercase}
 ${surface} .pp-nav .pp-name, ${surface} .pp-tabs button, ${surface} .pp-nav button, ${surface} .pp-list button, ${on} .kit button {font-size:var(--gs-body);border:2px solid var(--gs-sky,var(--gs-text));border-image:none}
 ${surface} .pp-tabs button[aria-selected="true"] {border-color:var(--gs-orange,var(--gs-text))}
 ${on} .rs .fig {font-size:var(--gs-head)}
 ${on} .rs .table {line-height:1.05}
 ${on} .rs .huge {font-size:calc(var(--gs-body)*3)}
 ${on} .rs .stars i {font-size:calc(var(--gs-body)*3.6)}
 ${on} .rs .key b {font-size:calc(var(--mm)*4.4)}
 `,
};
export const look = panelStyle("ristar", RISTAR_STYLE, text);

const style =
  `
.rs{height:100%;display:flex;flex-direction:column;box-sizing:border-box;${PLAIN};font-size:calc(var(--mm)*5.2);line-height:1.25;color:#eee}
.rs h3{margin:0;color:#ffe13e;font-size:calc(var(--mm)*6.4)}
.rs p{margin:0}
.rs .fig{font-size:calc(var(--mm)*6.4);font-variant-numeric:tabular-nums}
.rs-page{align-items:center;justify-content:space-evenly;overflow:auto}
.rs-page p{text-align:center;max-width:100%}
.rs .stars{display:flex;gap:calc(var(--mm)*3)}
.rs .stars i{font-style:normal;font-size:calc(var(--mm)*18);line-height:1;color:#4a4a6e}
.rs .stars i.on{color:#ffe13e}
.rs .rows{display:grid;grid-template-columns:auto auto;align-items:baseline;gap:calc(var(--mm)*1.4) calc(var(--mm)*8)}
.rs .rows .fig{text-align:right}
.rs .low{color:#ff956e}
.rs .good{color:#5dff8a}
.rs .huge{font-size:calc(var(--mm)*15);line-height:1.1;font-variant-numeric:tabular-nums}
.rs .bar{align-self:stretch;height:calc(var(--mm)*7);border:2px solid #ff8787;box-sizing:border-box}
.rs .bar div{height:100%;background:#ff5a4a}
.rs .tap{min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*5);font:inherit;white-space:nowrap;color:inherit;background:#33335c;border:2px solid #8888cc;border-radius:4px}
.rs .tap[aria-pressed="true"]{border-color:#5dff8a;color:#5dff8a}
.rs .top{display:flex;justify-content:space-between;align-items:center;gap:calc(var(--mm)*2);padding-bottom:calc(var(--mm)*1);white-space:nowrap}
.rs .room{flex:1;min-height:0}
.rs .taps{display:flex;gap:calc(var(--mm)*2);padding-top:calc(var(--mm)*1.5)}
.rs .taps .tap{flex:1}
.rs .key{display:flex;flex-wrap:wrap;gap:calc(var(--mm)*.6) calc(var(--mm)*5);padding-top:calc(var(--mm)*1)}
.rs .key>span{display:flex;align-items:center;gap:calc(var(--mm)*1.4)}
.rs .key b{display:inline-block;width:calc(var(--mm)*5.6);height:calc(var(--mm)*5.6);border-radius:50%;color:#000;text-align:center;font-size:calc(var(--mm)*4.4);line-height:1.25}
.rs .key b.box{border-radius:0;background:none;box-sizing:border-box;border:calc(var(--mm)*.8) solid}
.rs .table{display:grid;grid-template-columns:auto auto auto auto;align-items:baseline;gap:0 calc(var(--mm)*7);line-height:1.05}
.rs .moves{display:grid;grid-template-columns:auto 1fr;align-items:baseline;gap:calc(var(--mm)*2) calc(var(--mm)*4)}
.rs .moves b{color:#ffe13e}
` + look.css;

/** The page's own box, or null when it already shows these values at this size. */
function page(root: HTMLElement, id: string, view: unknown, size: PanelSize): HTMLElement | null {
  let box = root.querySelector<HTMLElement>(`.rs-${id}`);
  if (!box) {
    box = el("div", `rs rs-page rs-${id}`);
    root.replaceChildren(box);
  }
  return drewAlready(box, view, size) ? null : box;
}
function tap(words: string, on: boolean, press: () => void): HTMLButtonElement {
  const b = el("button", "tap", words);
  b.type = "button";
  b.setAttribute("aria-pressed", String(on));
  b.onclick = press;
  return b;
}
const WAITING = "Waiting for a round";

const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, { place: at, self: me, treasures: t, time }, size) {
    const box = page(root, "status", [at?.title, me, t, time], size);
    if (!box) return;
    box.replaceChildren(el("h3", "", at?.title ?? WAITING));
    if (!me || !at) return;
    const stars = el("div", "stars");
    stars.append(...[1, 2, 3, 4].map((n) => el("i", n <= me.health ? "on" : "", "★")));
    const rows: [string, string, string][] = [
      ["Lives", String(me.lives), me.lives === 0 ? "low" : ""],
      ["Score", String(me.score), ""],
    ];
    if (me.toLife !== null) rows.push(["Next life in", `${me.toLife} points`, ""]);
    rows.push(["Continues", String(me.continues), ""]);
    if (t) rows.push(["Treasures", `${t.had.filter(Boolean).length} of 12`, ""]);
    if (t && t.finds !== null) rows.push(["Hidden finds here", `${t.finds} of 6`, t.finds === 6 ? "good" : ""]);
    if (at.bonus !== null && time !== null) rows.push(["Time left", `${time} s`, time <= 20 ? "low" : ""]);
    const grid = el("div", "rows");
    for (const [label, value, mood] of rows) grid.append(el("span", "", label), el("span", `fig ${mood}`.trim(), value));
    box.append(stars, grid);
  },
};

const treasuresPanel: PagePanel<PanelView> = {
  id: "treasures",
  title: "Treasures",
  draw(root, { place: at, treasures: t, prizes: all }, size) {
    const box = page(root, "treasures", [at?.bonus, t, !!all], size);
    if (!box) return;
    if (!t) {
      box.replaceChildren(el("h3", "", WAITING));
      return;
    }
    const table = el("div", "table");
    if (all) for (const words of ["Bonus stage", "Treasure", "Continue", "100000 points"]) table.append(el("span", "", words));
    else for (const words of ["Bonus stage", "Treasure", "", ""]) table.append(el("span", "", words));
    t.had.forEach((had, n) => {
      const now = at?.bonus === n ? " good" : "";
      const best = t.best[n];
      table.append(
        el("span", `fig${now}`, bonusName(n)),
        el("span", `fig${had ? " good" : ""}`, had ? (best ? `${best.toFixed(2)} s` : "Yes") : "-"),
        el("span", `fig${now}`, all ? `under ${all[n]!.life} s` : ""),
        el("span", `fig${now}`, all ? `under ${all[n]!.points.toFixed(2)} s` : ""),
      );
    });
    box.replaceChildren(el("h3", "", `Treasures ${t.had.filter(Boolean).length} of 12`), table);
  },
};

const guardianPanel: PagePanel<PanelView> = {
  id: "guardian",
  title: "Guardian",
  draw(root, { guardian: g, shown }, size, tools) {
    const box = page(root, "guardian", [g, shown.how], size);
    if (!box) return;
    if (!g) {
      box.replaceChildren(el("p", "", "A guardian’s strength shows here while you fight one."));
      return;
    }
    const bar = el("div", "bar");
    const full = el("div");
    full.style.width = `${(100 * g.left) / g.all}%`;
    bar.append(full);
    box.replaceChildren(el("h3", "", g.name), el("div", "huge", String(g.left)), el("p", "", `of ${g.all} blows left`), bar);
    if (shown.how) box.append(el("p", "", g.how));
    box.append(tap(shown.how ? "Hide how" : "Show how", shown.how, () => tools?.act({ show: "how" } satisfies Press)));
  },
};

/** The buttons as they are named where the player's hands are. */
function pressed(hands: Hands, buttons: readonly string[]): string {
  const map = hands === "keys" ? newKeyMap() : newPadMap();
  try {
    if (hands !== "touch") map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
  } catch {
    // No storage: the app's own places.
  }
  const label = hands === "keys" ? keyLabel : padButtonLabel;
  const names = buttons.flatMap((b) => {
    if (hands === "touch") return [b];
    const code = map.get(b).find((c) => c);
    return code ? [label(code)] : [];
  });
  return names.length ? [...new Set(names)].join(" or ") : "no button set";
}
const movesPanel: PagePanel<PanelView> = {
  id: "moves",
  title: "Moves",
  draw(root, { swapped: other }, size) {
    const hands = handsNow();
    const [jump, grab] = [pressed(hands, other ? ["B"] : ["A", "C"]), pressed(hands, other ? ["A", "C"] : ["B"])];
    const box = page(root, "moves", [jump, grab], size);
    if (!box) return;
    const grid = el("div", "moves");
    for (const [name, words] of [
      ["Jump", jump],
      ["Grab", `${grab}, with a direction: his arms reach all eight ways`],
      ["Strike", "Grab a foe: he pulls himself in and strikes it"],
      ["Chest", "Grab it to open it, then grab what comes out"],
      ["Walls", "Grab a wall, floor or ceiling too: some hide things"],
      ["Star handle", `Grab it and hold ${grab} to swing round. Let go to fly off`],
    ] as const)
      grid.append(el("b", "", name), el("span", "", words));
    box.replaceChildren(el("h3", "", "What Ristar can do"), grid);
  },
};

/** Pixels of the round across the page as it opens: under four screens. */
const ACROSS = 1200;
const LETTER = 5;
const SMALL = 4;
const SKY = "#002244";
const [HANDLE, END, BONUS, HIDDEN, ALL] = ["#ffe13e", "#5dff8a", "#66e0ff", "#ffa35c", "#5dff8a"];

interface Shown {
  key: string;
  loading: string;
  atlas: HTMLCanvasElement | null;
  small: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  mode: string;
  whole: boolean;
}
const states = new WeakMap<HTMLElement, Shown>();

function shrink(atlas: HTMLCanvasElement): HTMLCanvasElement {
  let from = atlas;
  for (let k = 2; k <= SMALL; k *= 2) {
    const to = el("canvas");
    to.width = atlas.width / k;
    to.height = atlas.height / k;
    const ctx = to.getContext("2d")!;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(from, 0, 0, from.width, from.height, 0, 0, to.width, to.height);
    from = to;
  }
  return from;
}
/** Where the pieces of a folded map lie in the round; all of it when it is not folded. */
function pieces(m: RoundMap, f: Fold | null): { x: number; y: number; w: number; h: number }[] {
  if (!f) return [{ x: 0, y: 0, w: m.width, h: m.height }];
  return Array.from({ length: f.pieces }, (_, n) => {
    const [x, y] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    return { x, y, w: Math.min(f.width, m.width - x), h: Math.min(f.height, m.height - y) };
  });
}

function drawLand(o: ArtOverlayContext, s: Shown, m: RoundMap, chunks: Uint8Array, f: Fold | null): void {
  const { ctx } = o;
  const scale = o.scale * o.dpr;
  const [from, shrunk] = scale < 0.5 ? [s.small!, SMALL] : [s.atlas!, 1];
  const [right, bottom] = [o.viewW * o.dpr, o.viewH * o.dpr];
  ctx.imageSmoothingEnabled = scale % 1 !== 0;
  for (const p of pieces(m, f)) {
    const corner = f ? foldPoint(f, p.x, p.y) : { x: p.x, y: p.y };
    const at = o.toCanvas(corner.x, corner.y);
    const [x0, y0] = [Math.round(at.x), Math.round(at.y)];
    const [x1, y1] = [Math.round(at.x + p.w * scale), Math.round(at.y + p.h * scale)];
    if (x1 <= 0 || y1 <= 0 || x0 >= right || y0 >= bottom) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.fillStyle = SKY;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Chunk by chunk, each side on a whole pixel, so that no seam shows.
    const top = m.top + p.y;
    const px = (x: number) => Math.round(at.x + (x - p.x) * scale);
    const py = (y: number) => Math.round(at.y + (y - top) * scale);
    for (let row = Math.floor(top / CHUNK); row * CHUNK < top + p.h; row++) {
      const [y, below] = [py(row * CHUNK), py((row + 1) * CHUNK)];
      if (below <= 0 || y >= bottom) continue;
      for (let column = Math.floor(p.x / CHUNK); column * CHUNK < p.x + p.w; column++) {
        const id = chunks[row * 64 + column]! - 1;
        const [x, end] = [px(column * CHUNK), px((column + 1) * CHUNK)];
        if (id < 0 || id > 63 || end <= 0 || x >= right) continue;
        const side = CHUNK / shrunk;
        ctx.drawImage(from, (id & 7) * side, (id >> 3) * side, side, side, x, y, end - x, below - y);
      }
    }
    ctx.restore();
  }
}

/** What the page marks: without what gives something away until it is asked for. */
export const inSight = (list: readonly Mark[], secrets: boolean): Mark[] => list.filter((m) => secrets || !secret(m));
/** The sign of what is inside, once it is asked for: one of the game's pictures, or a letter. */
function sign(m: Mark, secrets: boolean): { art?: keyof typeof SIGN_AT; letter?: string; edge: string } {
  if (m.kind === "handle") return { letter: "★", edge: HANDLE };
  if (m.kind === "bonus") return { letter: "B", edge: BONUS };
  if (m.kind === "treasure") return { art: "chest", edge: HANDLE };
  if (!secrets) return { art: "chest", edge: "#ffffff" };
  const edge = m.kind === "find" ? HIDDEN : "#ffffff";
  if (m.holds === "maybe") return { letter: "?", edge };
  if (m.holds === "statue") return { letter: "S", edge };
  if (m.holds === "all") return { art: "star", edge: ALL };
  return { art: m.holds, edge };
}

function drawMarks(
  o: ArtOverlayContext,
  s: Shown,
  m: RoundMap,
  f: Fold | null,
  secrets: boolean,
  tour: readonly number[],
  unit: number,
): void {
  const { ctx, dpr } = o;
  const spot = (x: number, y: number): Point => {
    const [ax, ay] = [Math.max(0, Math.min(m.width - 1, x)), Math.max(0, Math.min(m.height - 1, y - m.top))];
    const p = f ? foldPoint(f, ax, ay) : { x: ax, y: ay };
    return o.toCanvas(p.x, p.y);
  };
  const [right, bottom] = [o.viewW * dpr, o.viewH * dpr];
  const near = (p: Point) => p.x > -60 * dpr && p.y > -60 * dpr && p.x < right + 60 * dpr && p.y < bottom + 60 * dpr;
  const scale = o.scale * dpr;
  // Large enough to read near the player; smaller where the whole round is on the page.
  const letter = Math.round(LETTER * unit * dpr * (scale < 0.5 ? 0.8 : 1));
  if (secrets && tour.length >= 6) {
    ctx.lineWidth = Math.max(3 * dpr, letter / 6);
    ctx.strokeStyle = BONUS;
    ctx.beginPath();
    let last: Point | null = null;
    for (let i = 2; i < tour.length; i += 2) {
      const [x0, y0, x1, y1] = [tour[i - 2]!, tour[i - 1]!, tour[i]!, tour[i + 1]!];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / 16));
      for (let n = 0; n <= steps; n++) {
        const p = spot(x0 + ((x1 - x0) * n) / steps, y0 + ((y1 - y0) * n) / steps);
        // Cut where a piece of the folded map ends.
        if (last && Math.hypot(p.x - last.x, p.y - last.y) < 40 * scale) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        last = p;
      }
    }
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${letter}px system-ui, sans-serif`;
  const taken: { x: number; y: number; r: number }[] = [];
  // Signs that would cover each other stand one above the other.
  const free = (p: Point, r: number): Point => {
    let at = p;
    for (let n = 1; n < 12 && taken.some((t) => Math.abs(t.x - at.x) < t.r + r && Math.abs(t.y - at.y) < t.r + r); n++)
      at = { x: p.x, y: p.y + (n & 1 ? -1 : 1) * Math.ceil(n / 2) * r };
    taken.push({ ...at, r });
    return at;
  };
  const order = ["end", "treasure", "bonus", "find", "chest", "handle"];
  for (const mark of inSight(m.marks, secrets).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    const p = spot(mark.x, mark.y);
    if (!near(p)) continue;
    if (mark.kind === "end") {
      const [w, h] = [2.4 * letter, 1.2 * letter];
      const [x, y] = [Math.max(0, Math.min(right - w, p.x - w / 2)), p.y - h / 2];
      taken.push({ x: x + w / 2, y: p.y, r: h });
      ctx.fillStyle = "#000000";
      ctx.fillRect(x - 2 * dpr, y - 2 * dpr, w + 4 * dpr, h + 4 * dpr);
      ctx.fillStyle = END;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#000000";
      ctx.fillText("END", x + w / 2, p.y);
      continue;
    }
    const { art, letter: words, edge } = sign(mark, secrets);
    if (art) {
      const [sx, sy, size] = SIGN_AT[art];
      const side = size * Math.max(1, Math.round((letter * (size === 32 ? 1.6 : 1)) / size));
      const line = Math.max(2, Math.round(3 * dpr));
      const at = free(p, side / 2 + line);
      const [x, y] = [Math.round(at.x - side / 2), Math.round(at.y - side / 2)];
      ctx.fillStyle = edge;
      ctx.fillRect(x - line, y - line, side + 2 * line, side + 2 * line);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s.atlas!, sx, sy, size, size, x, y, side, side);
      continue;
    }
    const at = free(p, 0.8 * letter);
    ctx.beginPath();
    ctx.arc(at.x, at.y, 0.72 * letter, 0, 2 * Math.PI);
    ctx.fillStyle = edge;
    ctx.fill();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = "#000000";
    ctx.stroke();
    ctx.fillStyle = "#000000";
    ctx.fillText(words!, at.x, at.y);
  }
  // The console's picture, cut where a row of the page ends.
  ctx.strokeStyle = "#ff9cb5";
  ctx.lineWidth = 2 * Math.max(1, Math.round(dpr));
  const [upper, lower] = [Math.max(m.top, m.view.y), Math.min(m.view.y + 224, m.top + m.height)];
  for (let x = Math.max(0, m.view.x), end = Math.min(m.width, m.view.x + 320); x < end && lower > upper; ) {
    const stop = f && !f.columns ? Math.min(end, (Math.floor(x / f.width) + 1) * f.width) : end;
    const a = spot(x, upper);
    ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round((stop - x) * scale), Math.round((lower - upper) * scale));
    x = stop;
  }
  if (!o.target) return;
  // Ristar: a ring, so that nothing under it is lost.
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#00153a", 8],
    ["#ffffff", 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.6 * letter, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** The key: what each sign means. A box is the edge round one of the game's pictures. */
export function keyOf(m: RoundMap, secrets: boolean, way = false): { sign: string; colour: string; text: string }[] {
  const seen = inSight(m.marks, secrets);
  const out: { sign: string; colour: string; text: string }[] = [];
  const add = (when: (k: Mark) => boolean, mark: string, colour: string, words: string) => {
    if (seen.some(when)) out.push({ sign: mark, colour, text: words });
  };
  add((k) => k.kind === "handle", "★", HANDLE, "Star handle");
  add((k) => k.kind === "treasure", "", HANDLE, "Treasure");
  if (!secrets) {
    add((k) => k.kind === "chest", "", "#ffffff", "Chest");
    return out;
  }
  if (way) out.push({ sign: "", colour: BONUS, text: "The way, as the game shows it" });
  add((k) => k.kind === "bonus", "B", BONUS, "To the bonus stage");
  add((k) => k.kind === "chest", "", "#ffffff", "In a chest");
  add((k) => k.kind === "find", "", HIDDEN, "Hidden: grab here");
  add((k) => k.holds === "all", "", ALL, "All stars back");
  add((k) => k.holds === "maybe", "?", HIDDEN, "May be a foe");
  add((k) => k.holds === "statue", "S", "#ffffff", "Statue of Ristar");
  return out;
}

function fillWords(words: HTMLElement, m: RoundMap, s: Shown, secrets: boolean, hides: boolean, way: boolean, tools?: PanelTools): void {
  const key = keyOf(m, secrets, way);
  const said = JSON.stringify([key, s.whole, secrets, hides]);
  if (words.dataset.said === said) return;
  words.dataset.said = said;
  if (!words.firstElementChild) {
    // The buttons stay the same elements, so that a pad or a finger on one keeps it.
    const taps = el("div", "taps");
    taps.append(
      tap("", false, () => {
        s.whole = !s.whole;
        tools?.redraw();
      }),
      tap("", false, () => tools?.act({ show: "secrets" } satisfies Press)),
    );
    words.append(taps, el("div", "key"));
  }
  const [first, second] = [...words.firstElementChild!.children] as HTMLElement[];
  first!.textContent = s.whole ? "Near me" : "Whole map";
  second!.textContent = secrets ? "Hide secrets" : "Show secrets";
  second!.style.display = hides ? "" : "none";
  second!.setAttribute("aria-pressed", String(secrets));
  words.querySelector(".key")!.replaceChildren(
    ...key.map((k) => {
      const mark = el("b", k.sign ? "" : "box", k.sign);
      if (k.sign) mark.style.background = k.colour;
      else mark.style.borderColor = k.colour;
      const line = el("span");
      line.append(mark, el("span", "", k.text));
      return line;
    }),
  );
}

function loadArt(s: Shown, view: PanelView, tools?: PanelTools): void {
  const { art } = view;
  if (!art || s.key === art) return;
  const take = (bytes: Uint8Array) => {
    s.atlas = artMapCanvas(bytes);
    s.small = s.atlas && shrink(s.atlas);
    s.key = art;
    s.mode = "";
  };
  const bytes = recallArtPicture(art);
  if (bytes) take(bytes);
  else if (tools?.store && view.stored && s.loading !== art) {
    s.loading = art;
    void tools.store
      .get(ART_STORE_KEY)
      .then((data) => {
        if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
        take(data);
        tools.redraw();
      })
      .catch(() => {
        s.loading = "";
      });
  }
}

const mapPanel: PagePanel<PanelView> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, view, size, tools) {
    const { place: at, map: m } = view;
    const s: Shown = states.get(root) ?? { key: "", loading: "", atlas: null, small: null, map: null, mode: "", whole: false };
    states.set(root, s);
    loadArt(s, view, tools);
    if (!at || !m || !s.atlas || s.key !== view.art) {
      const box = page(root, "wait", at?.title, size);
      box?.replaceChildren(el("h3", "", at?.title ?? WAITING));
      s.mode = "";
      return;
    }
    let box = root.querySelector<HTMLElement>(".rs-map");
    if (!box) {
      box = el("div", "rs rs-map");
      box.append(el("div", "top"), el("div", "room"), el("div", "words"));
      root.replaceChildren(box);
      s.mode = "";
    }
    const [top, room, words] = [...box.children] as HTMLElement[];
    const { secrets } = view.shown;
    const tour = at.bonus !== null ? (view.prizes?.[at.bonus]?.tour ?? []) : [];
    const chests = m.marks.filter((k) => k.kind === "chest").length;
    let count = chests ? `${chests} ${chests === 1 ? "chest" : "chests"} left` : "";
    if (at.bonus !== null) count = view.time !== null ? `${view.time} s left` : "";
    else if (secrets && view.treasures && view.treasures.finds !== null) count = `Hidden: ${view.treasures.finds} of 6`;
    const low = at.bonus !== null && view.time !== null && view.time <= 20;
    const said = JSON.stringify([at.title, count, low]);
    if (top!.dataset.said !== said) {
      top!.dataset.said = said;
      top!.replaceChildren(el("h3", "", at.title), el("span", low ? "fig low" : "fig", count));
    }
    const way = tour.length >= 6;
    const hides = way || m.marks.some((k) => secret(k) || k.kind === "chest");
    fillWords(words!, m, s, secrets, hides, way, tools);
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - top!.offsetHeight - words!.offsetHeight);
    // Folded for the room without the longer key, so that a tap on a button does not lay the round out anew.
    const f = s.whole ? fold(m.width, m.height, width, Math.max(1, size.height - 30 * size.mm)) : null;
    const mode = `${s.key}/${f ? `${f.pieces}/${width}x${height}` : "near"}/${m.width}x${m.height}`;
    if (s.mode !== mode || !s.map) {
      s.mode = mode;
      s.map = new ArtMapCanvas(el("canvas"), f ? "fit" : width / ACROSS);
      s.map.canvas.style.display = "block";
      room!.replaceChildren(s.map.canvas);
    }
    const [mapW, mapH] = f ? foldedSize(f) : [m.width, m.height];
    const me = { x: Math.max(0, Math.min(m.width, m.x)), y: Math.max(0, Math.min(m.height, m.y - m.top)) };
    const chunks = base64ToBytes(m.chunks)!;
    s.map.update({
      areaKey: mode,
      picture: { width: mapW, height: mapH },
      viewW: width,
      viewH: height,
      target: f ? foldPoint(f, me.x, me.y) : me,
      holdMs: 4000,
      glideMs: f ? 0 : 150,
      overlay: (o) => {
        drawLand(o, s, m, chunks, f);
        drawMarks(o, s, m, f, secrets, tour, size.mm);
      },
    });
  },
};

const status = look.wrap(statusPanel);
export const pagePanels: PagePanels<PanelView> = {
  style,
  open({ rom, kept, keep, store }) {
    const known = rom && prizes(rom);
    const before = kept.shown as Partial<Asked> | undefined;
    const shown: Asked = { secrets: before?.secrets === true, how: before?.how === true };
    let gameStyle: GameStyleView | null = null;
    let art = { place: "", key: "", stored: false };
    return {
      observe(ram) {
        const at = place(ram);
        const drawn = at && art.place === at.key ? art : null;
        return {
          place: at,
          self: at && self(ram),
          map: at && drawn && roundMap(ram, at),
          treasures: at && treasures(ram, at),
          guardian: at && guardian(ram),
          prizes: known,
          time: at && at.bonus !== null ? timeLeft(ram) : null,
          swapped: swapped(ram),
          art: drawn?.key ?? "",
          stored: drawn?.stored ?? false,
          shown: { ...shown },
          gameStyle,
        };
      },
      act(action) {
        const part = (action as Partial<Press> | null)?.show;
        if (part !== "secrets" && part !== "how") return;
        shown[part] = !shown[part];
        keep("shown", { ...shown });
      },
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        const picture = artPictureFromEvent(ev);
        if (!picture) return;
        rememberArtPicture(picture.key, picture.bytes);
        const made = { place: ev.fields.areaKey ?? "", key: picture.key, stored: false };
        art = made;
        void store
          ?.set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            made.stored = true;
          })
          .catch(() => {});
      },
    };
  },
  panels: [status, look.wrap(mapPanel), look.wrap(treasuresPanel), look.wrap(guardianPanel), look.wrap(movesPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  first: "map",
  // The page that belongs to the moment comes by itself.
  follow: (v) => (v.guardian ? "guardian" : v.place?.bonus != null ? "map" : null),
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  margin: status,
};
