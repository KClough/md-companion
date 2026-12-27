// The comparison panel of Phantasy Star III (../compare.ts): the shared before-and-after table
// (packages/games/shared/comparetable.ts) under this game's names for the tab.

import { comparePanel as table } from "../../shared/comparetable.ts";
import type { CompareView } from "../compare.ts";

export { layout, wrap } from "../../shared/comparetable.ts";
export type { Measure } from "../../shared/comparetable.ts";

export const comparePanel = table<CompareView>({
  tab: (view) =>
    ({
      buy: "Shop",
      use: "Shop",
      sell: "Shop",
      equip: "Equip",
      found: "Found",
      technique: "Techniques",
      level: "Level",
      idle: view.title,
    })[view.kind],
  // A tap puts the table of a level gained away; a choice stays as long as the game asks for it.
  tap: (view) => (view.kind === "level" ? { levelSeen: true } : null),
});
