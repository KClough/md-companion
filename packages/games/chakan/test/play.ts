import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found && cartridgeImage(new Uint8Array(readFileSync(found.path)));

export function power(hz: 50 | 60 = 60, wide = false): Genesis {
  if (!rom) throw new Error("Cartridge required");
  const version = versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom).regions, String(hz)));
  return new Genesis(rom, { version, sound: true, render: wide ? drawWide : true });
}

/** Buttons held for some frames, one after the other. */
export type Presses = readonly (readonly [frames: number, buttons: string])[];
export function* held(list: Presses): Generator<number> {
  for (const [frames, buttons] of list) for (let i = 0; i < frames; i++) yield buttonMask(buttons);
}
export function press(machine: Genesis, list: Presses): void {
  for (const mask of held(list)) {
    machine.setButtons(0, mask);
    machine.runFrame();
  }
}

/** From power-on to the portal place, right to the door of Air, through it, past its story, and a jump from its first rock. */
export const AIR: Presses = [
  [800, ""],
  [5, "Start"],
  [200, ""],
  [5, "Start"],
  [200, ""],
  [5, "Start"],
  [300, ""],
  [5, "Start"],
  [300, ""],
  [60, "Right"],
  [30, "Right+C"],
  [20, "Right"],
  [30, "Right+C"],
  [20, "Right"],
  [30, "Right+C"],
  [20, "Right"],
  [30, "Right+C"],
  [20, "Right"],
  [30, "Right+C"],
  [40, "Right"],
  [30, "Right+C"],
  [40, "Right"],
  [30, "Right+C"],
  [60, "Right"],
  [30, "Right+C"],
  [40, "Right"],
  [30, "Right+C"],
  [60, "Right"],
  [92, "Left"],
  [30, ""],
  [125, "Left"],
  [30, ""],
  [12, "Up+C"],
  [240, ""],
  [5, "Start"],
  [200, ""],
  [5, "Start"],
  [120, ""],
];
/** In the stage: the mixing screen opened and closed, then off the rock. */
export const AFTER: Presses = [
  [4, "Start"],
  [110, ""],
  [4, "Start"],
  [110, ""],
  [14, "Right"],
  [24, "Right+C"],
  [120, "Right"],
  [120, ""],
];
