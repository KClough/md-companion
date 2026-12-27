// The Humans' second-screen panel on the page: the picture of picture.ts on a canvas, and the
// finger. A tap on a human of the level takes that one over, one on a button does what it says.
import type { PagePanel, PagePanels, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { Sheet } from "../../shared/sheet.ts";
import { groundPixels } from "../art.ts";
import { openPanels } from "../panels.ts";
import type { GroundView, HumansViews, LevelView, PictureView } from "../panels.ts";
import { KeptPart } from "../../shared/sentonce.ts";
import { drawMap, drawRest, groundAt, hit, layout, restKey, shown } from "../picture.ts";
import type { Layout, Picture } from "../picture.ts";

const STYLE = `
  .the-humans { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .the-humans canvas { display: block; cursor: pointer; }
  .the-humans .note { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; font-size: calc(var(--mm) * 5.2); line-height: 1.4; }
  .the-humans [hidden] { display: none !important; }
`;
const NOTE = "The level shows here while you play one.";

/** What came as base64, as numbers again; null when it is not whole. */
export function pictureFrom(one: PictureView): Picture | null {
  const px = base64ToBytes(one.px);
  return px && px.length === one.w * one.h ? { w: one.w, h: one.h, px } : null;
}
export function groundFrom(g: GroundView): Uint32Array | null {
  const words = (text: string) => {
    const bytes = base64ToBytes(text);
    return bytes && Uint16Array.from({ length: bytes.length >> 1 }, (_, i) => (bytes[i * 2] << 8) | bytes[i * 2 + 1]);
  };
  const tiles = base64ToBytes(g.tiles),
    far = words(g.far),
    near = words(g.near);
  return tiles && far && near && groundPixels({ tiles, far, near, colours: g.colours, sky: g.sky });
}

interface State {
  box: HTMLElement;
  canvas: HTMLCanvasElement;
  note: HTMLElement;
  sheet: Sheet | null;
  at: Layout | null;
  dpr: number;
  /** The size the layout was made for. */
  made: string;
  rest: string;
  ground: { key: number; pixels: Uint32Array; made: string; part: string; sized: Uint32Array } | null;
  /** Pictures already read, by what they were sent as. */
  pictures: Map<string, Picture | null>;
  level: LevelView | null;
  tools: PanelTools | undefined;
  whole: KeptPart<GroundView>;
}
const states = new WeakMap<HTMLElement, State>();

function make(root: HTMLElement): State {
  const box = el("div", "the-humans"),
    canvas = el("canvas"),
    note = el("div", "note", NOTE);
  box.append(canvas, note);
  const s: State = {
    box,
    canvas,
    note,
    sheet: null,
    at: null,
    dpr: 1,
    made: "",
    rest: "",
    ground: null,
    pictures: new Map(),
    level: null,
    tools: undefined,
    whole: new KeptPart(),
  };
  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    const action = s.at && s.level && hit(s.level, s.at, (e.clientX - r.left) * s.dpr, (e.clientY - r.top) * s.dpr);
    if (action) s.tools?.act(action);
  });
  states.set(root, s);
  return s;
}

const levelPanel: PagePanel<HumansViews> = {
  id: "level",
  title: "Level",
  draw(root, views, size, tools) {
    const s = states.get(root) ?? make(root);
    if (!root.contains(s.box)) root.replaceChildren(s.box);
    s.tools = tools;
    const { level } = views;
    s.level = level;
    s.note.hidden = !!level;
    s.canvas.hidden = !level;
    const ground = level && views.ground && s.whole.of(views.ground, tools);
    if (!level || !ground) return;
    const dpr = globalThis.devicePixelRatio || 1;
    const w = Math.floor(size.width * dpr),
      h = Math.floor(size.height * dpr);
    if (w < 1 || h < 1) return;
    const made = [w, h, dpr, size.mm].join();
    if (!s.sheet || !s.at || s.made !== made) {
      s.sheet = new Sheet(w, h);
      s.at = layout(w, h, size.mm * dpr);
      s.dpr = dpr;
      s.made = made;
      s.rest = "";
      s.canvas.width = w;
      s.canvas.height = h;
      s.canvas.style.width = `${w / dpr}px`;
      s.canvas.style.height = `${h / dpr}px`;
    }
    const { sheet, at } = s;
    const now = shown(level, at);
    const part = [now.part.x, now.part.y, now.part.w].join();
    if (s.ground?.key !== ground.key || s.ground.made !== made || s.ground.part !== part) {
      const pixels = s.ground?.key === ground.key ? s.ground.pixels : groundFrom(ground);
      if (!pixels) return;
      s.ground = { key: ground.key, pixels, made, part, sized: groundAt(pixels, now) };
    }
    const ctx = s.canvas.getContext("2d");
    if (!ctx) return;
    // A level uses some dozens; another world has others.
    if (s.pictures.size > 400) s.pictures.clear();
    const read = (one: PictureView): Picture => {
      const key = `${one.w} ${one.px}`;
      let picture = s.pictures.get(key);
      if (picture === undefined) s.pictures.set(key, (picture = pictureFrom(one)));
      return picture ?? { w: 0, h: 0, px: new Uint8Array(0) };
    };
    const image = new ImageData(new Uint8ClampedArray(sheet.px.buffer), w, h);
    const key = `${ground.key} ${restKey(level)}`;
    const all = key !== s.rest;
    if (all) drawRest(sheet, level, at, ground.icons.map(read), ground.colours);
    drawMap(sheet, level, now, s.ground.sized, level.pictures.map(read), ground.colours);
    // The clock and the buttons change once a second at most; the level every time.
    if (all) ctx.putImageData(image, 0, 0);
    else ctx.putImageData(image, 0, 0, at.map.x, at.map.y, at.map.w, at.map.h);
    s.rest = key;
  },
};

export const pagePanels: PagePanels<HumansViews> = {
  oneScreenTabs: {},
  open: openPanels,
  style: STYLE,
  panels: [levelPanel],
};
