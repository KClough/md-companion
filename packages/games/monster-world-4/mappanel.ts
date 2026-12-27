// The Map page: the room in the game's own art, folded into rows so that all of it is as large as the page allows, with
// the ways out by letter and name under it, and after a tap what its chests hold and where every door leads.

import type { PagePanel, PagePanels, PanelTools } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, encodeArtMap, recallArtPicture } from "../shared/artmap.ts";
import { artMapCanvas, ArtMapCanvas, type ArtOverlayContext } from "../shared/artmappanel.ts";
import { el } from "../shared/dom.ts";
import { fold, type Fold, folded, foldPoint } from "../shared/foldedmap.ts";
import type { MapView, Views, Way } from "./panels.ts";

export const mapStyle: PagePanels<Views>["style"] = `
.mw4m{box-sizing:border-box;height:100%;display:flex;flex-direction:column;color:#fff;font:calc(5.2 * var(--mm))/1.15 system-ui,sans-serif}
.mw4m header,.mw4m nav{flex:none;display:flex;align-items:center;justify-content:space-between;gap:.5em}
.mw4m header{padding-bottom:calc(1 * var(--mm))}
.mw4m header b{flex:1 1 auto;min-width:0;color:#ffd98a}
.mw4m button{font:inherit;font-weight:bold;min-height:calc(11 * var(--mm));padding:0 .6em;border-radius:.4em;border:2px solid #8fb4d4;background:#233951;color:#fff;cursor:pointer}
.mw4m button.on{border-color:#5dff8a;background:#1c4a2c}
.mw4m .room{flex:1;min-height:0;overflow:hidden}
.mw4m canvas{display:block}
.mw4m .words{flex:none;display:flex;flex-direction:column;gap:calc(1 * var(--mm));padding-top:calc(1 * var(--mm))}
.mw4m .key{display:flex;flex-wrap:wrap;gap:.15em .8em}
.mw4m .key>span{display:flex;align-items:center;gap:.35em}
.mw4m .mark{flex:none;min-width:1.3em;height:1.3em;line-height:1.3em;border-radius:1em;text-align:center;font-weight:bold;color:#000}
`;

/** The letters on the map, in layout units, and how high over its place a mark stands, in its own halves. */
const LETTER = 5.2;
const POST = 2.4;
const SEAM = "#6f86b8";
const UNSEEN = "#1a2133";
/** Behind the room, where the console shows its far layer: a plain colour that is neither rock nor unseen ground. */
const AIR = 0x0842;

export const LOOKS = { way: "#8be0ff", shut: "#ff9a7a", chest: "#ffcf4a", next: "#7dff8a", asha: "#ff4a3d" };

export interface KeyLine {
  marks: string[];
  fill: string;
  text: string;
}
/** The words under the map. */
export function keyLines(v: MapView): KeyLine[] {
  const lines: KeyLine[] = [];
  const next = nextWay(v);
  if (v.next) lines.push({ marks: ["★"], fill: LOOKS.next, text: v.next.title + (next ? `: ${next.mark}` : "") });
  for (const w of v.ways) {
    const fill = w === next ? LOOKS.next : w.shut ? LOOKS.shut : LOOKS.way;
    const text = (w.name ?? "Not seen yet") + (w.shut ? " (shut)" : "");
    // Doors into the same room share a line.
    const same = lines.find((l) => l.fill === fill && l.text === text);
    if (same) same.marks.push(w.mark);
    else lines.push({ marks: [w.mark], fill, text });
  }
  for (const t of v.things) lines.push({ marks: [t.mark], fill: LOOKS.chest, text: t.text });
  if (v.secrets && !v.things.length) lines.push({ marks: ["✓"], fill: LOOKS.chest, text: "No chest left here" });
  return lines;
}
/** The way out the next story step stands at, if it does. */
function nextWay(v: MapView): Way | undefined {
  return v.ways.find((w) => v.next && Math.abs(w.x - v.next.x) < 16 && Math.abs(w.y - v.next.y) < 24);
}
/** The two buttons' words. */
export const landWords = (v: MapView): string => (v.land ? "Hide unseen land" : "Show unseen land");
export const secretWords = (v: { secrets: boolean }): string => (v.secrets ? "Hide chests and doors" : "Show chests and doors");

