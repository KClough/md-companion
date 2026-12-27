// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { knownCartridge } from "../track.ts";
import { wideView } from "../wideview.ts";

export const rom = findGames()
  .filter((g) => g.known.game.id === game.id)
  .flatMap((g) => g.copies ?? [])
  .map((copy) => cartridgeImage(new Uint8Array(readFileSync(copy.path))))
  .find((image) => knownCartridge(image));

/** From power-on: a press at each frame named, held for a few frames. The first choice goes left to one player; the second right to the challenge, or left to head to head. */
function menus(f: number, challenge: boolean): string {
  const presses: [from: number, frames: number, button: string][] = [
    [320, 4, "Start"],
    [504, 10, "Left"],
    [534, 4, "Start"],
    [738, 10, challenge ? "Right" : "Left"],
    [768, 4, "Start"],
    [972, 4, "Start"],
    [1176, 4, "Start"],
    [1380, 4, "Start"],
    [1584, 4, "Start"],
  ];
  return presses.find(([from, frames]) => f >= from && f < from + frames)?.[2] ?? "";
}

/** The frame by which the qualifying race is up, and presses for it: a turn to the right now and then. */
export const RACE = 1500;
export function play(f: number): string {
  if (f < RACE) return menus(f, true);
  const at = f - RACE;
  const turns: [from: number, to: number][] = [
    [175, 187],
    [300, 312],
    [480, 505],
    [640, 665],
    [900, 925],
    [1100, 1130],
    [1500, 1530],
    [1900, 1930],
    [2300, 2330],
  ];
  return turns.some(([from, to]) => at >= from && at < to) ? "B+Right" : "B";
}
export const playPair = (f: number): string => (f < 1700 ? menus(f, false) : "B");

/** The same presses on two machines, one with the bigger picture. After every frame work RAM, video RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480, height = 270) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
  // The list of places stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const step = (buttons: string): void => {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === renderer.width && renderer.outHeight === 224;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(buttons));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + wide.frame);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, frame " + wide.frame);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const a = p.pixels.subarray(y * p.outWidth, (y + 1) * p.outWidth);
      const at = (y + renderer.top) * renderer.outWidth + renderer.left;
      const x = a.findIndex((c, i) => c !== renderer.pixels[at + i]);
      if (x >= 0) assert.fail(`the console's picture differs at ${x}, ${y}, frame ${wide.frame}`);
    }
  };
  return { plain, wide, rules, renderer, step };
}
