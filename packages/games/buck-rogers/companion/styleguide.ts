import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { BUCK_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Buck Rogers: Countdown to Doomsday",
  facts: BUCK_STYLE,
  text,
  capitalsOnly: true,
  // The route's own timing was measured with sound on.
  sound: true,
  // Power-on, past the title, and the first two answers of the opening menus (the first presses of
  // the route in ../bot): the letters first stand on the boxes' black at about frame 3990.
  presses: [
    [3400, ""],
    [4, "Start"],
    [200, ""],
    [4, "Start"],
    [200, ""],
    [4, "Right"],
    [40, ""],
    [4, "Right"],
    [40, ""],
    [4, "Right"],
    [40, ""],
    [4, "C"],
    [300, ""],
  ],
  roles: {
    body: {
      scale: "body",
      where: "Journal lines; a member's kind and level",
      sample: [["Human warrior, level 2"]],
    },
    small: {
      scale: "small",
      where: "Only beside the map: Ahead, Way back, the key",
      sample: [["Way back: 7 steps, first south."]],
    },
    heading: { scale: "head", where: "The floor's name; a journal part's place", sample: [["Deck 2", "heading"]] },
    figures: { scale: "head", where: "A member's name; chances and harm on Fight and Skills", sample: [["Talon", "name"], ["45%"]] },
    button: { scale: "small", where: "The map's buttons (those of Goals are as large as the text)", sample: [["North up"], ["Here"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Journal"]] },
    map: { scale: "small", where: "The map's key", sample: [["White: walls. Amber: a door."]] },
  },
  meanings: {
    text: "The yellow of the game's ordinary text",
    back: "The black the game's boxes stand on",
    warning: "The red line of the game's text (a member who is down)",
    name: "The green the game writes a name in (the team's names, the hit bars)",
    heading: "The white of the game's headings (ours too)",
    frame: "The light blue of the boxes' frame (the lines between parts)",
  },
};
