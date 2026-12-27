import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TOEJAM_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

// The title and menus (one player), then onto the first island, where the status bar shows the letters.
const presses: [number, string][] = [
  [600, ""],
  [5, "Start"],
  [60, ""],
  [5, "Start"],
  [60, ""],
  [5, "Down"],
  [20, ""],
  [5, "Start"],
  [60, ""],
  [5, "Start"],
  [300, ""],
];

// The font has one case (gamestyle.ts) and the panels set every word in it, so the samples are written that way.
export const STYLE_GUIDE: StyleGuideData = {
  title: "ToeJam & Earl",
  facts: TOEJAM_STYLE,
  text,
  presses,
  roles: {
    body: {
      scale: "body",
      where: "Names of presents and Earthlings (sentences and figures are plain letters of the same Size)",
      sample: [["super hitops"], ["hamster ball"]],
    },
    small: {
      scale: "small",
      where: "Not used: nothing is smaller than the names",
      sample: [["lives"]],
    },
    heading: { scale: "head", where: "The players' names", sample: [["toejam"], ["earl"]] },
    figures: { scale: "large", where: "Not used: figures are plain letters", sample: [["17 / 23"]] },
    tab: { scale: "body", where: "Panel names", sample: [["status"]] },
    button: { scale: "body", where: "Map buttons", sample: [["fit"], ["secrets"]] },
    map: { scale: "small", where: "The key beside the map is in plain letters", sample: [["level 2"]] },
  },
  meanings: {
    text: "The status bar's yellow letters",
    back: "The status bar's dark navy",
    purple: "The status bar's border band: frames and outlines",
    orange: "The streaks in the border and the bar's word art: buttons that are on",
  },
};
