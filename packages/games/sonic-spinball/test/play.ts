// The cartridge on this computer and scripted presses. Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
const path = found?.copies?.[0]?.path;
export const rom = path ? cartridgeImage(new Uint8Array(readFileSync(path))) : undefined;

/** Start through the titles into the first table, then left and right with both flippers: up from the start into the caves. */
export function play(f: number): string {
  if (f < 460) return f > 200 && f % 120 < 6 ? "Start" : "";
  return (f % 400 < 230 ? "Right" : "Left") + (f % 46 < 14 ? "+A+B" : "");
}

/** The same presses on two machines, one with the bigger picture. After every frame work RAM, video RAM and the console's own picture must be the same on both. */
export function pair(cartridge: Uint8Array, width = 480, height = 270) {
  const plain = new Genesis(cartridge, { sound: true, render: true });
  const wide = new Genesis(cartridge, { sound: true, render: drawWide });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
  // The score strip stays where the console has it, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const step = (buttons: string): void => {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320 && renderer.outHeight === 224;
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
