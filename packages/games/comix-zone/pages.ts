// The six comic pages as the ROM holds them: every page's size, its panels' rectangles, the exit
// arrows that lead from panel to panel and the items lying in them. Pure: a ROM in, plain data out.
//
// The ROM keeps a table of six pointers, one a page. A page's header is five pointers (the first
// to its tile map, which starts with the page's width and height in tiles), a count of panels and
// a pointer to each panel's record. A panel's record:
//   +0  left, top, right, bottom     words, in page pixels
//   +8  a word (not read here), the number of edge entries, the number of things, a word
//   +16 the edge entries, 4 bytes each (floors and walls; not read here)
//   then the things, 20 bytes each: a word of flags, x, y, a word, the address of the thing's
//   shape in a table in the ROM's first bank, a word that picks its behaviour, 8 bytes more
// An exit is a thing whose shape is one of the two arrows (across, down). The table is found by
// its form, and the arrows and items by the first panel of the first page, whose things were seen
// in play (an arrow to the right, then on the floor from the left iced tea, knife, dynamite), so
// the same reader serves every release.

export interface Exit {
  x: number;
  y: number;
  /** Which way the arrow points. */
  way: "left" | "right" | "down";
  /** The panel it leads to, or null for the arrow that ends the page. */
  to: number | null;
}

export interface FloorItem {
  x: number;
  y: number;
  /** The item's number as the game counts them: 2 dynamite, 3 super-hero fist, 4 iced tea, 5 knife, 6 grenade, 7 mystery item. */
  kind: number;
  /** True for an item the game keeps out of sight: nothing is drawn there and Down picks nothing up. */
  hidden: boolean;
}

export interface Panel {
  index: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  exits: Exit[];
  items: FloorItem[];
}

export interface Page {
  /** The page's size in pixels. */
  width: number;
  height: number;
  panels: Panel[];
}

export const PAGES = 6;
const MAX_PANELS = 32;
/**
 * The shapes of what can be picked up follow one another in the shape table: kinds 2 to 7. The two
 * shapes just before them (a crate with a warning sign, a hanging rope) are scenery.
 */
const FIRST_ITEM_KIND = 2;
const ITEM_KINDS = 8;

const u16 = (rom: Uint8Array, at: number): number => (rom[at] << 8) | rom[at + 1];
const u32 = (rom: Uint8Array, at: number): number => ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0;

/** True when `at` can be a page's header: an even address whose map has a believable size and panel count. */
function isHeader(rom: Uint8Array, at: number): boolean {
  if (at < 0x200 || at & 1 || at > rom.length - 0x40) return false;
  const map = u32(rom, at);
  if (map < 0x200 || map & 1 || map > rom.length - 8) return false;
  const columns = u16(rom, map);
  const rows = u16(rom, map + 2);
  const panels = u16(rom, at + 20);
  return columns > 0 && columns <= 256 && rows > 0 && rows <= 256 && panels > 0 && panels <= MAX_PANELS;
}

const tables = new WeakMap<Uint8Array, number>();
/** Where the ROM keeps its six page pointers, or -1 when it has no such table. */
export function pageTable(rom: Uint8Array): number {
  const known = tables.get(rom);
  if (known !== undefined) return known;
  let found = -1;
  for (let at = 0x200; at + PAGES * 4 <= rom.length; at += 2) {
    // A header lies well inside the ROM: most places fail on the first byte.
    if (rom[at] !== 0) continue;
    let run = 0;
    while (run < PAGES && isHeader(rom, u32(rom, at + run * 4))) run++;
    if (run === PAGES) {
      found = at;
      break;
    }
  }
  tables.set(rom, found);
  return found;
}

interface Thing {
  flags: number;
  x: number;
  y: number;
  shape: number;
}

/** The bit of a thing's flags that the hidden items carry and the ones in plain sight do not. */
const HIDDEN = 0x4000;

function things(rom: Uint8Array, record: number): Thing[] {
  const first = record + 16 + u16(rom, record + 10) * 4;
  const count = u16(rom, record + 12);
  const out: Thing[] = [];
  for (let i = 0; i < count; i++) {
    const at = first + i * 20;
    out.push({ flags: u16(rom, at), x: u16(rom, at + 2), y: u16(rom, at + 4), shape: u16(rom, at + 8) });
  }
  return out;
}

