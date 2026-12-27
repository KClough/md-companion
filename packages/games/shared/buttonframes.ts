// Keeps the lines of a game's own frame off the words of a button (panelstyle.ts draws the frame).
//
// A frame tile is 8 game pixels deep, and how much of it is drawn line differs from game to game: one
// row at the outside, or all eight. A button's height comes from the thumb and its letters from the
// screen, so on a low button a deep frame at the usual scale runs through the words. The buttons on
// show are therefore measured after they are drawn, and one whose words the lines would reach gets the
// same frame at the largest smaller whole scale that leaves them clear. A button with the room keeps
// its frame as it is. Where not even scale 1 fits, a plain line round the edge stands in for it.
//
// Only the drawn width of the frame changes: never a size, a letter or the place of anything.

import { base64ToBytes } from "./artmap.ts";
import { contrast } from "./gamestyle.ts";
import type { GameStyleView } from "./gamestyle.ts";

/** Device pixels between a frame's lines and the letters. */
export const LETTER_ROOM = 2;
/** Under this contrast with the window's colour a row is the frame's shade: it may come up to the letters, not cross them. */
const LINE_CONTRAST = 2;

/** How deep a frame's lines and shades reach into the button, in game pixels from the outside. */
export interface FrameDepth {
  lines: number;
  shades: number;
}

/** The deeper of a look's top and bottom edges (its nine-slice's middle column of tiles). */
export function frameDepth(style: Pick<GameStyleView, "frame" | "palette" | "back">): FrameDepth {
  const pixels = base64ToBytes(style.frame);
  if (pixels?.length !== 24 * 24) return { lines: 0, shades: 0 };
  const colours = style.palette.split(",");
  const at = (x: number, y: number) => colours[pixels[y * 24 + x]!] || style.back;
  // What the words stand on: the window's colour and whatever the fill tile holds.
  const inside = new Set([style.back]);
  for (let i = 0; i < 64; i++) inside.add(at(8 + (i % 8), 8 + (i >> 3)));
  const fill = at(12, 12);
  let lines = 0;
  let shades = 0;
  for (let depth = 1; depth <= 8; depth++)
    for (const y of [depth - 1, 24 - depth])
      for (let x = 8; x < 16; x++) {
        const colour = at(x, y);
        if (inside.has(colour)) continue;
        shades = depth;
        if (contrast(colour, fill) >= LINE_CONTRAST) lines = depth;
      }
  return { lines, shades };
}

/** Whether a frame at `scale` (device pixels to a game pixel) leaves letters clear that stand `gap` device pixels from the button's edge. */
export function framesClear(depth: FrameDepth, scale: number, gap: number): boolean {
  return depth.lines * scale + (depth.lines ? LETTER_ROOM : 0) <= gap && depth.shades * scale <= gap;
}

/** The scale a button's frame is drawn at: `usual` where it fits, else the largest whole one under it that does, else 0. */
export function clearScale(depth: FrameDepth, usual: number, gap: number): number {
  if (framesClear(depth, usual, gap)) return usual;
  for (let scale = Math.ceil(usual) - 1; scale >= 1; scale--) if (framesClear(depth, scale, gap)) return scale;
  return 0;
}

/** Device pixels between a button's edge and its letters, for one line of `size` letters in the middle of `height` device pixels. */
export function lineGap(height: number, size: number): number {
  // An em is 10 game pixels: one blank row, the 7 of a capital, the row of a small letter's tail and one blank (pixelfont.ts).
  return height / 2 - 4 * size;
}

interface Watch {
  selector: string;
  depth: FrameDepth;
  dpr: number;
  /** What a button was fitted for: anything else is measured again. */
  key: string;
  /** The panel's size and its font: a change lays the buttons out anew. */
  room?: string;
}

/**
 * The longest time in milliseconds between two fits while panels draw, to catch layout changes that nothing here
 * observes (an image that has loaded).
 */
const LOOK_AGAIN_MS = 1000;

const watches = new WeakMap<HTMLElement, { now: Watch; at: number; settled: () => boolean; run: () => void }>();
const fitted = new WeakMap<HTMLElement, string>();
/** Marks a button too low for the frame at any scale. */
export const LINE_MARK = "data-gs-line";

