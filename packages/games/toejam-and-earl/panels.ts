// ToeJam & Earl: companion observer for the panels. Pure.
//
// Keeps the map of every level: the ground as it was when a player was last there and which squares
// were seen (from the players' picture and the game's own visited/revealed cover bits, which it holds
// for all levels). A level is known again by its seed, so a new game starts with an empty map while an
// older position, loaded again, finds its levels as they were. Unseen squares never reach the panel.

import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { rememberArtPicture } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { decodeRuns, encodeRuns, KEEP_EVERY_MS } from "../shared/keptmap.ts";
import {
  BUCK,
  CACTUS,
  FIRST_FOOD,
  FOOD_TABLE,
  FOODS,
  folkOf,
  foodRows,
  helpersAbove,
  kindsOn,
  livesOn,
  MAILBOX,
  nearFolk,
  PALM,
  SHIP_PIECE,
  TREE,
  cellAt,
  FOLK,
  type FolkView,
  type FoodRow,
} from "./folk.ts";
import {
  CELL_GROUND,
  CELL_UNSEEN,
  HIDDEN_PATH,
  LEVEL_ZERO_HOLE,
  MAP_CELLS,
  MAP_COLS,
  MAP_ROWS,
  RAM,
  classifyTile,
  coverBitCount,
  coverSeen,
  landShapes,
  readPlayState,
  SCREEN_H,
  SCREEN_W,
  viewportCells,
} from "./level.ts";

import { wrapPictures } from "./sprites.ts";
import { readPresents, readStatus, STATUS_RAM, type PresentsView, type StatusView } from "./status.ts";

export interface Marker {
  /** Fractional cell position in the 19 x 26 grid. */
  x: number;
  y: number;
  level: number;
}

export type MarkKind = "lift" | "present" | "buck" | "food" | "bad" | "tree" | "cactus" | "piece" | "hole" | "foe" | "friend";
export interface Mark {
  kind: MarkKind;
  /** The game's pixels. */
  x: number;
  y: number;
}

/** What a player asked to be told, each at a tap; all off at first, and kept. */
export interface Guide {
  /** What is in the unknown presents. */
  inside: boolean;
  /** Ship piece, hidden paths and secret places on the map. */
  secrets: boolean;
  /** Who lives on the next level up. */
  above: boolean;
  /** The way to Level 0. */
  zero: boolean;
}
export const QUIET: Guide = { inside: false, secrets: false, above: false, zero: false };

/** What the panels ask for: a tap on one of the guide's buttons, or a look at another level (null: back to where you are). */
export type Action = { guide: Partial<Guide> } | { look: number | null };

/** The level the map shows: the one played, or another one visited. */
export interface LookView {
  level: number;
  /** Every level visited in this game, lowest first. */
  levels: number[];
  /** One character a square: 0 unseen, else the square's map word (its low 13 bits) + $100. */
  land: string;
  marks: Mark[];
  /** Squares of hidden paths, when asked for. */
  hidden?: number[];
}

/** The panels' storage keys: the shapes of the land (level.ts landShapes), the wrappings' pictures (sprites.ts wrapPictures). */
export const SHAPES_KEY = "toejam-land.bin";
export const WRAPS_KEY = "toejam-wrappings.bin";

export interface MapView {
  /** Level number (0..26), or null while on title/menus. */
  level: number | null;
  columns: number;
  rows: number;
  /**
   * 19 * 26 characters, each '0' (unseen), '1' (open space), '2' (ground), or '3' (water).
   * Unseen cells are always '0'; terrain not yet seen never reaches the panel.
   */
  cells: string;
  /** Number of seen ground cells on the current level. */
  seenGround: number;
  p1: Marker | null;
  p2: Marker | null;
  presents: PresentsView | null;
  status: StatusView | null;
  /** The status bar's look, for the Game theme (gamestyle.ts); null until it has been read. */
  gameStyle: GameStyleView | null;
  guide: Guide;
  look: LookView | null;
  folk: FolkView | null;
  food: FoodView | null;
  /** The page the game calls for now: the presents while a player has the list open, the map when it is closed again. */
  calls: "presents" | "map" | null;
  /** The console button that acts (run, throw, sneak): the game's own setting can change A and C round. */
  action: "A" | "C";
}

export interface FoodView {
  /** What each food gives, best first. */
  rows: FoodRow[];
  /** Food seen lying on the level, for each player: item numbers 0..15. */
  here: { player: 1 | 2; food: number[] }[];
}