/** A stretch of the room as the pieces of the folded sheet it lies on. */
export function pieces(f: Fold, x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number }[] {
  const out = [];
  for (let n = 0; n < f.pieces; n++) {
    const [left, top] = f.columns ? [0, n * f.height] : [n * f.width, 0];
    const [x0, y0] = [Math.max(x, left), Math.max(y, top)];
    const [x1, y1] = [Math.min(x + w, left + f.width), Math.min(y + h, top + f.height)];
    if (x1 > x0 && y1 > y0) out.push({ ...foldPoint(f, x0, y0), w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

export function drawMarks(o: ArtOverlayContext, v: MapView, f: Fold, letter: number): void {
  const { ctx, dpr } = o;
  const box = (x: number, y: number, w: number, h: number, draw: (x: number, y: number, w: number, h: number) => void) => {
    for (const p of pieces(f, x, y, w, h)) {
      const a = o.toCanvas(p.x, p.y);
      const b = o.toCanvas(p.x + p.w, p.y + p.h);
      const [left, top] = [Math.floor(a.x), Math.floor(a.y)];
      draw(left, top, Math.ceil(b.x) - left, Math.ceil(b.y) - top);
    }
  };
  if (!v.land) {
    ctx.fillStyle = UNSEEN;
    for (let y = 0; y < v.height; y++)
      for (let x = 0; x < v.width; ) {
        let end = x;
        while (end < v.width && v.cells[y * v.width + end] === " ") end++;
        if (end > x) box(x * 16, y * 16, (end - x) * 16, 16, (...at) => ctx.fillRect(...at));
        x = end + 1;
      }
  }
  // What the game's own screen shows now, and the doorway Asha came in by.
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2 * dpr;
  box(Math.max(0, v.left), Math.max(0, v.top), 256, 224, (...at) => ctx.strokeRect(...at));
  if (v.door) {
    ctx.strokeStyle = "#ffcf61";
    ctx.lineWidth = 3 * dpr;
    box(v.door.x - 12, v.door.y - 16, 24, 32, (...at) => ctx.strokeRect(...at));
  }
  ctx.font = `bold ${letter * dpr}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const r = letter * 0.68;
  const placed: { x: number; y: number }[] = [];
  const mark = (x: number, y: number, text: string, fill: string) => {
    const p = foldPoint(f, x, y);
    const foot = o.toCanvas(p.x, p.y);
    const post = r * POST * dpr;
    // At the top of the page it hangs, and at the sides it stays whole.
    const up = foot.y > post + r * dpr ? -1 : 1;
    const cy = foot.y + up * post;
    const inside = (at: number) => Math.max(r * dpr, Math.min(o.viewW * dpr - r * dpr, at));
    // Beside another mark that is already there.
    const free = (at: number) => placed.every((m) => Math.hypot(m.x - at, m.y - cy) > 1.9 * r * dpr);
    const cx = [0, 2, -2, 4, -4].map((n) => inside(foot.x + n * r * dpr)).find(free) ?? inside(foot.x);
    placed.push({ x: cx, y: cy });
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(cx, cy);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 4 * dpr;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * dpr, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    ctx.fillStyle = "#000";
    ctx.fillText(text, cx, cy);
  };
  const next = nextWay(v);
  for (const w of v.ways) mark(w.x, w.y, w.mark, w === next ? LOOKS.next : w.shut ? LOOKS.shut : LOOKS.way);
  for (const t of v.things) mark(t.x, t.y, t.mark, LOOKS.chest);
  if (v.next && !next) mark(v.next.x, v.next.y, "★", LOOKS.next);
  if (!o.target) return;
  const p = o.toCanvas(o.target.x, o.target.y);
  for (const [colour, width] of [
    ["#000", 7],
    [LOOKS.asha, 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, letter * 0.6 * dpr, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * dpr;
    ctx.stroke();
  }
}

/** The room's picture with a plain colour where nothing of the room stands. */
export function withAir(bytes: Uint8Array): Uint8Array {
  const pic = decodeArtMap(bytes);
  if (!pic) return bytes;
  for (const see of [0, 16, 32, 48]) pic.cram[see] = AIR;
  return encodeArtMap(pic);
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  fold: Fold | null;
  sheet: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
}
const states = new WeakMap<HTMLElement, Shown>();

function fillWords(words: HTMLElement, v: MapView, tools?: PanelTools): void {
  const row = el("nav");
  const button = (text: string, on: boolean, what: "land" | "secrets") => {
    const b = el("button", on ? "on" : "", text);
    b.addEventListener("click", () => tools?.act({ map: what }));
    row.append(b);
  };
  button(landWords(v), v.land, "land");
  button(secretWords(v), v.secrets, "secrets");
  const list = el("div", "key");
  for (const line of keyLines(v)) {
    const one = el("span");
    for (const letter of line.marks) {
      const mark = el("b", "mark", letter);
      mark.style.background = line.fill;
      one.append(mark);
    }
    one.append(el("span", "", line.text));
    list.append(one);
  }
  words.replaceChildren(row, list);
}

export const mapPanel: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { map: v }, size, tools) {
    if (!v) {
      states.delete(root);
      root.textContent = "Waiting for Asha";
      return;
    }
    let s = states.get(root);
    if (!s || !root.querySelector(".mw4m")) {
      s = { key: "", loading: "", picture: null, fold: null, sheet: null, map: null };
      states.set(root, s);
      const page = el("div", "mw4m");
      const head = el("header");
      const own = s;
      const button = (text: string, press: () => void) => {
        const b = el("button", "", text);
        b.addEventListener("click", press);
        return b;
      };
      head.append(
        el("b"),
        button("Centre", () => own.map?.centre()),
        button("Fit", () => own.map?.zoomTo("all")),
      );
      page.append(head, el("div", "room"), el("div", "words"));
      root.replaceChildren(page);
    }
    const page = root.querySelector<HTMLElement>(".mw4m")!;
    const [head, room, words] = [...page.children] as HTMLElement[];
    head!.querySelector("b")!.textContent = v.name;
    const said = JSON.stringify([v.land, v.secrets, keyLines(v)]);
    if (words!.dataset.said !== said) {
      words!.dataset.said = said;
      fillWords(words!, v, tools);
    }
    const art = v.art;
    const state = s;
    const take = (bytes: Uint8Array): void => {
      state.picture = artMapCanvas(withAir(bytes));
      state.key = art!.key;
      state.fold = null;
    };
    if (art && s.key !== art.key) {
      const bytes = recallArtPicture(art.key);
      if (bytes) take(bytes);
      else if (tools?.store && art.stored && s.loading !== art.key) {
        s.loading = art.key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (state.loading !== art.key || !data || decodeArtMap(data)?.key !== art.key) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            state.loading = "";
          });
      }
    }
    if (!art || s.key !== art.key || !s.picture) {
      if (s.map || !room!.childElementCount) room!.replaceChildren(el("div", "", "Drawing the room…"));
      s.map = null;
      s.fold = null;
      return;
    }
    const width = Math.max(1, size.width);
    const height = Math.max(1, size.height - head!.offsetHeight - words!.offsetHeight);
    // Folded for the page with three lines of words, so that a tap on a button does not lay the room out anew.
    const f = fold(s.picture.width, s.picture.height, width, Math.max(1, size.height - 43 * size.mm));
    if (!s.fold || !s.map || s.fold.pieces !== f.pieces) {
      s.fold = f;
      s.sheet = folded(s.picture, f, SEAM);
      s.map = new ArtMapCanvas(el("canvas"), "fit");
      s.map.canvas.setAttribute("aria-label", "The room, Asha’s place, the ways out and the door she came in by");
      room!.replaceChildren(s.map.canvas);
    }
    s.map.update({
      areaKey: `${art.key}/${f.pieces}`,
      picture: s.sheet!,
      viewW: width,
      viewH: height,
      target: foldPoint(f, v.x, v.y),
      holdMs: 4000,
      overlay: (o) => drawMarks(o, v, f, LETTER * size.mm),
    });
  },
};