/**
 * Fits the framed buttons on `host` now, and again whenever a panel, the bar or the list draws new ones. Measuring
 * makes the browser lay the page out, and panels draw many times a second, so a draw that changed neither the page
 * nor the look measures nothing.
 */
export function keepFramesClear(host: HTMLElement, now: Watch): void {
  const known = watches.get(host);
  if (known) {
    const was = known.now;
    known.now = now;
    const same = was.key === now.key && was.room === now.room && was.selector === now.selector && was.dpr === now.dpr;
    if (!(known.settled() && same && performance.now() - known.at < LOOK_AGAIN_MS)) known.run();
    return;
  }
  if (typeof MutationObserver === "undefined") return;
  let stale = false;
  // The host's own style holds the look and the size. Every draw sets it, and `Watch` already covers both.
  const ours = (r: MutationRecord) => r.target === host && r.attributeName === "style";
  const entry = { now, at: 0, settled: () => !stale && observer.takeRecords().every(ours), run: () => {} };
  // A changed class or style (a map being dragged) waits for the next draw; any other change is fitted at once.
  const observer = new MutationObserver((records) => {
    if (records?.every(ours)) return;
    if (records?.every((r) => r.attributeName === "class" || r.attributeName === "style")) stale = true;
    else entry.run();
  });
  entry.run = () => {
    fitFrames(host, entry.now);
    // Discards the records of the widths just set.
    observer.takeRecords();
    stale = false;
    entry.at = performance.now();
  };
  watches.set(host, entry);
  // `hidden`: a list opens by losing it.
  observer.observe(host, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "class", "style"],
  });
  entry.run();
}

function fitFrames(host: HTMLElement, { selector, depth, dpr, key }: Watch): void {
  if (!depth.shades) return;
  // All reads, then all writes, so the page is laid out once however many buttons it has.
  const changed: { button: HTMLElement; gap: number; usual: number }[] = [];
  for (const button of host.querySelectorAll<HTMLElement>(selector)) {
    const gap = letterGap(button);
    if (gap === null) continue;
    const seen = `${key}|${Math.round(gap * dpr * 4)}`;
    if (fitted.get(button) === seen) continue;
    fitted.set(button, seen);
    changed.push({ button, gap: gap * dpr, usual: 0 });
  }
  for (const { button } of changed) {
    button.style.removeProperty("border-image-width");
    button.removeAttribute(LINE_MARK);
  }
  for (const one of changed) {
    const css = getComputedStyle(one.button);
    if (css.borderImageSource !== "none") one.usual = (Number.parseFloat(css.borderImageWidth) * dpr) / 8 || 0;
  }
  for (const { button, gap, usual } of changed) {
    if (!usual) continue;
    const scale = clearScale(depth, usual, gap);
    if (scale === usual) continue;
    if (scale) button.style.setProperty("border-image-width", `${(8 * scale) / dpr}px`);
    else button.setAttribute(LINE_MARK, "");
  }
}

/** CSS pixels from a button's top or bottom edge to its nearest letters, or null for one with no letters on show. */
function letterGap(button: HTMLElement): number | null {
  const box = button.getBoundingClientRect();
  if (!box.height) return null;
  const doc = button.ownerDocument;
  const words = doc.createTreeWalker(button, 4 /* text */);
  const range = doc.createRange();
  let gap = Number.POSITIVE_INFINITY;
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    if (!node.nodeValue?.trim() || !node.parentElement) continue;
    const em = Number.parseFloat(getComputedStyle(node.parentElement).fontSize) || 0;
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      const middle = (line.top + line.bottom) / 2;
      // A line cut off by the button is not on show.
      if (!line.width || middle < box.top || middle > box.bottom) continue;
      // The blank rows of an em; a font of tall letters has none under them.
      const under = line.height > em * 1.05 ? 0 : em / 10;
      gap = Math.min(gap, line.top + em / 10 - box.top, box.bottom - (line.bottom - under));
    }
  }
  return gap === Number.POSITIVE_INFINITY ? null : Math.max(0, gap);
}
