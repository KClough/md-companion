// What the second screen shows of The Faery Tale Adventure, read from work RAM a few times a second,
// what one playthrough has seen (kept with the app's own storage), and what a tap does: the game's
// menu by its own buttons (hand.ts). It writes nothing to the game's memory.
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { HeldInput, PageContext, PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { faeryTale } from "../catalogue/games.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { HERO_X, HERO_Y, VIEW_X, VIEW_Y, WAKE_X, WAKE_Y, carried, dead, figures, inPlay } from "./facts.ts";
import type { Carried, Figures } from "./facts.ts";
import { GIVE_GOLD, Hand, ITEMS_MENU, ACTION, LOOK, TAKE, TALK } from "./hand.ts";
import { ITEMS, STATUE } from "./items.ts";
import { Places, insideName } from "./places.ts";
import { Seen, packBits } from "./seen.ts";
import type { Found } from "./seen.ts";
import { INSIDE_Y, World, packWorld } from "./world.ts";

export interface Spot {
  x: number;
  y: number;
}
export interface FaeryViews {
  /** False until a game is under way, and with a cartridge these pages do not know. */
  on: boolean;
  /** What the map is drawn from is in the store under WORLD_KEY. */
  world: boolean;
  hero: Spot;
  /** The game's picture: its top left corner. */
  view: Spot;
  /** Where he last stood outside, and where the fairy brings him back to. */
  outside: Spot | null;
  wake: Spot | null;
  /** The name of where he is. */
  where: string;
  /** The hidden city can be entered, and so shows. */
  city: boolean;
  seen: { key: number; b64: string };
  found: Found[];
  figures: Figures | null;
  bag: Carried[];
  /** A command asked for by a tap is on its way. */
  busy: boolean;
}
export type Command = { act: "take" | "look" | "talk" | "give" } | { use: number };

export const WORLD_KEY = "world-1";
const seenKey = (play: string) => `seen-${play}`;
/** The record is written no more often than this. */
const KEEP_EVERY_MS = 3000;
const ACTS = { take: TAKE, look: LOOK, talk: TALK, give: GIVE_GOLD } as const;

export const NOTHING: FaeryViews = {
  on: false,
  world: false,
  hero: { x: 0, y: 0 },
  view: { x: 0, y: 0 },
  outside: null,
  wake: null,
  where: "",
  city: false,
  seen: { key: 0, b64: "" },
  found: [],
  figures: null,
  bag: [],
  busy: false,
};

export class FaeryObserver implements PageObserver<FaeryViews> {
  private readonly store: PanelStore;
  private readonly now: () => number;
  private readonly world: World | null;
  private readonly places: Places | null;
  private readonly hand = new Hand();
  private worldKept = false;
  private seen = new Seen();
  /** The playthrough the record belongs to; "" before the first is known. */
  private play = "";
  private keptEdits = 0;
  private keptAt = Number.NEGATIVE_INFINITY;
  private made = { edits: -1, key: 0, b64: "" };
  private latest: FaeryViews = NOTHING;

  constructor(context: PageContext) {
    this.store = context.store;
    this.now = context.now;
    const known = faeryTale.identify(context.rom).support === "supported";
    const pack = known ? packWorld(context.rom) : null;
    this.world = pack && new World(pack);
    this.places = this.world && new Places(this.world);
    if (pack)
      void this.store
        .set(WORLD_KEY, pack)
        .then(() => {
          this.worldKept = true;
        })
        .catch(() => {});
  }

  take(_frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    for (const e of events) if (e.kind === "campaign") this.begin(e.fields.id ?? "");
    if (!ram || !this.world) return;
    if (!inPlay(ram)) {
      this.latest = NOTHING;
      return;
    }
    const spot = (x: number, y: number): Spot => ({ x: u16(ram, x), y: u16(ram, y) });
    const hero = spot(HERO_X, HERO_Y),
      view = spot(VIEW_X, VIEW_Y);
    const inside = hero.y >= INSIDE_Y;
    // Between a door and the other side the two do not belong together yet.
    const together = hero.x >= view.x && hero.x < view.x + 320 && hero.y >= view.y && hero.y < view.y + 176;
    const place = this.places!.at(hero.x, hero.y);
    if (together && !dead(ram)) {
      this.seen.shown(view.x, view.y);
      if (!inside) this.seen.outside = hero;
      if (place) this.seen.reach(place.id, hero.x, hero.y);
    }
    const bag = carried(ram);
    const wake = spot(WAKE_X, WAKE_Y);
    this.latest = {
      on: true,
      world: this.worldKept,
      hero,
      view,
      outside: inside ? this.seen.outside : hero,
      wake: wake.x || wake.y ? wake : null,
      where: inside ? insideName(this.world, hero.x, hero.y) : (place?.name ?? "Open country"),
      city: bag.some((b) => b.item === STATUE && b.count >= 5),
      seen: this.cells(),
      found: [...this.seen.found.values()],
      figures: figures(ram),
      bag,
      busy: this.hand.busy,
    };
    if (this.seen.edits !== this.keptEdits && this.now() - this.keptAt >= KEEP_EVERY_MS) this.keep();
  }
  private cells(): { key: number; b64: string } {
    if (this.made.edits !== this.seen.edits)
      this.made = { edits: this.seen.edits, key: this.made.key + 1, b64: bytesToBase64(packBits(this.seen.bits)) };
    return { key: this.made.key, b64: this.made.b64 };
  }

  /** From here on it is this playthrough: what it had seen before comes back from the store. */
  private begin(play: string): void {
    if (!play || play === this.play) return;
    this.keep();
    const seen = new Seen();
    // What was seen before the first name came belongs to it.
    if (!this.play) seen.add(this.seen.save());
    this.play = play;
    this.seen = seen;
    this.keptEdits = 0;
    this.made = { ...this.made, edits: -1 };
    void this.store
      .get(seenKey(play))
      .then((kept) => {
        if (kept) seen.add(kept);
      })
      .catch(() => {});
  }
  private keep(): void {
    if (!this.play || this.seen.edits === this.keptEdits) return;
    this.keptEdits = this.seen.edits;
    this.keptAt = this.now();
    void this.store.set(seenKey(this.play), this.seen.save()).catch(() => {});
  }

  views(): FaeryViews {
    return this.latest;
  }
  act(action: unknown): void {
    if (typeof action !== "object" || action === null) return;
    const { act, use } = action as { act?: unknown; use?: unknown };
    if (typeof act === "string" && Object.hasOwn(ACTS, act)) this.hand.ask({ menu: ACTION, choice: ACTS[act as keyof typeof ACTS] });
    else if (typeof use === "number") {
      const choice = this.latest.bag.some((b) => b.item === use && b.usable) ? ITEMS[use]?.use : undefined;
      if (choice !== undefined) this.hand.ask({ menu: ITEMS_MENU, choice });
    }
  }
  pad(ram: Uint8Array, held: HeldInput): number {
    return this.hand.busy ? this.hand.pad(ram, held) : 0;
  }
  close(): void {
    this.keep();
  }
}
