import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { HZ_STYLE } from "../gamestyle.ts";
import { HZ_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Herzog Zwei",
  facts: HZ_STYLE,
  text: HZ_PANEL_TEXT,
  // The game waits on its sound processor at the menus.
  sound: true,
  // Start through the title to the configuration screen, A into a
  // one-player battle, then C opens the order menu, whose look this reads.
  presses: [
    [400, ""],
    ...Array.from({ length: 5 }, (): [number, string][] => [
      [5, "Start"],
      [295, ""],
    ]).flat(),
    [700, ""],
    ...Array.from({ length: 4 }, (): [number, string][] => [
      [5, "A"],
      [295, ""],
    ]).flat(),
    [300, ""],
    [5, "C"],
    [200, ""],
  ],
  roles: {
    body: { scale: "body", where: "the Status rows, everything on the Buy panel, notes", sample: [["Armour "], ["Bases held"]] },
    small: { scale: "body", where: "the Map panel's key", sample: [["Your outposts are red"]] },
    heading: { scale: "head", where: "the Status panel's sides", sample: [["You "], ["Computer"]] },
    figures: { scale: "body", where: "the Status figures and the Buy panel's costs", sample: [["10440", "figure"]] },
    tab: { scale: "body", where: "the tab names", sample: [["Status"]] },
    button: { scale: "body", where: "Lift, Drop, Look and the Status panel's button", sample: [["Lift"]] },
    map: { scale: "body", where: "the Map panel's key", sample: [["The box is the console's view"]] },
  },
  meanings: {
    text: "labels and rows: the order menu's cyan",
    back: "behind everything: the black around the order menu",
    figure: "figures and costs: the order menu's yellow prices",
    white: "the money sign in the order menu",
  },
};
