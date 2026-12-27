import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { DD_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Dungeons & Dragons: Warriors of the Eternal Sun",
  facts: DD_STYLE,
  text,
  // Power-on to the default party in play (the presses of the module's test), then two seconds for the look.
  presses: [
    [401, ""],
    [4, "Start"],
    [612, ""],
    [4, "A"],
    [116, ""],
    [4, "A"],
    [116, ""],
    [4, "A"],
    [340, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "Each member's name, hit points, weapon and armour class; the line under the map",
      sample: [["Sword: hit +3, damage 4-9 · AC 6"]],
    },
    small: { scale: "small", where: "A member's class and spells; a comparison's notes", sample: [["Spells 1 of 1: Magic Missile"]] },
    heading: {
      scale: "head",
      where: "The map's title; a comparison's thing, price and answer",
      sample: [["Best for Rowan: damage 2-5 to 2-7.", "wood"]],
    },
    button: { scale: "small", where: "The map book's buttons", sample: [["Journal"], ["Pin"], ["Near"]] },
    figures: { scale: "body", where: "Hit points", sample: [["HP 10/10"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Party"]] },
    map: { scale: "head", where: "The line over the map", sample: [["Dungeon North 10, 7", "wood"]] },
  },
  meanings: {
    text: "The white capitals of the menus",
    back: "The line's darker slate, under the menus' own grey-blue",
    slate: "The darker slate of the menus' line (the portraits' boxes)",
    wood: "The lightest wood of the menus' frame (names and headings)",
    green: "The status page's hit-point gauges (our hit-point bars)",
  },
};
