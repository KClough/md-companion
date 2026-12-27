// Ecco Jr.'s Map panel: what the level asks for along the top (the game's own pictures, a tick on
// each one done, and how many are left), then the level's map: the whole level, a long one in
// rows, or closer, following the dolphin. A wanted thing the
// game has had on its list is ringed where it last was. Browser only.

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { NO_MAP, picture } from "../../shared/eccomappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import type { IconView, JrViews } from "./find.ts";

/** About five console pictures across, with room above and below in a short panel. */
export function nearScale(width: number, height: number, square: number): number {
  return square * Math.min(width / 1600, height / 850);
}

/** A square of the map is 32 level pixels in a long level: its canvas is drawn this many times larger, with soft edges. */
const FINER = 4;
const soft = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function softened(small: HTMLCanvasElement): HTMLCanvasElement {
  let large = soft.get(small);
  if (!large) {
    large = document.createElement("canvas");
    large.width = small.width * FINER;
    large.height = small.height * FINER;
    const ctx = large.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, large.width, large.height);
    soft.set(small, large);
  }
  return large;
}

/** The line beside the task pictures. */
export function leftLine(left: number, total: number): string {
  if (total === 0) return "";
  if (left === 0) return "All found";
  return `${left} left`;
}

export const FIND_STYLE = `
  .eccomap.jr { gap: calc(1.2 * var(--mm)); color: inherit; overflow: auto; line-height: 1.22; }
  .jr .note { color:inherit; font-size:1em; line-height:1.3; }
  .jr .find { display:flex; align-items:center; flex-wrap:wrap; gap: calc(2 * var(--mm)); }
  .jr .find strong { font-size: 1.15em; }
  .jr .task { position:relative; display:flex; align-items:center; justify-content:center; width: calc(13 * var(--mm)); height: calc(11 * var(--mm)); background:#0b1830; border:2px solid #d8b24a; }
  .jr .task canvas { position:static; width: calc(11 * var(--mm)); height:auto; background:none; image-rendering: pixelated; }
  .jr .task.done canvas { opacity:.35; }
  .jr .task.done::after { content:"\\2713"; position:absolute; right:.1em; bottom:-.1em; font-size:1.5em; font-weight:bold; color:#7dff8a; text-shadow:0 0 3px #000; }
  .jr .chart { position:relative; flex: 1 0 calc(20 * var(--mm)); overflow:hidden; }
  .jr .chart canvas { position:absolute; inset:0; }
  .jr .actions { display:flex; gap:calc(1.2 * var(--mm)); flex-wrap:wrap; align-items:stretch; }
  .jr .actions button { flex:1 1 auto; min-height:calc(12 * var(--mm)); color:inherit; font:inherit; text-transform:inherit; padding:.15em .4em; background:#162843; border:2px solid #5180ac; }
  .jr .actions button[aria-pressed=true] { border-color:currentColor; }
`;

const drawn = new Map<string, HTMLCanvasElement>();

/** A task picture as a canvas, one canvas pixel a game pixel. */
function iconCanvas(icon: IconView): HTMLCanvasElement {
  const kept = drawn.get(icon.pixels);
  if (kept) return kept;
  const c = document.createElement("canvas");
  c.width = icon.width;
  c.height = icon.height;
  const ctx = c.getContext("2d")!;
  const image = ctx.createImageData(icon.width, icon.height);
  for (let i = 0; i < image.data.length; i++) image.data[i] = parseInt(icon.pixels.slice(i * 2, i * 2 + 2), 16);
  ctx.putImageData(image, 0, 0);
  if (drawn.size > 64) drawn.clear();
  drawn.set(icon.pixels, c);
  return c;
}