/** What was kept before every level was. */
const OLD_RECORD = "seen-level.json";
const GUIDE_RECORD = "guide.json";
const recordOf = (level: number): string => `level-${level}.json`;
const CHAR_ZERO = 48;
const ITEM_BANKS = [0xdae2, 0xdbe2] as const;
const DROPPED = 0xdce6;
const ITEMS = 32;
const LIFTS = 0xda4a;
/** What the game has noted as taken, four bytes a level, the first thing the highest bit. */
const TAKEN = 0xdde8;
const SPLIT_H = SCREEN_H >> 1;
/** On Level 1 the first four presents lie on the way, the others on islands across the water. */
const FAR_PRESENTS = 4;

interface Item {
  slot: number;
  kind: number;
  x: number;
  y: number;
}

/** One level as it was when a player was last on it. */
interface KeptLevel {
  level: number;
  seed: number;
  words: number[];
  seen: Uint8Array;
  items: Item[];
  lifts: { x: number; y: number }[];
  piece: { x: number; y: number } | null;
}

function emptyView(): MapView {
  return {
    level: null,
    columns: MAP_COLS,
    rows: MAP_ROWS,
    cells: "",
    seenGround: 0,
    p1: null,
    p2: null,
    presents: null,
    status: null,
    gameStyle: null,
    guide: QUIET,
    look: null,
    folk: null,
    food: null,
    calls: null,
    action: "A",
  };
}

const json = (bytes: Uint8Array | null): unknown => {
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
};
const bytesOf = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

function unpackLevel(value: unknown): KeptLevel | null {
  const v = value as Partial<Omit<KeptLevel, "seen"> & { seen: number[] }> | null;
  if (!v || !Number.isInteger(v.level) || !Number.isInteger(v.seed) || !Array.isArray(v.words) || v.words.length !== MAP_CELLS) return null;
  const seen = decodeRuns(v.seen, MAP_CELLS, 1);
  if (!seen || !Array.isArray(v.items) || !Array.isArray(v.lifts)) return null;
  return { level: v.level!, seed: v.seed!, words: v.words, seen, items: v.items, lifts: v.lifts, piece: v.piece ?? null };
}

/** Which squares were seen on the one level kept by an earlier version. */
function oldLevel(value: unknown): { level: number; seen: Uint8Array } | null {
  const v = value as { level?: number; runs?: unknown } | null;
  if (!v || !Number.isInteger(v.level)) return null;
  const seen = decodeRuns(v.runs, MAP_CELLS, 1);
  return seen ? { level: v.level!, seen } : null;
}

const isTaken = (ram: Uint8Array, level: number, slot: number): boolean =>
  slot < 28 && (ram[TAKEN + level * 4 + (slot >> 3)] & (0x80 >> (slot & 7))) !== 0;

function markOf(rom: Uint8Array, kind: number): MarkKind | null {
  if (kind < 28) return "present";
  if (kind === BUCK) return "buck";
  if (kind === TREE || kind === PALM) return "tree";
  if (kind === CACTUS) return "cactus";
  if (kind < FIRST_FOOD || kind > BUCK) return null;
  return rom[FOOD_TABLE + kind - FIRST_FOOD] < 0x80 ? "food" : "bad";
}

