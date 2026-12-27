// Buck Rogers: Countdown to Doomsday: the companion's working part: the watcher's events and work-RAM
// snapshots in, what the panels show out. Pure (no Node, no browser); it never writes the game's memory.
//
// The record (record.ts) is changed by the events of real play alone. The full layout, the guide notes
// and the choice of a floor plan to look at are worked out for the view and never go into it.

import { fightView, gearNow, gearTable, shipView, skillsView, training } from "./advice.ts";
import type { FightView, ShipView, SkillsView } from "./advice.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u32 } from "../shared/bytes.ts";
import { GAME_STYLE_EVENT, gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { CompareTable } from "../shared/comparetable.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import {
  AREA,
  BY_SQUARES,
  COLUMN,
  CREDITS,
  FACING,
  LAST_AREA,
  MAP,
  ROW,
  SCREEN,
  Screen,
  inRects,
  itemName,
  onSquare,
  partRects,
  settled,
  sidesOf,
  team,
  underWay,
  waiting,
} from "./facts.ts";
import type { Member, Rect } from "./facts.ts";
import { choices, layoutChecked, notesFor } from "./guide.ts";
import type { Layer, NoteLevel, ShownNote } from "./guide.ts";
import { goals } from "./goals.ts";
import type { GoalsView } from "./goals.ts";
import { PlayRecord } from "./record.ts";
import type { JournalPart, PlanSquare } from "./record.ts";
import { ACTOR, aimKey, handing, inHand } from "./rules.ts";
import { placeOf } from "./story.ts";
import { SIDE_LETTER, partKey } from "./watch.ts";

export interface MapSquare extends PlanSquare {
  /** False for a square only the full layout shows. */
  walked: boolean;
}

export interface MapView {
  key: string;
  title: string;
  squares: MapSquare[];
  party: { x: number; y: number; facing: number } | null;
  /** The choice in force, and whether this floor has a checked layout to show. */
  layer: Layer;
  checked: boolean;
  walked: number;
}

export type MemberView = Omit<Member, "weapon" | "wears"> & { weapon: string; wears: string };

export interface BuckViews {
  /** False until a game is under way. */
  on: boolean;
  /** Where the party is, when that place has no floor plan. */
  elsewhere: string | null;
  map: MapView | null;
  /** Every floor walked on, to look back at; `here` is the party's. */
  plans: { key: string; title: string }[];
  here: string | null;
  notes: ShownNote[];
  noteLevel: NoteLevel;
  journal: JournalPart[];
  /** True when a part of this game is not on record, or not for certain. */
  partial: boolean;
  /** True when what was kept, or a part of it, could not be read: it is left as it is, and a new record begins beside it. */
  unread: boolean;
  team: MemberView[];
  credits: number;
  /** The team before and after with the thing under the player's hand, or as it stands. Null without the cartridge. */
  gear: CompareTable | null;
  fight: FightView | null;
  ship: ShipView | null;
  skills: SkillsView | null;
  goals: GoalsView | null;
  /** The page this moment is for; null leaves the one on show. */
  moment: "gear" | "fight" | "skills" | "map" | null;
  /** The game's own letters, colours and frame, once the console has shown them. */
  gameStyle?: GameStyleView | null;
}

export const VIEWS_OFF: BuckViews = {
  on: false,
  elsewhere: null,
  map: null,
  plans: [],
  here: null,
  notes: [],
  noteLevel: "off",
  journal: [],
  partial: false,
  unread: false,
  team: [],
  credits: 0,
  gear: null,
  fight: null,
  ship: null,
  skills: null,
  goals: null,
  moment: null,
};

/** After a fight or a shop the map comes back, for this many frames of walking; then the page on show is left alone. */
const BACK_TO_MAP = 300;

export const RECORD = "record.json";
/** The two names of a record: the whole of it, and what has come since. A later number begins beside one that cannot be read. */
const namesOf = (n: number): [whole: string, latest: string] =>
  n === 1 ? [RECORD, "latest.json"] : [`record-${n}.json`, `latest-${n}.json`];
