import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { Explored, viewCells } from "../shared/explored.ts";
import { Keeper } from "../shared/keptmap.ts";
import { compareView, type Mw4Compare } from "./compare.ts";
import { GOAL_PLACES, GoalTracker, parseGoalAction, type GoalsView } from "./goals.ts";
import { nameFrom } from "./rooms.ts";
import { type AreaLeft, type Chest, chestsLeft, holds, insides, left, mayCome, roomPlan, type WayOut } from "./scripts.ts";
import { inventory, room } from "./status.ts";
import { DOOR_EVENT, LEAVING_EVENT } from "./watch.ts";

type Room = NonNullable<ReturnType<typeof room>>;
/** `door`: where Asha stood when she came into this room, while that is known for certain. */
export interface Way {
  mark: string;
  /** Asha's place at it, in pixels of the room. */
  x: number;
  y: number;
  /** Where it leads; null while the player has neither been there nor asked. */
  name: string | null;
  /** The game does not let her through yet. */
  shut: boolean;
}
export interface Thing {
  mark: string;
  x: number;
  y: number;
  text: string;
}
/** What the player has chosen to be shown, kept between sessions: ground not seen yet; chests and where every door leads. */
export interface MapChoice {
  land: boolean;
  secrets: boolean;
}
export type MapView = Room &
  MapChoice & {
    cells: string;
    door: { x: number; y: number } | null;
    /** The picture of this room, by its key, and whether the store has it for a page of its own. */
    art: { key: string; stored: boolean } | null;
    ways: Way[];
    things: Thing[];
    /** Where the next story step is, when it is in this room. */
    next: { x: number; y: number; title: string } | null;
  };
export type Views = {
  map: MapView | null;
  bag: ReturnType<typeof inventory>;
  goals: GoalsView | null;
  /** What the chests of each area still hold, once the player has asked for chests and doors. */
  chests?: AreaLeft[];
  /** What the choice on the console's screen changes (compare.ts); absent otherwise. */
  compare?: Mw4Compare;
};
const RECORD = "seen.rooms";
const GOALS_RECORD = "goals.json";
const CHOICE_RECORD = "map.json";
/** From here on the areas are the dungeons: where a door leads is part of the riddle there. */
const FIRST_DUNGEON = 12;
/** Frames the last room stays on the Map while the game is between rooms (a door takes about a hundred). */
const HOLD_FRAMES = 600;

// One symbol per 16-pixel block. A space is unseen. Classify on the host so
// neither the level layout nor off-screen block properties go to the panel.
function terrain(ram: Uint8Array, r: Room, seen: Explored) {
  const marks = seen.grid(r.key)?.cells;
  let cells = "";
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      if (!marks?.[y * r.width + x]) {
        cells += " ";
        continue;
      }
      const id = u16(ram, 2 * (y * r.stride + x)) & 1023;
      const flag = ram[0x6000 + id];
      cells += flag === 1 ? "#" : flag === 2 ? "|" : flag !== 0 ? "+" : id === 0 ? "." : ":";
    }
  return cells;
}

/** Asha's place at a way out: before a door, or on the ground beside the edge. */
function placeOf(ram: Uint8Array, r: Room, w: WayOut): { x: number; y: number } {
  if (w.by === "door") return { x: w.x, y: w.y - 16 };
  const solid = (x: number, y: number) => y >= r.height || ram[0x6000 + (u16(ram, 2 * (y * r.stride + x)) & 1023)] === 1;
  const within = (n: number, size: number) => Math.max(0, Math.min(size - 1, n));
  const half = w.long >> 1;
  if (w.by === "left" || w.by === "right") {
    const x = w.by === "left" ? 0 : r.width - 1;
    const top = within((w.y - half) >> 4, r.height);
    const foot = within((w.y + half) >> 4, r.height);
    for (let y = top; y <= foot; y++)
      if (!solid(x, y) && solid(x, y + 1) && (y === 0 || !solid(x, y - 1))) return { x: x * 16 + 8, y: y * 16 };
    return { x: x * 16 + 8, y: within(foot, r.height) * 16 };
  }
  const y = w.by === "up" ? 0 : r.height - 1;
  const middle = within(w.x >> 4, r.width);
  let best = middle;
  let far = Number.POSITIVE_INFINITY;
  for (let x = within((w.x - half) >> 4, r.width); x <= within((w.x + half) >> 4, r.width); x++)
    if (!solid(x, y) && Math.abs(x - middle) < far) {
      best = x;
      far = Math.abs(x - middle);
    }
  return { x: best * 16 + 8, y: y * 16 + 8 };
}

