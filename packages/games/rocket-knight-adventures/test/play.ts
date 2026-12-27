import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { releaseOf } from "../facts.ts";
import { game } from "../module.ts";
import { wideView } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported");
export const rom = found ? cartridgeImage(new Uint8Array(readFileSync(found.copies![0].path))) : undefined;

/** The console the cartridge asks for by itself: European, 50 Hz. */
export function power(wide: boolean): Genesis {
  if (!rom) throw new Error("Cartridge required");
  const version = versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom).regions, "auto"));
  return new Genesis(rom, { version, sound: true, render: wide ? drawWide : true });
}

/** From power-on into the first stage; then a rocket burst to the right, one back to the left, and on to the right. */
export function buttons(f: number): string {
  if (f < 1500) return f > 200 && f % 100 < 6 ? "Start" : "";
  if (f < 1580) return "";
  const t = (f - 1580) % 400;
  // Holding the button fills the rocket; letting go with a direction held starts it.
  if (t < 90) return t > 60 ? "A+Right" : "A";
  if (t < 130) return "Right";
  if (t < 220) return t > 190 ? "A+Left" : "A";
  if (t < 250) return "Left";
  return "Right" + (f % 80 < 20 ? "+B" : "") + (f % 30 < 5 ? "+A" : "");
}

/** The same presses on two machines, one with the wide view: work RAM, video RAM and the console's part of the picture must stay the same. */
export function pair() {
  const plain = power(false);
  const wide = power(true);
  const rules = wideView(wide, releaseOf(wide.rom)!);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.panelsAtEdges = false;
  function step(pressed: string): void {
    rules.beforeFrame();
    // A bigger picture has no limit of sprites on a line; the plain one is given none either.
    plain.renderer!.spriteLimit = renderer.outWidth === 320;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(pressed));
      m.runFrame();
    }
    const at = "frame " + wide.frame;
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, " + at);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, " + at);
    const p = plain.renderer!;
    for (let y = 0; y < p.outHeight; y++) {
      const from = y * renderer.outWidth + renderer.left;
      const a = p.pixels.subarray(y * p.width, (y + 1) * p.width);
      for (let x = 0; x < p.width; x++)
        if (a[x] !== renderer.pixels[from + x]) assert.fail(`the console's picture differs at ${x}, ${y}, ${at}`);
    }
  }
  return { plain, wide, rules, renderer, step };
}
