import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { DUNE_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Dune: The Battle for Arrakis",
  facts: DUNE_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM: two seconds of power-on are enough.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Every word on the Build, Status, Goal and Rules pages", sample: [["WINDTRAP"], ["ATREIDES (YOU)"]] },
    figures: {
      scale: "body",
      where: "Costs and the Status figures, in sky blue",
      sample: [
        ["300", "sky"],
        ["50/100", "sky"],
      ],
    },
    tab: { scale: "body", where: "Panel names", sample: [["BUILD"]] },
    button: { scale: "body", where: "The Map panel's buttons", sample: [["WHOLE MAP"]] },
    map: { scale: "body", where: "The simple map's key and notes", sample: [["YOURS"], ["TOP SCREEN"]] },
  },
  meanings: {
    text: "The white letters of the menus",
    back: "A deep brown of the menus' sandy backdrop",
    sand: "Outlines, column names and notes (the backdrop's light sand)",
    sky: "Figures: costs, credits, power (the password box's sky blue)",
    yellow: "What is lit: the chosen tab, your own house's row",
  },
};
