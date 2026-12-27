// What the second screen shows of The Humans, read from work RAM a few times a second, and what a
// tap there does: the same orders as the taps on the picture (orders.ts), by the game's own
// buttons. It writes nothing to the game's memory. Pure.
import type { HeldInput, PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { humansGame } from "../catalogue/games.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { SentOnce, firstKey } from "../shared/sentonce.ts";
import type { Sent } from "../shared/sentonce.ts";
import type { Box } from "../shared/sheet.ts";
import { COLUMNS, LEVEL_W, ROWS, Sprites, groundOf, worldArt } from "./art.ts";
import type { Sprite, WorldArt } from "./art.ts";
import {
  DO,
  DOING,
  VIEW_H,
  VIEW_W,
  bar,
  canDo,
  charging,
  chosen,
  counts,
  facesLeft,
  figures,
  goal,
  human,
  humans,
  inBag,
  inLevel,
  isDoctor,
  jumping,
  mapAt,
  plates,
  shownPart,
  supporting,
  throwing,
  tilt,
  view,
  waving,
  world,
} from "./level.ts";
import type { Figure, Figures, Goal, Place } from "./level.ts";
import { ordersOf } from "./orders.ts";
import type { Order, Orders } from "./orders.ts";

/** A ground as it is sent: every list of numbers as base64. */
export interface GroundView {
  /** Another number whenever the ground changed. */
  key: number;
  tiles: string;
  far: string;
  near: string;
  colours: number[];
  sky: number[];
  /** The game's pictures of the actions, in order. */
  icons: PictureView[];
}
export interface PictureView {
  w: number;
  h: number;
  px: string;
}
export interface ActionView {
  action: number;
  /** It can be done where the human is now. */
  can: boolean;
  /** It is being done: a tap ends it. */
  on: boolean;
  /** How many the witch doctor can still make; -1 for the others. */
  left: number;
}
export interface LevelView extends Figures {
  /** The part of the level the game's picture shows. */
  view: Box;
  /** The humans that can be played: place in the game's list, x and y. */
  humans: number[];
  chosen: number;
  /** The way the chosen one looks: 1 right, -1 left. */
  way: number;
  goal: Goal;
  plates: { needs: number; places: Place[] };
  /** Three numbers a figure: its picture, x and y. The hindmost first. */
  figures: number[];
  pictures: PictureView[];
  actions: ActionView[];
  /** Aiming: the bar is about how hard, and for a throw how high. */
  aim: "throw" | "jump" | null;
  tilt: number;
  /** Why the last tap did nothing, for a few seconds. */
  note: string;
}
export interface HumansViews {
  /** Null outside a level. */
  level: LevelView | null;
  /** The whole of it when it is new or was asked for, otherwise only its key (shared/sentonce.ts). */
  ground: Sent<GroundView> | null;
}

const NOTE_FRAMES = 240;
const words = (list: Uint16Array) => {
  const bytes = new Uint8Array(list.length * 2);
  list.forEach((word, i) => {
    bytes[i * 2] = word >> 8;
    bytes[i * 2 + 1] = word;
  });
  return bytesToBase64(bytes);
};
const sent = (one: Sprite): PictureView => ({ w: one.w, h: one.h, px: bytesToBase64(one.px) });

export class HumansLogic implements PanelLogic<HumansViews> {
  private readonly rom: Uint8Array | null;
  private art: { world: number; ground: WorldArt; sprites: Sprites; icons: PictureView[]; sent: Map<Sprite, PictureView> } | null = null;
  private ground: GroundView | null = null;
  private readonly once = new SentOnce<GroundView>();
  private map = "";
  private orders: Orders | null = null;
  private note = "";
  private noteLeft = 0;
  private wide = { left: 0, width: VIEW_W };
  constructor(rom: Uint8Array | null) {
    this.rom = rom && humansGame.identify(rom).support === "supported" ? rom : null;
  }

  observe(ram: Uint8Array): HumansViews {
    const { rom } = this;
    if (!rom || !inLevel(ram)) return { level: null, ground: null };
    const now = world(ram);
    if (this.art?.world !== now) {
      const sprites = new Sprites(rom, now);
      const icons = Object.values(DO).map((action) => sent(sprites.action(action)));
      this.art = { world: now, ground: worldArt(rom, now), sprites, icons, sent: new Map() };
    }
    const { art } = this;
    const map = ram.subarray(mapAt(ram), mapAt(ram) + COLUMNS * ROWS);
    const key = `${now},${map}`;
    if (this.map !== key || !this.ground) {
      const g = groundOf(rom, now, art.ground, map);
      this.map = key;
      this.ground = {
        key: (this.ground?.key ?? firstKey()) + 1,
        tiles: bytesToBase64(g.tiles),
        far: words(g.far),
        near: words(g.near),
        colours: g.colours,
        sky: g.sky,
        icons: art.icons,
      };
    }
    return { level: this.level(ram, rom, art), ground: this.once.part(this.ground) };
  }

  private level(ram: Uint8Array, rom: Uint8Array, art: NonNullable<HumansLogic["art"]>): LevelView {
    const pictures: PictureView[] = [],
      numbers = new Map<Sprite, number>(),
      placed: number[] = [];
    for (const f of figures(ram, rom)) {
      const one = spriteOf(art.sprites, f);
      if (!one) continue;
      let n = numbers.get(one);
      if (n === undefined) {
        let view = art.sent.get(one);
        if (!view) art.sent.set(one, (view = sent(one)));
        numbers.set(one, (n = pictures.push(view) - 1));
      }
      placed.push(n, f.x, f.y);
    }
    const me = human(ram, chosen(ram));
    const doing = me?.doing ?? -1;
    // With widescreen the picture shows more to both sides of the console's own part.
    const x = view(ram).x - this.wide.left;
    const left = Math.max(0, x);
    const seen = { x: left, w: Math.min(LEVEL_W, x + this.wide.width) - left };
    return {
      ...counts(ram),
      view: { ...seen, y: view(ram).y, h: VIEW_H },
      humans: humans(ram).flatMap((one) => (one.doing === DOING.trapped ? [] : [one.at, one.x, one.y])),
      chosen: chosen(ram),
      way: facesLeft(doing) ? -1 : 1,
      goal: goal(ram),
      plates: plates(ram),
      figures: placed,
      pictures,
      actions: (bar(ram)?.actions ?? []).map((action) => ({
        action,
        can: canDo(ram, action),
        on: (action === DO.wave && waving(doing)) || (action === DO.ladder && supporting(doing)),
        left: me && isDoctor(ram, me.at) && action >= DO.burn ? inBag(ram, action) : -1,
      })),
      aim: throwing(doing) ? "throw" : jumping(doing) ? "jump" : null,
      tilt: me && throwing(doing) && !charging(ram) ? tilt(ram) : 0,
      note: this.noteLeft > 0 ? this.note : "",
    };
  }

  /** A tap on the panel, as an order; anything else is not taken. */
  act(action: unknown): void {
    if (this.once.asked(action)) return;
    const { orders } = this;
    if (!orders || typeof action !== "object" || action === null) return;
    const a = action as Record<string, unknown>;
    const whole = (n: unknown, most: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= most;
    let order: Order | null = null;
    if (whole(a.human, 7)) order = { kind: "human", at: a.human };
    else if (whole(a.do, 12) && a.do) order = { kind: "do", action: a.do };
    else if (whole(a.go, 15)) order = { kind: "go", power: a.go };
    else if (whole(a.aim, 2)) order = { kind: "aim", tilt: a.aim };
    else if (a.stop === true) order = { kind: "stop" };
    if (!order) return;
    this.noteLeft = 0;
    orders.driver = this;
    orders.ask(order);
  }
  pad(ram: Uint8Array, held: HeldInput): number {
    if (!this.rom) return 0;
    this.orders = ordersOf(ram);
    this.wide = shownPart.get(ram) ?? this.wide;
    if (this.noteLeft > 0) this.noteLeft--;
    if (this.orders.driver !== this) return 0;
    const buttons = this.orders.pad(ram, held);
    const note = this.orders.takeNotes().pop();
    if (note) {
      this.note = note;
      this.noteLeft = NOTE_FRAMES;
    }
    return buttons;
  }
}

function spriteOf(art: Sprites, f: Figure): Sprite | null {
  switch (f.art) {
    case "frame":
      return art.frame(f.n);
    case "beast":
      return art.beast(f.n);
    case "flyer":
      return art.flyer(f.n);
    case "spring":
      return art.spring();
    case "rope":
      return art.rope();
  }
}

export const openPanels = (setup: PanelSetup): HumansLogic => new HumansLogic(setup.rom);