function build() {
  const box = document.createElement("div");
  box.className = "eccomap jr";
  box.innerHTML = `<div class="find"><strong>Find</strong><span class="tasks"></span><span class="left"></span></div>
    <div class="chart"><canvas></canvas></div>
    <div class="actions"><button type="button" title="Follow the dolphin">Follow</button><button type="button" title="Whole level">Level</button></div>`;
  const find = box.querySelector<HTMLElement>(".find")!;
  const tasks = box.querySelector<HTMLElement>(".tasks")!;
  tasks.style.display = "contents";
  const chart = box.querySelector<HTMLElement>(".chart")!;
  const canvas = chart.querySelector("canvas")!;
  const [follow, level] = box.querySelectorAll("button");
  const vp = new ArtMapCanvas(canvas);
  let whole = true;
  let latest: JrViews;
  let size: PanelSize;
  const paint = () => {
    const { map: v, find: f } = latest;
    if (!v.on) return;
    const width = chart.clientWidth;
    const height = chart.clientHeight;
    if (!width || !height) return;
    const sq = v.square / FINER;
    const land = softened(picture(box, v));
    const scale = whole ? "fit" : Math.max(nearScale(width, height, sq), Math.min(width / land.width, height / land.height));
    follow.setAttribute("aria-pressed", String(!whole));
    level.setAttribute("aria-pressed", String(whole));
    vp.update({
      areaKey: `${v.levelWidth}x${v.levelHeight}:${v.width}x${v.height}`,
      picture: land,
      viewW: width,
      viewH: height,
      baseScale: scale,
      // Give fingers time to browse while swimming. A change of mode starts at the new scale.
      holdMs: vp.state().defaultMode === scale ? 4500 : undefined,
      // A long level is shown whole in rows.
      fold: whole,
      target: v.at ? { x: v.at.x / sq, y: v.at.y / sq } : null,
      overlay(o) {
        const { ctx, dpr } = o;
        if (v.screen) {
          const a = o.toCanvas(v.screen.x / sq, v.screen.y / sq);
          const k = (o.scale * dpr) / sq;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(1, Math.round(dpr));
          ctx.strokeRect(a.x, a.y, v.screen.width * k, v.screen.height * k);
        }
        for (const m of f.marks) {
          const pt = o.toCanvas(m.x / sq, m.y / sq);
          const r = Math.round(4 * size.mm * dpr);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(11,24,48,.85)";
          ctx.fill();
          ctx.strokeStyle = "#ffe14a";
          ctx.lineWidth = Math.max(2, Math.round(0.6 * size.mm * dpr));
          ctx.stroke();
          const icon = f.icons[String(m.picture)];
          if (icon) {
            const c = iconCanvas(icon);
            const k = (r * 1.5) / Math.max(c.width, c.height);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(c, pt.x - (c.width * k) / 2, pt.y - (c.height * k) / 2, c.width * k, c.height * k);
          }
        }
        if (v.at) {
          const pt = o.toCanvas(v.at.x / sq, v.at.y / sq);
          drawArrow(ctx, pt.x, pt.y, v.at.angle, Math.round((whole ? 3.6 : 5.5) * size.mm * dpr));
        }
      },
    });
  };
  // The first drawing takes the new scale, the second folds or unfolds the rows: the dolphin may be at rest.
  const show = (all: boolean) => {
    whole = all;
    paint();
    paint();
    vp.zoomTo("default");
  };
  follow.onclick = () => {
    show(false);
  };
  level.onclick = () => {
    show(true);
  };
  return {
    box,
    update(views: JrViews, room: PanelSize) {
      latest = views;
      size = room;
      const f = views.find;
      // The pictures themselves: those sent while the level fades in are black, and come again in their colours.
      const shown = f.tasks.map((t) => `${t.picture}${t.done ? "d" : ""}${f.icons[String(t.picture)]?.pixels ?? ""}`).join(",");
      if (drewAlready(box, [views.map, shown, f.left, f.total, f.marks], room)) return;
      find.hidden = f.tasks.length === 0 && f.total === 0;
      tasks.replaceChildren(
        ...f.tasks.map((t) => {
          const cell = document.createElement("span");
          cell.className = t.done ? "task done" : "task";
          cell.title = t.done ? "Found" : "Still to find";
          const icon = f.icons[String(t.picture)];
          if (icon) {
            const c = document.createElement("canvas");
            c.width = icon.width;
            c.height = icon.height;
            c.getContext("2d")!.drawImage(iconCanvas(icon), 0, 0);
            cell.append(c);
          }
          return cell;
        }),
      );
      box.querySelector(".left")!.textContent = leftLine(f.left, f.total);
      paint();
    },
  };
}

const panels = new WeakMap<HTMLElement, ReturnType<typeof build>>();
export const findMap: PagePanel<JrViews> = {
  id: "map",
  title: "Map",
  draw(root, views, size) {
    if (!views.map.on) {
      if (!root.querySelector(".eccomap .note")) {
        const box = document.createElement("div");
        const note = document.createElement("div");
        box.className = "eccomap jr";
        note.className = "note";
        note.textContent = NO_MAP;
        box.append(note);
        root.replaceChildren(box);
      }
      return;
    }
    let panel = panels.get(root);
    if (!panel || panel.box.parentElement !== root) {
      panel = build();
      panels.set(root, panel);
      root.replaceChildren(panel.box);
    }
    panel.update(views, size);
  },
};
