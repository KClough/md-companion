// Aerobiz's companion logic, for the page host (companion/pagepanels.ts): work RAM and the words on the
// screen in, the airlines, the goal and the choice at hand out. The names, planes and distances come
// from the ROM once; a cartridge that does not hold them where the checked one does gets no figures. Pure.

import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { cityAsked, compareOf } from "./compare.ts";
import type { AerobizCompare } from "./compare.ts";
import { AIRLINES, AIRLINE_SIZE, readCompany } from "./panels.ts";
import type { Company } from "./panels.ts";
import { readTables } from "./rules.ts";
import type { PlaneModel } from "./rules.ts";
import { screenFromEvent } from "./screen.ts";
import type { ScreenText } from "./screen.ts";

/** The names and figures a panel prints. */
export interface Names {
  cities: string[];
  planes: PlaneModel[];
}
export interface AerobizViews {
  names: Names | null;
  company: Company | null;
  compare: AerobizCompare | null;
  /** The panel that suits the screen the game shows, or null. */
  page: string | null;
  gameStyle: GameStyleView | null;
}

/** The panel for the game's screen, by its words. */
export function pageFor(screen: ScreenText | null): string | null {
  const small = screen?.small.join(" ").replace(/\s+/g, " ") ?? "";
  if (/Which manufacturer|What kind of planes/.test(small)) return "planes";
  if (/shall we enter negotiations|Shall we negotiate|How many slots/.test(small)) return "cities";
  if (/- Routes -|Where will the route|What will be the destination|Choose route/.test(small)) return "routes";
  if (/Which budget/.test(small) || screen?.tall.some((s) => s.includes("QUARTERLY REPORT"))) return "money";
  return null;
}

export function openCompanion(setup: PanelSetup): PanelLogic<AerobizViews> {
  const tables = readTables(setup.rom);
  const names = tables && { cities: tables.cities, planes: tables.planes };
  let screen: ScreenText | null = null;
  let asked: number | null = null;
  let whose = -1;
  let gameStyle: GameStyleView | null = null;
  return {
    event(ev) {
      gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      const seen = screenFromEvent(ev);
      if (!seen || !tables) return;
      screen = seen;
      asked = cityAsked(seen, tables) ?? asked;
    },
    observe(ram) {
      if (!tables) return { names, company: null, compare: null, page: null, gameStyle };
      // With several players the command screen names the airline whose turn it is, beside its cash.
      const named = screen && /\$-?\d+K/.test(screen.small[26] ?? "") ? (screen.small[22] ?? "").slice(9, 17).trim() : "";
      if (named)
        for (let n = 0; n < 4; n++) {
          const at = (ram[AIRLINES + n * AIRLINE_SIZE + 0x40]! << 8) | ram[AIRLINES + n * AIRLINE_SIZE + 0x41]!;
          if (String.fromCharCode(...ram.subarray(at, at + named.length)) === named && ram[at + named.length] === 0) whose = n;
        }
      const company = readCompany(ram, tables, whose);
      return { names, company, compare: compareOf(screen, company, tables, asked), page: company && pageFor(screen), gameStyle };
    },
  };
}