function waysOut(rom: Uint8Array, ram: Uint8Array, r: Room, cells: string, seen: Explored, choice: MapChoice): Way[] {
  const plan = roomPlan(rom, r.key).ways.filter((w) => mayCome(ram, w.when));
  const open = plan.filter((w) => holds(ram, w.when));
  const same = (a: WayOut, b: WayOut) => a.by === b.by && Math.abs(a.x - b.x) < 16 && Math.abs(a.y - b.y) < 16;
  const all = [...open, ...plan.filter((w) => !holds(ram, w.when) && !open.some((o) => same(o, w)))];
  const out: Way[] = [];
  for (const w of all) {
    const at = placeOf(ram, r, w);
    const cell = Math.min(r.height - 1, at.y >> 4) * r.width + Math.min(r.width - 1, at.x >> 4);
    if (cells[cell] === " " && !choice.land && !choice.secrets) continue;
    const known = r.key >> 16 < FIRST_DUNGEON || !!seen.grid(w.to) || choice.secrets;
    const chests = choice.secrets ? left(roomPlan(rom, w.to), ram).filter((c) => holds(ram, c.when)).length : 0;
    const name = nameFrom(r.key, w.to) + (chests ? (chests === 1 ? ", a chest" : `, ${chests} chests`) : "");
    out.push({ mark: "", ...at, name: known ? name : null, shut: !holds(ram, w.when) });
  }
  out.sort((a, b) => a.x - b.x || a.y - b.y);
  return out.map((w, i) => ({ ...w, mark: String.fromCharCode(65 + i) }));
}

function thingsLeft(rom: Uint8Array, ram: Uint8Array, key: number): Thing[] {
  const plan = roomPlan(rom, key);
  const here = left(plan, ram).filter((c) => holds(ram, c.when));
  // Where one chest can hold several things the player picks one of them.
  const inside = (c: Chest) =>
    [...new Set(plan.chests.filter((o) => o.flag === c.flag && holds(ram, o.when)).map((o) => insides(rom, o)))].join(" or ");
  return here
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((c, i) => ({
      mark: String(i + 1),
      x: c.x,
      y: c.y - 8,
      text: inside(c) + (c.roots ? ": press Up at the tree" : c.hidden ? " (hidden)" : ""),
    }));
}

function readChoice(kept: unknown): MapChoice {
  const k = (kept ?? {}) as Partial<MapChoice>;
  return { land: k.land === true, secrets: k.secrets === true };
}

