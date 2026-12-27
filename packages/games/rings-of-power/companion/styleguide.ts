import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ROP_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Rings of Power",
  facts: ROP_STYLE,
  text,
  // Power-on to a new game in play (the same presses as bot/mind.ts), then a second for the look.
  presses: [
    [2200, ""],
    [6, "Start"],
    [94, ""],
    [6, "Down"],
    [30, ""],
    [6, "Start"],
    [1400, ""],
  ],
  roles: {
    body: { scale: "body", where: "Supplies, the members' figures and the checklist", sample: [["Food 2400   Water 2380"]] },
    small: { scale: "body", where: "Notes, the map's line and where each ring is sought", sample: [["Search the eastern desert."]] },
    heading: { scale: "head", where: "The Goals panel's headings", sample: [["Rings held 1 / 11"]] },
    figures: { scale: "body", where: "Gold, health, food and water", sample: [["Gold 1000"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Goals"]] },
    button: { scale: "body", where: "The map's buttons and the checklist", sample: [["Pin here"]] },
    map: { scale: "body", where: "The line over the map", sample: [["X 117   Y 113"]] },
  },
  meanings: {
    text: "The white of the side menu's marked row",
    back: "The dark brown of the side menu's palette line",
    stone: "The menu's dusty rose stone (our lines and outlines)",
    yellow: "The yellow of the same line (our headings and Power bars)",
    red: "The red of the menu's bars (our Health bars)",
  },
};
