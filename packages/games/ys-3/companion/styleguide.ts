import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { YS3_STYLE } from "../gamestyle.ts";
import { YS3_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Ys III: Wanderers from Ys",
  facts: YS3_STYLE,
  text: YS3_PANEL_TEXT,
  // The opening: Start through the titles to a new game, then B through its talk until the status bar,
  // whose letters give the look, is lit.
  presses: [
    ...Array.from({ length: 12 }, (_, i): [number, string] => (i % 2 ? [5, "Start"] : [95, ""])),
    ...Array.from({ length: 490 }, (_, i): [number, string] => (i % 2 ? [17, ""] : [3, "B"])),
  ],
  roles: {
    body: { scale: "body", where: "every line of Status and of the comparison", sample: [["Strength 20"]] },
    small: { scale: "small", where: "the comparison's notes and column names", sample: [["It works once you put it on."]] },
    heading: { scale: "head", where: "the piece compared and the answer; Adol's name and level", sample: [["Adol, level 2"]] },
    figures: { scale: "body", where: "all figures", sample: [["24 / 40"]] },
    tab: { scale: "body", where: "the tab names", sample: [["Status"]] },
    button: { scale: "body", where: "the Saves and Tweaks buttons", sample: [["Load"]] },
  },
  meanings: {
    text: "all text: the game's white",
    back: "the black of the game's boxes",
    window: "the comparison's heading: the green of the picture's frame",
    bar: "the orange of the game's bars",
  },
};
