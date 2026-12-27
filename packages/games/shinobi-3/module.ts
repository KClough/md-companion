// Shinobi III (Sega Genesis): what is true of this game only. Pure.
//
// Identification, a wide view of every scene from the game's own map of it (wideview.ts), and the
// panels: the running round, the map of the scene with recent movement, the weapons and the moves.
// The catalogue also has a line for this game (id "shinobi-3"); this module is asked first.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { stripWatch } from "./gamestyle.ts";
import { sameCode } from "./level.ts";
import { groundWatch } from "./status.ts";
import { wideView } from "./wideview.ts";

/**
 * The verified dump: a Steam release file, header serial "MK-1136", region "U", header checksum
 * $0C42 valid, 1,048,576 bytes, no save memory; the hash is packages/machine/src/hash.ts's.
 */
export const FACTS: CartridgeFacts = {
  title: "Shinobi III: Return of the Ninja Master",
  productCodes: ["MK-1136"],
  romSize: 0x100000,
  verified: { "1E07D7998E3048FCFBA4238AE96496460E91B3A5": { version: "US", crc32: "5381506F" } },
};

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  // Not "shinobi-3": the catalogue's line has that id, and the library lists one game per id.
  id: "shinobi-iii",
  title: FACTS.title,
  identify,
  // A, B and C with the control type the game starts with.
  buttonNames: { A: "Ninjitsu", B: "Attack", C: "Jump" },
  touchNames: { A: "Ninjitsu", B: "Attack", C: "Jump" },
  // More of every scene on both sides (wideview.ts). A copy with other code keeps the console's picture.
  wideView: (machine) =>
    sameCode(machine.rom)
      ? wideView(machine)
      : { viewWidth: 320, viewHeight: 224, panelsAtEdges: false, forceConsole: false, scene: "other layout", beforeFrame: () => false },
  watch(m, feed) {
    const parts = [stripWatch(m, feed), groundWatch(m, feed)];
    return {
      reset() {
        for (const p of parts) p.reset?.();
      },
      afterFrame() {
        for (const p of parts) p.afterFrame();
      },
    };
  },
};
