import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ENTER_LABYRINTH_HOLDS, NEW_ADVENTURE_HOLDS } from "../bot/reach.ts";
import { SITD_STYLE } from "../gamestyle.ts";
import { SITD_PANEL_TEXT } from "./panelstyle.ts";

const tapC = (times: number): [number, string][] => Array.from({ length: times }, (_, i) => [i % 2 ? 20 : 6, i % 2 ? "" : "C"]);

export const STYLE_GUIDE: StyleGuideData = {
  title: "Shining in the Darkness",
  facts: SITD_STYLE,
  text: SITD_PANEL_TEXT,
  // The route's opening (bot/reach.ts): a new adventure, the castle's opening scenes (193 presses of
  // C), the town, the labyrinth's entrance, then C for the menu, whose windows give the look (first
  // read at frame 7620).
  presses: [
    ...NEW_ADVENTURE_HOLDS.map(([n, b]): [number, string] => [n, b]),
    ...tapC(2 * 193),
    [60, ""],
    [8, "B"],
    [120, ""],
    ...tapC(2 * 10),
    [60, ""],
    ...ENTER_LABYRINTH_HOLDS.map(([n, b]): [number, string] => [n, b]),
    [120, ""],
    [8, "C"],
    [60, ""],
  ],
  roles: {
    body: { scale: "body", where: "the goal line, levels, bars and every other row", sample: [["NEXT: TRIAL OF STRENGTH"]] },
    small: { scale: "small", where: "the letters on the map's squares", sample: [["A B C"]] },
    heading: { scale: "head", where: "names on the party cards", sample: [["HIRO"]] },
    figures: { scale: "body", where: "hit points and magic points inside the bars, and the gold", sample: [["24 / 24"]] },
    tab: { scale: "body", where: "the tab names", sample: [["LABYRINTH 1"]] },
    button: { scale: "body", where: "Unexplored on the Map, the Saves and Tweaks buttons", sample: [["UNEXPLORED: SHOWN"]] },
    map: { scale: "body", where: "the list beside the map", sample: [["STAIRS UP"], ["TO LEVEL 3"]] },
  },
  meanings: {
    text: "all text: the game's white",
    back: "inside the game's windows: its blue",
    screen: "behind the panels: the black around the game's windows",
    window: "the goal line, as one of the game's windows",
  },
};