const record = (rom: Uint8Array, header: number, panel: number): number => u32(rom, header + 22 + panel * 4);

/** The shapes this ROM gives the arrow across and the iced tea, read from the first panel of the first page. */
function shapes(rom: Uint8Array, table: number): { across: number; tea: number } | null {
  const first = things(rom, record(rom, u32(rom, table), 0));
  const floor = first.slice(1).filter((t) => t.y === first[first.length - 1]?.y);
  if (first.length < 4 || floor.length !== 3) return null;
  const [tea, knife, dynamite] = [...floor].sort((a, b) => a.x - b.x).map((t) => t.shape);
  // One table entry an item: the knife is one after the tea, the dynamite two before it.
  if (knife - tea !== 4 || tea - dynamite !== 8) return null;
  return { across: first[0].shape, tea };
}

/** How far a point is from a rectangle (0 inside it). */
function distance(p: Panel, x: number, y: number): number {
  const dx = Math.max(p.left - x, 0, x - p.right);
  const dy = Math.max(p.top - y, 0, y - p.bottom);
  return Math.hypot(dx, dy);
}

const pagesOf = new WeakMap<Uint8Array, (Page | null)[]>();

/** Page `index` (0 to 5) of this ROM, or null when the ROM does not hold pages in this form. */
export function readPage(rom: Uint8Array, index: number): Page | null {
  const table = pageTable(rom);
  if (table < 0 || index < 0 || index >= PAGES) return null;
  let kept = pagesOf.get(rom);
  if (!kept) {
    kept = new Array<Page | null>(PAGES).fill(null);
    pagesOf.set(rom, kept);
  }
  if (kept[index]) return kept[index];
  const shape = shapes(rom, table);
  if (!shape) return null;
  const header = u32(rom, table + index * 4);
  const map = u32(rom, header);
  const count = u16(rom, header + 20);
  const panels: Panel[] = [];
  for (let i = 0; i < count; i++) {
    const at = record(rom, header, i);
    panels.push({
      index: i,
      left: u16(rom, at),
      top: u16(rom, at + 2),
      right: u16(rom, at + 4),
      bottom: u16(rom, at + 6),
      exits: [],
      items: [],
    });
  }
  for (const panel of panels) {
    for (const thing of things(rom, record(rom, header, panel.index))) {
      const kind = (thing.shape - (shape.tea - 16)) / 4;
      if (Number.isInteger(kind) && kind >= FIRST_ITEM_KIND && kind < ITEM_KINDS) {
        panel.items.push({ x: thing.x, y: thing.y, kind, hidden: (thing.flags & HIDDEN) !== 0 });
        continue;
      }
      const across = thing.shape === shape.across;
      if (!across && thing.shape !== shape.across - 4) continue;
      // An arrow stands at the edge it leaves by; the panel beyond that edge is where it leads.
      const middle = (panel.left + panel.right) / 2;
      const way = across ? (thing.x >= middle ? "right" : "left") : "down";
      const beyond =
        way === "right" ? [panel.right + 12, thing.y] : way === "left" ? [panel.left - 12, thing.y] : [thing.x, panel.bottom + 16];
      let to: number | null = null;
      let best = 24;
      for (const other of panels) {
        if (other === panel) continue;
        const d = distance(other, beyond[0], beyond[1]);
        if (d < best) {
          best = d;
          to = other.index;
        }
      }
      panel.exits.push({ x: thing.x, y: thing.y, way, to });
    }
  }
  const page: Page = { width: u16(rom, map) * 8, height: u16(rom, map + 2) * 8, panels };
  kept[index] = page;
  return page;
}

/**
 * The panels the hero must have been through to stand in `panel`: those on every way there from
 * the page's first panel. Where the page split and joined again, neither branch is named.
 */
export function surelyVisited(page: Page, panel: number): number[] {
  const ways: number[][] = [];
  const walk = (at: number, trail: number[]): void => {
    if (ways.length > 64 || trail.includes(at)) return;
    const next = [...trail, at];
    if (at === panel) {
      ways.push(next);
      return;
    }
    for (const exit of page.panels[at]?.exits ?? []) if (exit.to !== null) walk(exit.to, next);
  };
  walk(0, []);
  if (ways.length === 0) return [panel];
  return ways[0].filter((p) => ways.every((way) => way.includes(p)));
}
