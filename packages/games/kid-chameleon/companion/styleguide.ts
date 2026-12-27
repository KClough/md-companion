import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { kidStyle } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Kid Chameleon",
  facts: kidStyle,
  text,
  presses: [[700, ""]],
  roles: {
    body: { scale: "body", where: "Status, the ways on and the key to the map", sample: [["HITS 3 OF 3"]] },
    small: { scale: "body", where: "Notes use the body size", sample: [["START A LEVEL"]] },
    heading: { scale: "head", where: "Level name", sample: [["BLUE LAKE WOODS II"]] },
    figures: { scale: "body", where: "Time remaining", sample: [["2:31"]] },
    tab: { scale: "body", where: "Tab name", sample: [["STATUS"]] },
    button: { scale: "body", where: "Save and Tweak controls", sample: [["SAVE"]] },
    map: { scale: "body", where: "Key to the map", sample: [["HIDDEN BLOCK"]] },
  },
  meanings: { text: "Story letters", back: "Black behind the opening text" },
};
