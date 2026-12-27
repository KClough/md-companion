// Speedball 2's companion for the page host (companion/pagepanels.ts): work RAM, the screen's name and
// the pitch's picture in; the squad, the market, the season, the match and the choice at hand out. Pure.

import type { PageContext, PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import { u16, u8 } from "../shared/bytes.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { foeFigures, gymCompare, marketCompare, squadFigures } from "./compare.ts";
import type { SpeedballCompare } from "./compare.ts";
import { MODE, RAM, knownCartridge, readDivision, readMarket, readMatch, readMoney, readRival, readSquad } from "./facts.ts";
import type { Club, Man, Match, Money } from "./facts.ts";
import { readSpeedballStyle } from "./gamestyle.ts";
import { gymLimit, prices, worth } from "./rules.ts";
import { screenFromEvent } from "./screen.ts";
import type { Screen } from "./screen.ts";

export interface SquadMan extends Man {
  worth: number;
  /** What each figure can still be trained to. */
  limit: number;
}
export interface MarketMan extends SquadMan {
  group: number;
}
export interface SpeedballViews {
  known: boolean;
  screen: Screen;
  squad: SquadMan[] | null;
  /** The line of three the manager's page points at. */
  row: number;
  market: MarketMan[];
  money: Money | null;
  /** The player's own division, first to last; null outside the league. */
  division: Club[] | null;
  /** The two sides of the next match, the player's first. */
  next: { rival: Club; mine: number[]; theirs: number[] } | null;
  match: (Match & { practice: boolean }) | null;
  /** The pitch's picture: its key in the page's memory. */
  pitch: string;
  compare: SpeedballCompare | null;
  gameStyle: GameStyleView | null;
}

const EMPTY: Omit<SpeedballViews, "known" | "gameStyle"> = {
  screen: "",
  squad: null,
  row: 0,
  market: [],
  money: null,
  division: null,
  next: null,
  match: null,
  pitch: "",
  compare: null,
};

/** The page that suits the screen, or null to leave the one on show. */
export const pageFor = (v: Pick<SpeedballViews, "screen" | "division">): string | null =>
  v.screen === "match"
    ? "match"
    : v.screen === "manager"
      ? "squad"
      : v.screen === "fixture"
        ? "next"
        : v.screen === "table" && v.division
          ? "season"
          : null;

export function readViews(ram: Uint8Array, rom: Uint8Array, screen: Screen, pitch: string): Omit<SpeedballViews, "known" | "gameStyle"> {
  const squad = readSquad(ram, rom);
  if (!squad) return { ...EMPTY, screen };
  const price = prices(rom);
  const limit = gymLimit(squad, ram);
  const market = readMarket(ram, rom);
  const division = readDivision(ram);
  // While the week's other matches are worked out the fixture in memory is another pair's.
  const rival = screen === "table" ? null : readRival(ram);
  return {
    screen,
    squad: squad.map((m) => ({ ...m, worth: worth(m, price, ram), limit })),
    market: market.filter((m) => m.here).map((m) => ({ ...m, worth: worth(m, price, ram), limit })),
    money: readMoney(ram),
    division,
    next: rival && { rival, mine: squadFigures(squad), theirs: foeFigures(rival.groups) },
    row: u16(ram, RAM.row),
    match: screen === "match" ? { ...readMatch(ram), practice: u8(ram, RAM.mode) === MODE.practice } : null,
    pitch,
    compare: screen === "gym" ? gymCompare(ram, rom) : screen === "market" ? marketCompare(ram, rom) : null,
  };
}

export class SpeedballObserver implements PageObserver<SpeedballViews> {
  private readonly rom: Uint8Array;
  private readonly store: PanelStore | null;
  private readonly known: boolean;
  private readonly gameStyle: GameStyleView | null;
  private screen: Screen = "";
  private pitch = "";
  private seen: Omit<SpeedballViews, "known" | "gameStyle"> = EMPTY;

  constructor(context: Pick<PageContext, "rom"> & { store: PanelStore | null }) {
    this.rom = context.rom;
    this.store = context.store;
    this.known = knownCartridge(context.rom);
    this.gameStyle = this.known ? readSpeedballStyle(context.rom) : null;
  }

  take(_frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    for (const ev of events) {
      this.screen = screenFromEvent(ev) ?? this.screen;
      const picture = artPictureFromEvent(ev);
      if (!picture) continue;
      rememberArtPicture(picture.key, picture.bytes);
      const show = () => {
        this.pitch = picture.key;
      };
      // A page in another window reads the picture from the store, so it hears of it once it is there.
      if (this.store) void this.store.set(ART_STORE_KEY, picture.bytes).then(show, show);
      else show();
    }
    if (ram && this.known) this.seen = readViews(ram, this.rom, this.screen, this.pitch);
  }

  views(): SpeedballViews {
    return { known: this.known, ...this.seen, gameStyle: this.gameStyle };
  }
}