function readJson(bytes: Uint8Array | null): unknown {
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export async function observer(
  store: PanelStore,
  now: () => number = Date.now,
  rom: Uint8Array | null = null,
): Promise<PageObserver<Views>> {
  const saved = await store.get(RECORD).catch(() => null);
  const seen = Explored.decode(saved ? new TextDecoder().decode(saved) : null);
  const keptGoals = await store.get(GOALS_RECORD).catch(() => null);
  const goals = new GoalTracker(readJson(keptGoals));
  const choice = readChoice(readJson(await store.get(CHOICE_RECORD).catch(() => null)));
  let picture: { key: string; room: number } | null = null;
  let stored = "";
  const keeper = new Keeper(
    {
      now,
      keep(value) {
        void store.set(RECORD, new TextEncoder().encode(String(value))).catch(() => {});
      },
    },
    () => seen.version,
    () => seen.encode(),
  );
  let current: Views = { map: null, bag: null, goals: null };
  let compare: Mw4Compare | null = null;
  let previous: number | null = null;
  let lastRam: Uint8Array | null = null;
  let entry: { key: number; x: number; y: number } | null = null;
  // In a door the room number changes before the room does, and then the layer leaves play while
  // it is redrawn: once the game's watcher has seen a door begin, the Map keeps the room Asha is
  // leaving until she is given back to the player, for as many frames as a door can take.
  let leftAt: number | null = null;
  function show(ram: Uint8Array, r: Room, door: { x: number; y: number } | null, bag: Views["bag"]): void {
    const cells = terrain(ram, r, seen);
    const story = goals.view(ram);
    const place = story.current && GOAL_PLACES[story.current.id];
    // Central Square is two rooms for the game, before and after the fight with the Queen.
    const at = place && (place[0] * 65536 + place[1] === r.key || (place[0] === 1 && place[1] === 9 && r.key === 65536 + 8));
    current = {
      map: {
        ...r,
        ...choice,
        cells,
        door,
        art: picture?.room === r.key ? { key: picture.key, stored: stored === picture.key } : null,
        ways: rom ? waysOut(rom, ram, r, cells, seen, choice) : [],
        things: rom && choice.secrets ? thingsLeft(rom, ram, r.key) : [],
        next: at ? { x: place[2], y: place[3] - 16, title: story.current!.title } : null,
      },
      bag,
      goals: story,
    };
    if (rom && choice.secrets) current.chests = chestsLeft(rom, ram);
  }
  return {
    take(frame, ram, events) {
      for (const e of events) {
        const art = artPictureFromEvent(e);
        if (art) {
          picture = { key: art.key, room: Number(e.fields.areaKey) };
          rememberArtPicture(art.key, art.bytes);
          void store
            .set(ART_STORE_KEY, art.bytes)
            .then(() => {
              stored = art.key;
            })
            .catch(() => {});
        }
        // How Asha came in is known only from a door seen as it happened: not across a load or a rewind.
        if (e.kind === "jump" || e.kind === "campaign") {
          entry = null;
          leftAt = null;
        } else if (e.kind === LEAVING_EVENT) leftAt = frame;
        else if (e.kind === DOOR_EVENT) entry = { key: Number(e.fields.room), x: Number(e.fields.x), y: Number(e.fields.y) };
      }
      if (!ram) return;
      compare = compareView(ram, rom);
      const r = room(ram);
      const bag = r ? inventory(ram, rom) : null;
      if (leftAt !== null) {
        if (!r?.playing && current.map && frame - leftAt <= HOLD_FRAMES) {
          previous = r ? r.key : null;
          return;
        }
        leftAt = null;
      }
      if (!r || !bag) {
        current = { map: null, bag: null, goals: null };
        previous = null;
        lastRam = null;
        return;
      }
      // The same camera can look into different rooms. Let the new script
      // finish replacing its blocks before recording a visit.
      if (r.playing && previous === r.key) {
        const rect = viewCells(r.left, r.top, r.width * 2, r.height * 2, 256, 224);
        if (rect) seen.mark(r.key, r.width, r.height, { x0: rect.x0 >> 1, y0: rect.y0 >> 1, x1: rect.x1 >> 1, y1: rect.y1 >> 1 });
        keeper.tick();
      }
      previous = r.key;
      lastRam = ram;
      // In another room with no door seen: the way into the last one says nothing about a later return.
      if (entry && entry.key !== r.key && r.playing) entry = null;
      const door = entry && entry.key === r.key ? { x: entry.x, y: entry.y } : null;
      show(ram, r, door, bag);
    },
    act(action) {
      if (!action || typeof action !== "object") return;
      const asked = (action as { map?: unknown }).map;
      if (asked === "land" || asked === "secrets") {
        choice[asked] = !choice[asked];
        void store.set(CHOICE_RECORD, new TextEncoder().encode(JSON.stringify(choice))).catch(() => {});
        const r = lastRam && current.map ? room(lastRam) : null;
        if (r && r.key === current.map!.key) show(lastRam!, r, current.map!.door, current.bag);
        return;
      }
      const parsed = parseGoalAction((action as { goals?: unknown }).goals);
      if (!parsed || !goals.apply(parsed)) return;
      void store.set(GOALS_RECORD, new TextEncoder().encode(JSON.stringify(goals.record()))).catch(() => {});
      if (lastRam && current.goals) {
        current = { ...current, goals: goals.view(lastRam) };
      }
    },
    views: () => (compare ? { ...current, compare } : current),
    close: () => keeper.flush(),
  };
}
