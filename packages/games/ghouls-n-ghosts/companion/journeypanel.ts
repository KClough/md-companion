// The journey map as the panels' first page: the game's own picture of the way, its marker at the stage and half the
// game holds, drawn a whole number of screen pixels to each of its pixels.
import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { RECTANGLES, type JourneyData } from "../journey.ts";
import type { Views } from "../panels.ts";

/** The picture: as far as the way reaches, and its rows. The way lies between lines 24 and 184. */
const WIDE = 624;
const HIGH = 192;
const MIDDLE = 104;
/** The least of it shown across and down, the game showing 320: a little closer in than the game. */
const [VIEW_ACROSS, VIEW_DOWN] = [240, 168];
/** The marker: four tiles of the map's own, in the status display's line. */
const MARKER = 0xa4;

let drawn: { key: string; picture: HTMLCanvasElement; marker: HTMLCanvasElement } | null = null;

function canvas(width: number, height: number): HTMLCanvasElement {
  const made = document.createElement("canvas");
  made.width = width;
  made.height = height;
  return made;
}

function paint(data: JourneyData): { picture: HTMLCanvasElement; marker: HTMLCanvasElement } | null {
  if (drawn?.key === data.art) return drawn;
  const art = base64ToBytes(data.art);
  const table = base64ToBytes(data.table);
  if (!art || !table) return null;
  const tile = (ctx: CanvasRenderingContext2D, entry: number, x: number, y: number, line: number) => {
    for (let p = 0; p < 64; p++) {
      const across = entry & 0x800 ? 7 - (p & 7) : p & 7;
      const down = entry & 0x1000 ? 7 - (p >> 3) : p >> 3;
      const byte = art[(entry & 0x7ff) * 32 + down * 4 + (across >> 1)]!;
      const colour = across & 1 ? byte & 15 : byte >> 4;
      if (!colour) continue;
      ctx.fillStyle = data.colours[line * 16 + colour]!;
      ctx.fillRect(x + (p & 7), y + (p >> 3), 1, 1);
    }
  };
  const picture = canvas(WIDE, HIGH);
  const marker = canvas(16, 16);
  const ctx = picture.getContext("2d");
  const small = marker.getContext("2d");
  if (!ctx || !small) return null;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, WIDE, HIGH);
  let at = 0;
  for (const [across, down, place] of RECTANGLES)
    for (let y = 0; y < down; y++)
      for (let x = 0; x < across; x++, at += 2)
        tile(ctx, (table[at]! << 8) | table[at + 1]!, ((place & 0xff) >> 1) * 8 + x * 8, ((place >> 8) + y) * 8, 1);
  // A sprite of two by two tiles runs down its columns.
  for (let i = 0; i < 4; i++) tile(small, MARKER + i, (i >> 1) * 8, (i & 1) * 8, 0);
  drawn = { key: data.art, picture, marker };
  return drawn;
}

const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export const journey: PagePanel<Views> = {
  id: "journey",
  title: "Map",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".gg.journey");
    if (!box) {
      box = el("div", "gg journey");
      root.replaceChildren(box);
    }
    if (drewAlready(box, [views.game?.stage, views.game?.half, views.map?.art], size)) return;
    const { game, map } = views;
    const mark = game && game.half < 2 ? map?.marks[game.stage * 2 + game.half] : null;
    const pictures = mark && map ? paint(map) : null;
    if (!mark || !pictures) {
      box.replaceChildren(el("div", "", "The journey map appears here during play."));
      return;
    }
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const k = Math.max(1, Math.floor(Math.min((size.width * dpr) / VIEW_ACROSS, (size.height * dpr) / VIEW_DOWN)));
    const across = Math.max(16, Math.min(WIDE, Math.floor((size.width * dpr) / k)));
    const down = Math.max(16, Math.min(HIGH, Math.floor((size.height * dpr) / k)));
    const [x, y] = mark;
    const left = within(x + 8 - (across >> 1), 0, WIDE - across);
    const top = within(within(MIDDLE - (down >> 1), y + 16 - down, y), 0, HIGH - down);
    const view = canvas(across, down);
    view.style.width = `${(across * k) / dpr}px`;
    view.style.height = `${(down * k) / dpr}px`;
    const ctx = view.getContext("2d");
    ctx?.drawImage(pictures.picture, -left, -top);
    ctx?.drawImage(pictures.marker, x - left, y - top);
    box.replaceChildren(view);
  },
};
