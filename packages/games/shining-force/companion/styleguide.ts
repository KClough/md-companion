import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { SF_STYLE } from "../gamestyle.ts";
import { SF_PANEL_TEXT } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Shining Force",
  facts: SF_STYLE,
  text: SF_PANEL_TEXT,
  sound: true,
  presses: [
    [300, ""],
    [6, "Start"],
    [300, ""],
    [6, "Start"],
    [300, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "class and level, hit and magic points, items and spells, the shop's changes, the boards' keys",
      sample: [["HP 14/14  MP 8/8"]],
    },
    heading: {
      scale: "head",
      where: "member names, the summary line and the shop's item names",
      sample: [["Max", "gold"]],
    },
    figures: {
      scale: "head",
      where: "attack, defence, agility, move and experience on the Roster, and the shop's prices",
      sample: [["14  4  4  6"]],
    },
    tab: {
      scale: "body",
      where: "the panel name and tab buttons at the bottom",
      sample: [["Roster"]],
    },
    button: {
      scale: "body",
      where: "the shop's Weapons and Rings choice",
      sample: [["Weapons"]],
    },
  },
  meanings: {
    text: "white window lettering",
    back: "royal blue window background",
    gold: "the frame's rim; names and headings on the panels",
    bronze: "the frame's bevel; lines between members",
    peach: "items too dear for the coins on hand",
    black: "the frame's outer edge",
  },
};