export async function observer(
  store: PanelStore,
  now: () => number = Date.now,
  rom: Uint8Array | null = null,
): Promise<PageObserver<MapView>> {
  const kept = new Map<number, KeptLevel>();
  const changed = new Set<number>();
  let lastKept = 0;
  const lastCover = new Map<number, number>();
  let view = emptyView();
  let ver = "0";
  let gameStyle: GameStyleView | null = null;
  let styleVer = 0;
  let guide: Guide = { ...QUIET };
  let look: number | null = null;
  let playedOn: number | null = null;
  let calls: MapView["calls"] = null;
  let closedAt = 0;
  /** How far each Earthling was from each player at the last measure, and when that was taken. */
  let before = new Map<string, number>();
  let coming = new Set<string>();
  let beforeFrame = 0;

  const read = (key: string) => store.get(key).catch(() => null);
  for (const key of await store.keys("level-").catch(() => [])) {
    const one = unpackLevel(json(await read(key)));
    if (one) kept.set(one.level, one);
  }
  const old = oldLevel(json(await read(OLD_RECORD)));
  const wanted = json(await read(GUIDE_RECORD)) as Partial<Guide> | null;
  if (wanted) for (const k of Object.keys(QUIET) as (keyof Guide)[]) guide[k] = wanted[k] === true;
  const rows = rom ? foodRows(rom) : [];
  if (rom) {
    for (const [key, bytes] of [
      [SHAPES_KEY, landShapes(rom)],
      [WRAPS_KEY, wrapPictures(rom)],
    ] as const) {
      rememberArtPicture(key, bytes);
      void store.set(key, bytes).catch(() => {});
    }
  }

  const seedOf = (ram: Uint8Array, level: number): number => (level < 26 ? u16(ram, RAM.levelSeeds + level * 2) : 0);

  function keep(all = false): void {
    if (!changed.size || (!all && now() - lastKept < KEEP_EVERY_MS)) return;
    lastKept = now();
    for (const level of changed) {
      const k = kept.get(level);
      if (k) void store.set(recordOf(level), bytesOf({ ...k, seen: encodeRuns(k.seen) })).catch(() => {});
    }
    changed.clear();
  }

  /** The record of the level a player stands on, made or emptied when this is another game's. */
  function levelNow(ram: Uint8Array, level: number): KeptLevel {
    const seed = seedOf(ram, level);
    let k = kept.get(level);
    if (!k || k.seed !== seed) {
      const seen = !k && old?.level === level && old.seen ? old.seen.slice() : new Uint8Array(MAP_CELLS);
      k = { level, seed, words: new Array(MAP_CELLS).fill(0), seen, items: [], lifts: [], piece: null };
      kept.set(level, k);
    }
    return k;
  }

  /** Notes the ground, what lies on it and what is in the picture, for the level in `map` with the player in view. */
  function note(ram: Uint8Array, level: number, map: number, rect: { x0: number; y0: number; x1: number; y1: number }): void {
    const k = levelNow(ram, level);
    let edits = 0;
    for (let i = 0; i < MAP_CELLS; i++) {
      const word = u16(ram, map + i * 2);
      if (k.words[i] !== word) {
        k.words[i] = word;
        edits++;
      }
    }
    for (let r = Math.max(0, rect.y0); r <= Math.min(MAP_ROWS - 1, rect.y1); r++)
      for (let c = Math.max(0, rect.x0); c <= Math.min(MAP_COLS - 1, rect.x1); c++)
        if (!k.seen[r * MAP_COLS + c]) {
          k.seen[r * MAP_COLS + c] = 1;
          edits++;
        }
    for (const bank of ITEM_BANKS)
      for (let slot = 0; slot < ITEMS; slot++) {
        const a = bank + slot * 8;
        const kind = ram[a];
        if (kind === 0xff || ram[a + 1] !== level) continue;
        const at = k.items.findIndex((it) => it.slot === slot);
        const item = { slot, kind, x: u16(ram, a + 4), y: u16(ram, a + 6) };
        const was = k.items[at];
        if (was && was.kind === kind && was.x === item.x && was.y === item.y) continue;
        if (was) k.items[at] = item;
        else k.items.push(item);
        edits++;
      }
    for (let i = 0; i < 4; i++) {
      const a = LIFTS + i * 8;
      if (ram[a + 4] !== level || ram[a + 5] === 0x0b || ram[a + 5] === 0x0d) continue;
      const [x, y] = [u16(ram, a), u16(ram, a + 2)];
      if (k.lifts.some((l) => l.x === x && l.y === y)) continue;
      k.lifts.push({ x, y });
      edits++;
    }
    const piece = folkOf(ram, level).find((f) => f.kind === SHIP_PIECE);
    if (piece && !k.piece) {
      k.piece = { x: piece.x, y: piece.y };
      edits++;
    }
    if (edits) changed.add(level);
  }

  const seenOn = (ram: Uint8Array, k: KeptLevel, i: number): boolean =>
    k.seen[i] === 1 || coverSeen(ram, k.level, i % MAP_COLS, Math.floor(i / MAP_COLS));

  function lookAt(ram: Uint8Array, level: number, levels: number[]): LookView {
    const k = kept.get(level);
    if (!k) return { level, levels, land: "", marks: [] };
    const seen = new Uint8Array(MAP_CELLS);
    const codes = new Uint16Array(MAP_CELLS);
    for (let i = 0; i < MAP_CELLS; i++)
      if (seenOn(ram, k, i)) {
        seen[i] = 1;
        codes[i] = 0x100 + (k.words[i] & 0x1fff);
      }
    const marks: Mark[] = [];
    const onSeen = (x: number, y: number) => {
      const cell = cellAt(x, y, MAP_COLS, MAP_ROWS);
      return cell >= 0 && seen[cell] === 1;
    };
    const put = (kind: MarkKind | null, x: number, y: number) => {
      if (kind && onSeen(x, y)) marks.push({ kind, x, y });
    };
    if (rom) for (const it of k.items) if (!isTaken(ram, level, it.slot)) put(markOf(rom, it.kind), it.x, it.y);
    for (let i = 0; i < ITEMS; i++) {
      const a = DROPPED + i * 8;
      if (ram[a] < 28 && ram[a + 1] === level) put("present", u16(ram, a + 4), u16(ram, a + 6));
    }
    for (const l of k.lifts) put("lift", l.x, l.y);
    for (const f of folkOf(ram, level))
      if (f.awake && f.kind !== SHIP_PIECE) put(FOLK[f.kind].friend || f.kind === MAILBOX ? "friend" : "foe", f.x, f.y);
    if (!guide.secrets) return { level, levels, land: String.fromCharCode(...codes), marks };
    for (let i = 0; i < 10; i++)
      if (ram[STATUS_RAM.shipPieces + i] === level && level > 0 && k.piece) {
        marks.push({ kind: "piece", ...k.piece });
        break;
      }
    if (level === 1) {
      marks.push({ kind: "hole", ...LEVEL_ZERO_HOLE });
      // The presents on the islands across the water, which nothing in the game points to.
      for (const it of k.items)
        if (it.slot >= FAR_PRESENTS && it.kind < 28 && !isTaken(ram, 1, it.slot) && !onSeen(it.x, it.y))
          marks.push({ kind: "present", x: it.x, y: it.y });
    }
    const hidden = k.words.flatMap((w, i) => (w & HIDDEN_PATH ? [i] : []));
    return { level, levels, land: String.fromCharCode(...codes), marks, hidden };
  }

  function folkNow(frame: number, ram: Uint8Array, players: { player: 1 | 2; level: number }[]): FolkView | null {
    if (!rom) return null;
    if (frame < beforeFrame || frame - beforeFrame > 120) {
      before = new Map();
      coming = new Set();
    }
    const measure = frame - beforeFrame >= 30 || !before.size;
    const next = new Map<string, number>();
    const list = players.map(({ player, level }) => {
      const near = nearFolk(rom, ram, (player - 1) as 0 | 1, level, before);
      near.forEach((n) => {
        const key = `${player}:${n.slot}`;
        next.set(key, n.far);
        if (measure) {
          if (n.coming) coming.add(key);
          else coming.delete(key);
        } else n.coming = n.outside && coming.has(key);
      });
      return { player, level, near };
    });
    if (measure) {
      before = next;
      beforeFrame = frame;
    }
    const levels = [...new Set(players.map((p) => p.level))];
    const top = Math.max(...levels);
    return {
      players: list,
      levels: levels.map((l) => kindsOn(rom, ram, l)),
      ...(guide.above && top < 25 ? { above: livesOn(rom, top + 1), helpers: helpersAbove(rom, top) } : {}),
    };
  }

  let lastRam: Uint8Array | null = null;
  let lastFrame = 0;

  function make(frame: number, ram: Uint8Array): void {
    const play = readPlayState(ram);
    if (!play) {
      if (view.level !== null || view.gameStyle !== gameStyle) view = { ...emptyView(), gameStyle, guide };
      ver = `idle:${styleVer}`;
      playedOn = null;
      return;
    }
    const { level } = play;
    // A game begun anew on the same level has fewer squares of its map visited than a moment ago.
    for (const [l, k] of kept) {
      if (k.seed !== seedOf(ram, l)) continue;
      const bits = coverBitCount(ram, l);
      if ((bits === 0 && l !== level) || bits < (lastCover.get(l) ?? 0)) {
        if (k.seen.some((s) => s === 1)) {
          k.seen.fill(0);
          changed.add(l);
        }
      }
      lastCover.set(l, bits);
    }

    // While a level is being set up its camera still stands at the map's corner, with nobody in view.
    const inView = [play.p1, play.p2].some(
      (p) =>
        p.active && p.level === level && p.x >= play.camX && p.x < play.camX + SCREEN_W && p.y >= play.camY && p.y < play.camY + SCREEN_H,
    );
    if (inView) note(ram, level, RAM.p1Map, viewportCells(play.camX, play.camY, play.splitScreen));
    // The lower half of a split picture is the second player's, whose map lies beside the first one's.
    const second = play.splitScreen && play.p2.active && ram[RAM.p2MapLevel] === play.p2.level && u16(ram, RAM.p2Map) !== 0;
    if (second)
      note(ram, play.p2.level, RAM.p2Map, viewportCells(Math.max(0, play.p2.x - SCREEN_W / 2), Math.max(0, play.p2.y - SPLIT_H / 2), true));

    // Another level under the player's feet: the map comes back to it.
    if (playedOn !== level) {
      playedOn = level;
      look = null;
    }
    const levels = [...kept.values()]
      .filter((k) => k.seed === seedOf(ram, k.level) && (k.level === level || coverBitCount(ram, k.level) > 0 || k.level === 26))
      .map((k) => k.level)
      .filter((l) => l !== 26 || level === 26)
      .sort((a, b) => a - b);
    if (look !== null && !levels.includes(look)) look = null;

    const here = kept.get(level);
    const codes = new Uint16Array(MAP_CELLS).fill(CHAR_ZERO + CELL_UNSEEN);
    let seenGround = 0;
    if (here)
      for (let i = 0; i < MAP_CELLS; i++)
        if (seenOn(ram, here, i)) {
          const kind = classifyTile(here.words[i]);
          codes[i] = CHAR_ZERO + kind;
          if (kind === CELL_GROUND) seenGround++;
        }

    const marker = (p: typeof play.p1): Marker | null =>
      p.active ? { x: Math.round(p.cellX * 16) / 16, y: Math.round(p.cellY * 16) / 16, level: p.level } : null;
    const [one, two] = [play.p1.active, play.p2.active];
    const players = [
      ...(one ? [{ player: 1 as const, level: play.p1.level }] : []),
      ...(two ? [{ player: 2 as const, level: play.p2.level }] : []),
    ];

    const open = (one && ram[STATUS_RAM.listOpen] !== 0) || (two && ram[STATUS_RAM.listOpen + 1] !== 0);
    if (open) calls = "presents";
    else if (calls === "presents") {
      calls = "map";
      closedAt = frame;
    } else if (calls === "map" && (frame < closedAt || frame - closedAt > 120)) calls = null;

    view = {
      level,
      columns: MAP_COLS,
      rows: MAP_ROWS,
      cells: String.fromCharCode(...codes),
      seenGround,
      p1: marker(play.p1),
      p2: marker(play.p2),
      presents: readPresents(ram, one, two, guide.inside),
      status: readStatus(ram, one, two),
      gameStyle,
      guide,
      look: lookAt(ram, look ?? level, levels),
      folk: folkNow(frame, ram, players),
      food: {
        rows,
        here: players.map(({ player, level: l }) => {
          const k = kept.get(l);
          const food = k
            ? k.items.filter((it) => {
                const cell = cellAt(it.x, it.y, MAP_COLS, MAP_ROWS);
                return (
                  it.kind >= FIRST_FOOD &&
                  it.kind < FIRST_FOOD + FOODS.length &&
                  !isTaken(ram, l, it.slot) &&
                  cell >= 0 &&
                  seenOn(ram, k, cell)
                );
              })
            : [];
          return { player, food: [...new Set(food.map((it) => it.kind - FIRST_FOOD))].sort((a, b) => a - b) };
        }),
      },
      calls,
      action: ram[STATUS_RAM.swapped] ? "C" : "A",
    };
    ver = `${styleVer}:${JSON.stringify([view.cells, view.p1, view.p2, view.presents, view.status, guide, view.look, view.folk, view.food?.here, calls, view.action])}`;
    keep();
  }

  return {
    take(frame, ram, events) {
      for (const ev of events ?? []) {
        const style = gameStyleFromEvent(ev);
        if (style) {
          gameStyle = style;
          view = { ...view, gameStyle };
          styleVer++;
        }
      }
      if (!ram) return;
      lastRam = ram;
      lastFrame = frame;
      make(frame, ram);
    },
    views: () => view,
    version: () => ver,
    act(action) {
      const a = action as Partial<{ guide: Partial<Guide>; look: number | null }> | null;
      if (a?.guide) {
        guide = { ...guide };
        for (const k of Object.keys(QUIET) as (keyof Guide)[]) if (typeof a.guide[k] === "boolean") guide[k] = a.guide[k];
        void store.set(GUIDE_RECORD, bytesOf(guide)).catch(() => {});
      }
      if (a && "look" in a) look = typeof a.look === "number" && a.look !== playedOn ? a.look : null;
      if (lastRam) make(lastFrame, lastRam);
    },
    close: () => keep(true),
  };
}
