// Castlevania: Bloodlines (Sega Genesis): the catalogue line with a wide view and Tweaks.
//
// The wide view continues the scroll planes sideways as far as the game keeps them true, in play
// only (wideview.ts); the Tweaks (houserules.ts) are ROM patches, each keeping the ROM's power-on
// sum. Two chords of the game have a button of their own (buttons.ts). The panels are registered in
// ../index.ts; the map's picture comes from map.ts.

import type { GameModule } from "../../machine/src/game.ts";
import { castlevaniaBloodlines } from "../catalogue/games.ts";
import { mapButtons } from "./buttons.ts";
import { HOUSE_RULES, SHORT_OPENING } from "./houserules.ts";
import { watch as styleWatch } from "./gamestyle.ts";
import { watch as mapWatch } from "./map.ts";
import { hasSpriteLayout } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...castlevaniaBloodlines,
  wideView(machine) {
    if (hasSpriteLayout(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
  watch(machine, feed) {
    const both = [styleWatch(machine, feed), mapWatch(machine, feed)];
    return {
      afterFrame() {
        for (const w of both) w.afterFrame();
      },
      reset() {
        for (const w of both) w.reset();
      },
    };
  },
  mapButtons,
  // On the lower right shoulder and the free face button, so that the thumb stays on strike and jump.
  defaultButtons: { pad: { X: ["7"], Y: ["3"], panelNext: [""] }, keys: { X: ["KeyF"], Y: ["KeyV"] } },
  buttonNames: { A: "Strike", B: "Jump", C: "Throw the special", X: "Strong throw", Y: "Eric: high leap. John: swing (hold in the air)" },
  touchNames: { A: "Strike", B: "Jump", C: "Throw", X: "Strong", Y: "Leap" },
  houseRules: [...HOUSE_RULES, SHORT_OPENING],
};