const MOST = 99;
/** Frames between two keepings of what has come since, while things happen and while nothing does; whatever a panel tells of is kept at once. */
const KEEP_EVERY = 60;
const KEEP_STILL = 240;
/** So many letters of that, and the whole is kept again. */
const GROWN = 12_000;

interface Here {
  key: string;
  title: string;
  plan: boolean;
  x: number;
  y: number;
  facing: number;
  /** The floor as the game holds it, only what can be reached from the party's square. */
  layout: PlanSquare[];
  /** The walked squares' sides as they are now: a door may have opened, or been shut for good, since. */
  sides: Map<number, string>;
}

const lettersOf = (ram: Uint8Array, x: number, y: number, rects: readonly Rect[]): string =>
  sidesOf(ram, x, y, rects)
    .map((s) => SIDE_LETTER[s])
    .join("");

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** The floor the party is on, square by square, from where it stands through every open side and door. */
export function layoutFrom(ram: Uint8Array, x: number, y: number, rects: readonly Rect[]): PlanSquare[] {
  const out = new Map<number, PlanSquare>();
  const next: [number, number][] = [[x, y]];
  while (next.length) {
    const [cx, cy] = next.pop()!;
    if (out.has(cy * 16 + cx)) continue;
    const sides = sidesOf(ram, cx, cy, rects);
    out.set(cy * 16 + cx, { x: cx, y: cy, w: lettersOf(ram, cx, cy, rects) });
    sides.forEach((side, d) => {
      if (side !== "wall" && inRects(rects, cx + DX[d], cy + DY[d])) next.push([cx + DX[d], cy + DY[d]]);
    });
  }
  return [...out.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

export class BuckCompanion implements PanelLogic<BuckViews> {
  readonly record = new PlayRecord();
  private readonly setup: PanelSetup;
  private here: Here | null = null;
  /** A floor the player chose to look at, until the party moves to another. */
  private looking: string | null = null;
  /** From the title on, until the watcher tells which game begins: the record is still the older one's. */
  private starting = false;
  private keptAt = -Infinity;
  private keptVersion = -1;
  /** Which files the record is kept in; 0 until a new one has to begin beside one that cannot be read. */
  private number: number;
  /** The whole record is there, so what has come since is enough. */
  private whole: boolean;
  /** What was kept, or a part of it, could not be read. */
  private readonly unread: boolean;
  /** The member who moved last in a fight. */
  private fighter: number | null = null;
  /** Whose turn it was at the last look, and the numbers of an aim that stood there when it began. */
  private turn = -1;
  private oldAim = "";
  /** When the walk began after a page of the moment, or null when none was called for. */
  private walkedFrom: number | null = null;
  /** The player's own game was seen under way. */
  private played = false;

  constructor(setup: PanelSetup) {
    this.setup = setup;
    let n = MOST;
    while (n > 1 && namesOf(n).every((name) => setup.kept[name] === undefined)) n--;
    const [whole, latest] = namesOf(n);
    const there = setup.kept[whole] !== undefined || setup.kept[latest] !== undefined;
    const read = this.record.load(setup.kept[whole], setup.kept[latest]);
    // The page leaves out a file it cannot make sense of, and will not write there.
    this.unread = (there && !read) || [whole, latest].some((name) => setup.kept[name] === undefined && !this.isFree(name));
    this.number = this.unread ? 0 : n;
    this.whole = !this.unread && setup.kept[whole] !== undefined;
    this.keptVersion = this.record.version;
  }

  /** Whether the page would write under a name. It turns a value into text only then, so this one tells, and refuses to be written. */
  private isFree(name: string): boolean {
    const asks = (n: string): boolean => {
      let asked = false;
      try {
        this.setup.keep(n, {
          toJSON() {
            asked = true;
            throw new Error("only asked");
          },
        });
      } catch {
        // A keeper that lets it through.
      }
      return asked;
    };
    // One that does not ask for a name nobody has used cannot be asked at all.
    return asks(name) || !asks("none.json");
  }

  event(ev: HookEvent): void {
    // The look is for the panels alone: it is no part of the record.
    if (ev.kind === GAME_STYLE_EVENT) {
      this.gameStyle = gameStyleFromEvent(ev) ?? this.gameStyle;
      return;
    }
    if (ev.kind === "jump") this.here = null;
    this.record.event(ev);
    if (["new", "here", "back"].includes(ev.fields.did)) this.starting = false;
    // Kept at once, so that what is kept never lacks a square or a line: the app may be closed right after it.
    if (this.record.version !== this.keptVersion) this.keep(ev.frame);
  }

  act(action: unknown): void {
    const plan = (action as { plan?: unknown } | null)?.plan;
    if (plan === null) this.looking = null;
    else if (typeof plan === "string" && this.record.plans().some((p) => p.key === plan)) this.looking = plan;
  }

  observe(ram: Uint8Array, frame = 0): BuckViews {
    return { ...this.views(ram, frame), gameStyle: this.gameStyle };
  }

  private gameStyle: GameStyleView | null = null;

  private views(ram: Uint8Array, frame: number): BuckViews {
    this.record.seen(frame);
    if (!underWay(ram)) this.starting = true;
    const on = !this.starting && !this.record.finding;
    if (on && !this.played) {
      this.played = true;
      if (this.unread) this.keep(frame);
    }
    if ((this.record.changed || on) && Math.abs(frame - this.keptAt) >= (this.record.changed ? KEEP_EVERY : KEEP_STILL)) this.keep(frame);
    if (!on) {
      this.here = null;
      const off = this.unread ? { ...VIEWS_OFF, unread: true } : VIEWS_OFF;
      // A team is made before its game is under way.
      const rom = this.cartridge;
      return rom ? { ...off, skills: skillsView(ram, rom, false), moment: handing(ram) ? "skills" : null } : off;
    }
    this.look(ram);
    const plans = this.record.plans();
    const here = this.here;
    if (this.looking && !plans.some((p) => p.key === this.looking)) this.looking = null;
    // Loaded into the midst of a scene, the game's numbers for the place may not belong together: until the next free step, the floor of the walk.
    const key = this.looking ?? (here ? (here.plan ? here.key : null) : this.record.lastFloor());
    const plan = plans.find((p) => p.key === key);
    return {
      on: true,
      elsewhere: here && !here.plan ? here.title : null,
      map: key ? this.map(key, plan?.title ?? here?.title ?? "", plan?.squares ?? []) : null,
      plans: plans.map((p) => ({ key: p.key, title: p.title })),
      here: here?.plan ? here.key : null,
      notes: key ? notesFor(key, choices.notes, (x, y) => plan?.squares.some((s) => s.x === x && s.y === y) ?? false) : [],
      noteLevel: choices.notes,
      journal: this.record.journal(),
      partial: this.record.partial,
      unread: this.unread,
      team: team(ram).map((m) => ({ ...m, weapon: itemName(this.setup.rom, m.weapon), wears: itemName(this.setup.rom, m.wears) })),
      credits: u32(ram, CREDITS),
      ...this.advice(ram, frame),
    };
  }

  /** The cartridge, or null where the page could not give it whole. */
  private get cartridge(): Uint8Array | null {
    const { rom } = this.setup;
    return rom && rom.length >= 0x20000 ? rom : null;
  }

  /** The pages of what a choice does, and which of them this moment is for. */
  private advice(ram: Uint8Array, frame: number): Pick<BuckViews, "gear" | "fight" | "ship" | "skills" | "goals" | "moment"> {
    const story = goals(ram);
    const rom = this.cartridge;
    if (!rom) return { gear: null, fight: null, ship: null, skills: null, goals: story, moment: null };
    const { open, hand } = inHand(ram, rom);
    if (ram[ACTOR] !== this.turn) [this.turn, this.oldAim] = [ram[ACTOR], aimKey(ram)];
    else if (aimKey(ram) !== this.oldAim) this.oldAim = "";
    const fight = fightView(ram, rom, this.fighter, this.oldAim === "");
    this.fighter = fight ? fight.actor : null;
    const ship = shipView(ram, rom);
    const skills = skillsView(ram, rom, true);
    let moment: BuckViews["moment"] = fight || ship ? "fight" : open ? "gear" : skills.hand || training(ram) ? "skills" : null;
    if (moment) this.walkedFrom = Infinity;
    else if (this.walkedFrom !== null && ram[SCREEN] === Screen.walking && ram[BY_SQUARES] !== 0) {
      // A loaded state may lie before the walk began.
      if (this.walkedFrom > frame) this.walkedFrom = frame;
      if (frame - this.walkedFrom < BACK_TO_MAP) moment = "map";
      else this.walkedFrom = null;
    }
    return {
      gear: hand ? gearTable(ram, rom, hand) : gearNow(ram, rom),
      fight: fight?.view ?? null,
      ship,
      skills,
      goals: story,
      moment,
    };
  }

  private keep(frame: number): void {
    // Beside a record that cannot be read a new one begins when the player plays, not before.
    if (this.unread && !this.played) return;
    if (!this.number) {
      this.number = 2;
      while (this.number < MOST && !namesOf(this.number).every((name) => this.setup.kept[name] === undefined && this.isFree(name)))
        this.number++;
    }
    const [whole, latest] = namesOf(this.number);
    this.setup.keep(latest, this.record.latest());
    if (!this.whole || this.record.grown > GROWN) {
      this.setup.keep(whole, this.record.save());
      this.record.kept();
      this.whole = true;
    }
    this.record.changed = false;
    this.keptAt = frame;
    this.keptVersion = this.record.version;
  }

  /** Where the party stands, read only while the game's own numbers for it belong together. */
  private look(ram: Uint8Array): void {
    const rects = partRects(ram);
    const place = placeOf(ram, ram[MAP], partKey(rects));
    if (!place) return;
    const before = this.here?.key;
    if (!place.plan) {
      if (settled(ram)) this.here = { ...place, x: 0, y: 0, facing: 0, layout: [], sides: new Map() };
    } else if (waiting(ram) || (onSquare(ram) && before === place.key) || (!this.here && this.stood(ram, place.key))) {
      const x = ram[COLUMN];
      const y = ram[ROW];
      if (x > 15 || y > 15) return;
      const walked = this.record.plans().find((p) => p.key === place.key)?.squares ?? [];
      const sides = new Map(walked.map((s) => [s.y * 16 + s.x, lettersOf(ram, s.x, s.y, rects)]));
      this.here = { ...place, x, y, facing: ram[FACING] & 3, layout: layoutFrom(ram, x, y, rects), sides };
    }
    if (before !== undefined && this.here?.key !== before) this.looking = null;
  }

  /** After a loaded state, before the team can step: whether the square the game names is one the team stood on. */
  private stood(ram: Uint8Array, key: string): boolean {
    if (ram[AREA] !== ram[LAST_AREA]) return false;
    const plan = this.record.plans().find((p) => p.key === key);
    return plan?.squares.some((s) => s.x === ram[COLUMN] && s.y === ram[ROW]) ?? false;
  }

  private map(key: string, title: string, walked: readonly PlanSquare[]): MapView {
    const here = this.here?.key === key ? this.here : null;
    const squares: MapSquare[] = walked.map((s) => ({ ...s, w: here?.sides.get(s.y * 16 + s.x) ?? s.w, walked: true }));
    const checked = layoutChecked(key);
    if (choices.map === "full" && checked && here) {
      const have = new Set(walked.map((s) => s.y * 16 + s.x));
      for (const s of here.layout) if (!have.has(s.y * 16 + s.x)) squares.push({ ...s, walked: false });
    }
    return {
      key,
      title,
      squares,
      party: here ? { x: here.x, y: here.y, facing: here.facing } : null,
      layer: choices.map,
      checked,
      walked: walked.length,
    };
  }
}
