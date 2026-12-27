import type { GameModule } from "../../machine/src/game.ts";
import { wideView } from "./wideview.ts";
import { identify, region } from "./builds.ts";
import { houseRules } from "./houserules.ts";
import { watch } from "./gamestyle.ts";
export { identify, region, FACTS, SHA1_US, SHA1_EU, ROM_SIZE } from "./builds.ts";

export const game: GameModule = {
  id: "crusader-of-centy",
  title: "Crusader of Centy / Soleil",
  identify,
  region,
  houseRules,
  wideView,
  watch,
  buttonsHelp:
    "In play <b>A</b> talks or attacks, <b>B</b> jumps once learned, <b>C</b> uses the selected animal, and <b>Start</b> opens the menu. With the Walking speed Tweak on, hold <b>X</b>, <b>Y</b> or <b>Z</b> to walk faster.",
};
