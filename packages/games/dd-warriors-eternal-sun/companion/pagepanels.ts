// The same party records as the PC column, plus the game's own survey.
import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { u16 } from "../../shared/bytes.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { partyView, DUNGEON_X, DUNGEON_Y, DUNGEON_FACING, PARTY } from "../panels.ts";
import { overhead } from "../wideview.ts";
import { CLOSED, MapBook } from "../companion.ts";
import type { Book } from "../companion.ts";
import { mapSettings } from "../guide.ts";
import { bookCss, bookPage } from "./mapbook.ts";
import type { LandNow } from "./mapbook.ts";
import { artPictureFromEvent, recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { LAND_STORE, landOfKey, samePicture } from "../landart.ts";
import { whereIs } from "../places.ts";
import { foundCard, kits, members, shopCard, shopFront } from "../compare.ts";
import type { Card, Kit } from "../compare.ts";
import { cardCss, drawCard } from "./comparecard.ts";
import { look } from "./panelstyle.ts";
import { comparePanel } from "../../shared/comparetable.ts";
import { frontTable, shopTable } from "./shopview.ts";
import type { ShopTable } from "./shopview.ts";

/** How long a find's card stays, in frames of play. */
export const FOUND_FRAMES = 900;
/** Frames between two tries to put a land picture into the storage after a write failed. */
const RETRY_FRAMES = 300;

export function survey(ram: Uint8Array) {
  const word = (i: number) => u16(ram, i);
  if (overhead(ram)) {
    // The body is at +8..15. Use only the inner 27 whole cells of the 224-pixel view.
    const left = (word(0x8648) + 7) >> 3,
      top = (word(0x864a) + 7) >> 3;
    const x = ((word(PARTY + 32) + 12) >> 3) - left,
      y = ((word(PARTY + 34) + 12) >> 3) - top;
    if (x < 0 || x >= 27 || y < 0 || y >= 27) return null;
    const cells = Array.from({ length: 27 * 27 }, (_, i) =>
      word(0x7000 + 2 * (((top + Math.floor(i / 27)) & 31) * 64 + ((left + (i % 27)) & 63))) & 0x8000 ? 0 : 16,
    );
    return { width: 27, height: 27, x, y, cells, facing: -1 };
  }
  // The game's automap ($11C62..$11D4C). Bit 4 is discovered floor.
  // The low digit in base three is the north edge, the next is west.
  // East and south are kept on the neighbouring square, even across a seam.
  const width = word(0xe22e),
    height = word(0xe230),
    x = word(DUNGEON_X) >> 3,
    y = word(DUNGEON_Y) >> 3;
  if (word(0xc6ca) !== 0xe234 || x >= width || y >= height || 0xcfde + 2 * width * height > DUNGEON_X) return null;
  const cells = Array.from({ length: width * height }, (_, i) => word(0xcfde + i * 2));
  if (!(cells[y * width + x] & 16) || cells.some((c) => c > 24 || (c & 15) > 8)) return null;
  return { width, height, x, y, cells, facing: word(DUNGEON_FACING) & 3 };
}
export function observe(ram: Uint8Array) {
  const party = partyView(ram);
  return { party, map: party.length ? survey(ram) : null };
}
type Views = ReturnType<typeof observe> & {
  gameStyle?: GameStyleView | null;
  book?: Book;
  card?: Card | null;
  /** In a shop, from the keeper's first word: its list, or the table for the thing under the hand. */
  compare?: ShopTable | null;
  /** A fight is on. */
  fight?: boolean;
  kit?: Kit[];
  land?: LandNow;
};
export function drawMap(ctx: CanvasRenderingContext2D, map: NonNullable<Views["map"]>, s: number) {
  const { width: w, height: h, cells, facing, x, y } = map;
  ctx.fillStyle = "#101620";
  ctx.fillRect(0, 0, w * s, h * s);
  for (let i = 0; i < cells.length; i++) {
    if (!(cells[i] & 16)) continue;
    const col = i % w,
      row = Math.floor(i / w),
      px = col * s,
      py = row * s;
    ctx.fillStyle = "#486568";
    ctx.fillRect(px, py, s, s);
    const edge = (kind: number, dx: number, dy: number, vertical: boolean) => {
      if (!kind) return;
      const t = Math.max(1, Math.round(s / 8));
      ctx.fillStyle = kind === 2 ? "#efab50" : "#efe4c7";
      ctx.fillRect(px + dx * (s - t), py + dy * (s - t), vertical ? t : s, vertical ? s : t);
    };
    const here = cells[i] & 15;
    edge(here % 3, 0, 0, false);
    edge(Math.floor(here / 3), 0, 0, true);
    edge((cells[(i + w) % cells.length] & 15) % 3, 0, 1, false);
    edge(Math.floor((cells[row * w + ((col + 1) % w)] & 15) / 3), 1, 0, true);
  }
  ctx.save();
  ctx.translate((x + 0.5) * s, (y + 0.5) * s);
  ctx.fillStyle = "#ffdc62";
  if (facing < 0) ctx.fillRect(-s * 0.44, -s * 0.44, s * 0.88, s * 0.88);
  else {
    ctx.rotate((facing * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -0.46 * s);
    ctx.lineTo(0.39 * s, 0.38 * s);
    ctx.lineTo(0, 0.2 * s);
    ctx.lineTo(-0.39 * s, 0.38 * s);
    ctx.fill();
  }
  ctx.restore();
}
/** The ground close by, or the squares found on this floor, with the line that says what the colours are. */
function drawNear(into: HTMLElement, map: NonNullable<Views["map"]>, size: PanelSize) {
  const canvas = el("canvas"),
    s = fitSquares(canvas, map.width, map.height, { width: size.width, height: size.height - 28 * size.mm }, size.mm, 10);
  into.append(
    el(
      "b",
      "",
      map.facing < 0
        ? "Nearby ground"
        : "Dungeon   ·   " + ["North", "East", "South", "West"][map.facing] + "   ·   " + map.x + ", " + map.y,
    ),
    canvas,
    el(
      "small",
      "",
      map.facing < 0
        ? "Gold marks the leader. Green ground is open terrain."
        : "Gold points ahead. Green: found floor. Ivory: walls. Amber: special edges.",
    ),
  );
  drawMap(canvas.getContext("2d")!, map, s);
}
/** The land's pictures and the party's place on it, when it stands above ground. */
function landNow(ram: Uint8Array, art: LandNow["art"]): LandNow {
  const at = whereIs(ram);
  return { art: { ...art, kept: { ...art.kept } }, at: at?.kind === "land" ? { px: at.px, py: at.py } : null };
}
/** An enemy is on the screen: a fight, from its first moment to its last. */
const FIGHT = 0x8f40;

/** How much of a member's small print is left out, in turn: the next level's spells, the bag's names, the bag, the spells' names. */
const FULL = 0;
const LEAST = 4;
/**
 * A member's lines on the Party panel: what they fight with and its figures, large, and
 * under it in small print their spells and what lies in the bag to no use. `less` takes words away, so that
 * the whole party stands on one page.
 */
export function kitLines(k: Kit, less = FULL): { weapon: string; figures: string; more: string } {
  const figures = k.weapon ? `Hit ${k.toHit} · Damage ${k.damage}` : "";
  const more: string[] = [];
  if (k.holds) more.push(`Spells ${k.prepared.length} of ${k.holds}${k.prepared.length && less < 4 ? `: ${k.prepared.join(", ")}` : ""}`);
  if (k.nextSpells && less < 1) more.push(`Next level: ${k.nextSpells} more ${k.nextSpells === 1 ? "spell" : "spells"}`);
  if (k.spare.length && less < 3) more.push(less < 2 ? `No use in the bag: ${k.spare.join(", ")}` : `No use in the bag: ${k.spare.length}`);
  return { weapon: k.weapon || "No weapon in hand", figures, more: more.join(" · ") };
}
function box(root: HTMLElement) {
  if (!root.firstElementChild) root.append(el("div", "wotes"));
  return root.firstElementChild as HTMLElement;
}
/** One of the party: name, class and hit points, the bar, the weapon with its figures, and the small print. */
function memberRow(m: Views["party"][number], kit: Kit[] | undefined, less: number): HTMLElement {
  const row = el("section", "mate");
  const low = m.hp * 3 <= m.hpMax;
  const bar = el("i", low ? "low" : "");
  bar.style.width = `${Math.min(100, (100 * m.hp) / m.hpMax)}%`;
  const k = kit?.find((q) => q.name === m.name);
  const top = el("div", "who");
  const state = el("span", "hp", k ? `AC ${k.ac} · ` : "");
  state.append(el("span", low ? "low" : "", `HP ${m.hp}/${m.hpMax}`));
  top.append(el("strong", "", m.name), el("small", "", `${m.job} ${m.level}`), state);
  row.append(top, bar);
  if (k) {
    const lines = kitLines(k, less);
    const arms = el("div", "who");
    arms.append(el("span", "", lines.weapon), el("span", "hp", lines.figures));
    row.append(arms);
    if (lines.more) row.append(el("small", "", lines.more));
  }
  return row;
}
const [partyPage, mapPage] = (
  [
    {
      id: "party",
      title: "Party",
      draw(root, { party, kit }, size) {
        const b = box(root);
        if (drewAlready(b, [party, kit], size)) return;
        if (!party.length) {
          b.textContent = "Choose a party to begin.";
          return;
        }
        const over = () => b.scrollHeight > b.clientHeight + 1;
        // Words go, never letter size; where even that is not enough (a narrow column), all is said and the page scrolls.
        const rows = (words: number) => party.map((m) => memberRow(m, kit, words));
        let less = FULL;
        b.replaceChildren(...rows(less));
        while (less < LEAST && over()) b.replaceChildren(...rows(++less));
        if (over()) b.replaceChildren(...rows(FULL));
      },
    },
    {
      id: "map",
      title: "Map",
      draw(root, { map, book, card, land }, size, tools) {
        const b = box(root);
        // The card stands under the map, which keeps the room above it.
        size = { ...size, height: size.height - drawCard(root, b, card?.kind === "found" ? card : null, size) };
        const near = { view: map?.facing === -1 ? map : null, draw: (into: HTMLElement, room: PanelSize) => drawNear(into, map!, room) };
        if (bookPage(b, book ?? CLOSED, near, size, tools, land)) return;
        if (drewAlready(b, map, size)) return;
        b.replaceChildren();
        if (map) drawNear(b, map, size);
        else b.textContent = "No map in this scene.";
      },
    },
  ] satisfies PagePanel<Views>[]
).map((p) => look.wrap(p)) as [PagePanel<Views>, PagePanel<Views>];

/** The Shop page: one large table, the page alone, in the letters' own white. */
const shopPage = look.wrap<Views>(
  comparePanel<ShopTable>({ id: "shop", title: "Shop", tab: (view) => (view.kind === "sell" ? "Sell" : "Shop"), noDim: true }),
);

export const pagePanels: PagePanels<Views> = {
  open(setup) {
    let gameStyle: GameStyleView | null = null;
    const book = new MapBook(setup);
    const { rom } = setup;
    // The thing picked up last, until its time is over, a shop opens or play jumps.
    let found: { id: number; frame: number; bags: number[][]; by?: number } | null = null;
    /** Each record's bag at the last look, to tell who picked a thing up. */
    let bags: number[][] = [];
    /** The newest picture of the land the game has sent, for the castle and for the valley. */
    const art: LandNow["art"] = {};
    /** The key of the picture on its way into the storage, a side. */
    const writing: { castle?: string; valley?: string } = {};
    /** The frame a write that was owed was last looked for. */
    let owedAt = 0;
    /**
     * Puts a side's newest picture into the storage, for a panel on another page (a second screen,
     * a window of its own): it reads the picture there, and is told so only once the picture is in;
     * until then it keeps the one before. Nothing to do when it is in already or on its way.
     */
    const keepLand = (which: "castle" | "valley") => {
      const key = art[which];
      const bytes = key ? recallArtPicture(key) : null;
      if (!key || !bytes || !setup.store || art.kept?.[which] === key || writing[which] === key) return;
      writing[which] = key;
      void setup.store
        .set(LAND_STORE[which], bytes)
        .then(() => {
          if (art[which] === key) art.kept = { ...art.kept, [which]: key };
        })
        .catch(() => {})
        .finally(() => {
          if (writing[which] === key) writing[which] = undefined;
        });
    };
    return {
      observe(ram, frame) {
        const views = observe(ram);
        // A write that failed is tried again every few seconds of play: no further picture may come.
        if (frame !== undefined && Math.abs(frame - owedAt) >= RETRY_FRAMES) {
          owedAt = frame;
          keepLand("castle");
          keepLand("valley");
        }
        let card: Card | null = null;
        if (rom && views.party.length) {
          card = shopCard(rom, ram);
          if (card || frame === undefined || (found && (frame < found.frame || frame > found.frame + FOUND_FRAMES))) found = null;
          if (found) {
            const now = members(ram);
            const count = (bag: number[] | undefined, id: number) => (bag ?? []).filter((b) => b === id).length;
            const { id, bags: then } = found;
            found.by ??= now.find((m) => count(m.bag, id) > count(then[m.slot], id))?.slot;
            card = foundCard(rom, ram, id, found.by);
          }
          bags = [];
          for (const m of members(ram)) bags[m.slot] = m.bag;
        }
        return {
          ...views,
          gameStyle,
          book: book.observe(ram, frame),
          card,
          compare: rom && views.party.length ? (shopTable(card) ?? frontTable(shopFront(rom, ram))) : null,
          fight: views.party.length > 0 && ram[FIGHT] !== 0,
          kit: rom && views.party.length ? kits(rom, ram) : [],
          land: landNow(ram, art),
        };
      },
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        const picture = artPictureFromEvent(ev);
        const which = picture && landOfKey(picture.key);
        if (picture && which) {
          // The game builds a picture after every fade; one of the same land is the last one again.
          const had = art[which] ? recallArtPicture(art[which]) : null;
          const fresh = !(had && samePicture(had, picture.bytes));
          if (fresh) {
            rememberArtPicture(picture.key, picture.bytes);
            art[which] = picture.key;
          }
          keepLand(which);
        }
        if (ev.fields.did === "took") found = { id: Number(ev.fields.type), frame: ev.frame, bags };
        else if (ev.kind === "jump" || ["loaded", "new", "ended"].includes(ev.fields.did)) found = null;
        book.event(ev);
      },
      act: (action) => book.act(action),
    };
  },
  // The page follows the game: the Map while walking, the Shop in its place from a shop's first word
  // to Leave, the Party in a fight. A find's card stands under the map, which stays on show.
  context: {
    slot: "map",
    current: (views) => (views.compare ? shopPage : mapPage),
    focus: (views) => (views.fight ? "party" : "map"),
  },
  oneScreenTabs: { side: "left" },
  quick: { panel: "map", label: "Map", key: "n" },
  style:
    `
.wotes{font:calc(4 * var(--mm)) / 1.28 system-ui;color:#f1e6ce;overflow:auto;height:100%;font-variant-numeric:tabular-nums}
.wotes section{border-bottom:1px solid #475664;padding:.35em 0}
.wotes b{color:#ffdc83}
.wotes small{display:block;font-size:.85em;color:#bbd6dc}
.wotes .mate{padding:.14em 0 .16em;line-height:1.1}
.wotes .mate i{height:.2em;margin:.04em 0 .12em}
.wotes .who{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .6em}
.wotes .who strong{color:#ffdc83}
.wotes .who small{display:inline}
.wotes .who .hp{margin-left:auto}
.wotes .hp .low{color:#fc886a}
.wotes i{display:block;height:.23em;background:#67c19f;margin:.18em 0}
.wotes i.low{background:#fc886a}
.wotes canvas{display:block;margin:.4em auto}
` +
    bookCss +
    cardCss +
    look.css,
  dress: (p) => look.wrap(p),
  displaySettings: [look.display, ...mapSettings],
  panels: [partyPage, mapPage],
};
