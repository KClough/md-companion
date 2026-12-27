// What the pages show. The map: the whole level in the game's own art, Bubsy on it, the orbs and the flags; once asked for,
// the ways out, where the ways inside the level lead, the small games and the extra lives. In the hub: the five levels
// behind the doors by name and which are done. The gift shop: what each thing is, does and costs, and what is left after
// buying it. All of it is read from work RAM and the cartridge; nothing is written.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { ART_SCENE_EVENT, ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { SHOTS } from "./buttons.ts";
import { BOSS, ENTRANCE, FLIGHT, FLOOR, GAME, Ground, MUSIC, PIPES, POND, sameCode, SHAFT, WATER, WAY, WING, WORLD, zones } from "./map.ts";
import { everything } from "./resting.ts";
import { THINGS, X, Y } from "./sprites.ts";

/** What a thing gives when it is touched, by its type's record in the cartridge. */
const TYPES = 0x1e548;
const TYPE_SIZE = 40;
const GIVES = 0x14;
/** One life, two lives, one more go after the last life. */
const LIVES = [1, 2, 6];
const ORBS = [0x22, 0x81];
const WAY_OUT = 0x8d;
const FLAG = 0x9a;

/** The levels' names: three lines of 20 letters each, six levels to a world. */
const NAMES = 0x1c6e;
const NAME_SIZE = 0x60;
const LINE = 20;
/** A word for each of a floor's five levels: not 0 once it is done. */
const DONE = 0x4b2;

export type Kind = "out" | "way" | "game" | "life";
export interface Spot {
  /** In pixels of the level. */
  x: number;
  y: number;
  kind: Kind;
  /** Where a way leads. */
  to: { x: number; y: number } | null;
}
export interface Door {
  mark: string;
  name: string;
  x: number;
  y: number;
  done: boolean;
}
export interface Place {
  /** Which level this is, for its picture. */
  key: string;
  name: string;
  /** A plane level: its ways are flown into. */
  flying: boolean;
  x: number;
  y: number;
  /** Orbs still there: across and down in turn. */
  orbs: number[];
  /** Flags in the middle of a level: across, down, and 1 when he comes back there. */
  flags: number[];
  spots: Spot[];
  /** In the hub only. */
  doors: Door[];
}

const SMALL_WORDS = new Set(["a", "and", "for", "from", "in", "of", "or", "the", "with"]);
export function levelName(rom: Uint8Array, world: number, floor: number): string {
  if (world === PIPES) return "The pipes";
  if (world === WATER) return "Under water";
  if (world < MUSIC || world >= BOSS) return "";
  const at = NAMES + ((world - MUSIC) * 6 + floor) * NAME_SIZE;
  const words: string[] = [];
  for (let line = 0; line < 3; line++) {
    let text = "";
    for (let i = at + line * LINE; i < at + (line + 1) * LINE && rom[i] >= 32 && rom[i] < 127; i++) text += String.fromCharCode(rom[i]);
    if (text.trim()) words.push(...text.trim().toLowerCase().split(/ +/));
  }
  return words.map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.replace(/(^|-)[a-z]/g, (c) => c.toUpperCase()))).join(" ");
}

const middle = (a: number, b: number): number => ((a + b + 1) * 8) / 2;

export function place(rom: Uint8Array, ram: Uint8Array): Place | null {
  const ground = new Ground(ram, rom);
  const world = u16(ram, WORLD);
  if (!sameCode(rom) || !ground.read() || world === BOSS || world === POND) return null;
  const floor = u16(ram, FLOOR);
  const level = floor + u16(ram, WING);
  const orbs: number[] = [];
  const flags: number[] = [];
  const spots: Spot[] = [];
  const doors: Door[] = [];
  everything(ram, rom, (type, listX, listY, passed, thing) => {
    // What is awake is where it is now.
    const [x, y] = thing ? [s16(ram, thing + X), s16(ram, thing + Y)] : [listX, listY];
    // Some lists name things below the level's last row, where nobody comes.
    if (listY >= ground.height * 8) return;
    if (type >= ORBS[0] && type <= ORBS[1]) orbs.push(x, y);
    else if (type === FLAG) flags.push(x, y - 12, passed ? 1 : 0);
    else if (type === WAY_OUT) spots.push({ x, y: y - 16, kind: "out", to: null });
    else if (LIVES.includes(u16(rom, TYPES + type * TYPE_SIZE + GIVES))) spots.push({ x, y, kind: "life", to: null });
  });
  for (const z of zones(ram, rom)) {
    const [x, y] = [middle(z.left, z.right), middle(z.top, z.bottom)];
    if (z.kind === WAY || z.kind === SHAFT) {
      if (z.to[0] || z.to[1]) spots.push({ x, y, kind: "way", to: { x: z.to[0] * 8, y: z.to[1] * 8 } });
    } else if (z.kind === GAME && z.to[0]) spots.push({ x, y, kind: "game", to: null });
    else if (z.kind === ENTRANCE) {
      const guardian = z.to[0] === BOSS;
      const done = !guardian && u16(ram, DONE + (floor * 5 + z.to[0] - MUSIC) * 2) !== 0;
      doors.push({ mark: guardian ? "G" : "", name: guardian ? "Guardian" : levelName(rom, z.to[0], level), x, y, done });
    }
  }
  doors.sort((a, b) => (a.mark === "G" ? 1 : b.mark === "G" ? -1 : a.x - b.x));
  for (const [i, d] of doors.entries()) d.mark ||= String(i + 1);
  const wide = ground.width * 8;
  const x = s16(ram, THINGS + X);
  return {
    key: `level ${world} ${level}`,
    name: levelName(rom, world, level),
    flying: world === FLIGHT,
    x: ground.ring ? ((x % wide) + wide) % wide : x,
    y: s16(ram, THINGS + Y) - 24,
    orbs,
    flags,
    spots,
    doors,
  };
}

/** The shop's things in its own order: the word each is counted in, and how many cards it costs. */
const PRICES = 0x1b7d0;
/** The number the shop's own code takes for a life. */
const LIFE_COSTS = 0x1d1ce;
const CARDS = 0x416;
const LIFE_COUNT = 0x404;
const COUNTS = [SHOTS, 0x436, 0x438, 0x43a, LIFE_COUNT];
const MOST = 99;
export interface Offer {
  have: number;
  cost: number;
  /** How many the cards are enough for. */
  can: number;
}
export interface Shop {
  cards: number;
  /** The row the shop's hand is on. */
  at: number;
  offers: Offer[];
}
export function shop(rom: Uint8Array, ram: Uint8Array, at: number): Shop {
  const cards = u16(ram, CARDS);
  const offers = COUNTS.map((word, i) => {
    const have = u16(ram, word);
    const cost = u16(rom, i < 4 ? PRICES + i * 2 : LIFE_COSTS);
    return { have, cost, can: Math.min(Math.floor(cards / cost), Math.max(0, MOST - have)) };
  });
  return { cards, at, offers };
}

/** The shop opens, its hand is drawn at a row (a word on the stack), and it closes. */
const [OPENS, DRAWS, CLOSES] = [0x1cea6, 0x1ccc4, 0x1d226];
const SHOP_EVENT = "gift_shop";
/** Things' turns come every frame of play; after more frames than this without one it is a card, a page of scores or a pause. */
const TURNS = 0x2c3bc;
const LATE = 4;

export function watch(machine: Genesis, sink: WatchFeed): GameWatch {
  const { ram, rom } = machine;
  if (!sameCode(rom)) return { afterFrame() {}, reset() {} };
  const ground = new Ground(ram, rom);
  const levelKey = (): string => `level ${u16(ram, WORLD)} ${u16(ram, FLOOR) + u16(ram, WING)}`;
  let turn = -LATE;
  let open = -1;
  let sent = -1;
  machine.onExec(TURNS, () => {
    turn = machine.frame;
  });
  machine.onExec(OPENS, () => {
    open = 0;
  });
  machine.onExec(DRAWS, (m) => {
    if (open >= 0) open = u16(ram, ((m.cpu.r[15] & 0xffff) + 4) & 0xffff);
  });
  machine.onExec(CLOSES, () => {
    open = -1;
  });
  const map = artMapWatch({
    areaSize: () => (ground.read() ? [ground.width * 8, ground.height * 8] : null),
    areaKey: levelKey,
    inPlay: (m) => {
      const world = u16(ram, WORLD);
      return Math.abs(m.frame - turn) < LATE && open < 0 && world !== BOSS && world !== POND && ground.read();
    },
    // The ground alone: what is behind it moves at a speed of its own. Asked for both planes, one entry for both.
    cell: (_rom, _ram, _layer, x, y) => ground.entry(x, y),
  })(machine, sink);
  return {
    afterFrame() {
      map.afterFrame();
      if (open === sent) return;
      sent = open;
      sink.push(SHOP_EVENT, { at: String(open) });
    },
    reset() {
      map.reset();
      open = -1;
      sent = -2;
    },
  };
}

export interface View {
  at: Place | null;
  /** The key of the level's picture, or "" while there is none. */
  art: string;
  stored: boolean;
  /** The player has asked for the ways out and the rest. */
  show: boolean;
  shop: Shop | null;
}
/** What the page's button asks for. */
export interface SwitchShow {
  show: boolean;
}
/** The button as the player left it, one byte. */
export const SHOW_KEY = "ways-shown";

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  let at: Place | null = null;
  let offers: Shop | null = null;
  let hand = -1;
  let scene = "";
  let built = "";
  let art = "";
  let stored = "";
  let show = false;
  let asked = false;
  void store
    .get(SHOW_KEY)
    .then((bytes) => {
      if (!asked) show = bytes?.[0] === 1;
    })
    .catch(() => {});
  return {
    act(action: unknown) {
      const to = (action as Partial<SwitchShow> | null)?.show;
      if (typeof to !== "boolean") return;
      asked = true;
      show = to;
      void store.set(SHOW_KEY, Uint8Array.of(to ? 1 : 0)).catch(() => {});
    },
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      for (const e of events) {
        if (e.kind === SHOP_EVENT) hand = Number(e.fields.at);
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        built = e.fields.areaKey;
        art = picture.key;
        rememberArtPicture(art, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (art === picture.key) stored = picture.key;
          })
          .catch(() => {});
      }
      if (!ram) return;
      at = place(rom, ram);
      offers = hand >= 0 ? shop(rom, ram, hand) : null;
    },
    views() {
      const shown = at && scene === built && built === at.key ? art : "";
      return { at, art: shown, stored: shown !== "" && stored === shown, show, shop: offers };
    },
  };
}
