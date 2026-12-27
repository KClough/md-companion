// The releases on this computer, and scripted presses: to the first round, and to any round by the game's own round
// select (a word typed on its password page). Nothing is written into the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { sha1Hex } from "../../../machine/src/hash.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { candidateFiles, readConfig } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { BACK, FRONT, mapEntry, word } from "../map.ts";
import { wideView } from "../wideview.ts";

/** The US and European cartridge; the Steam file is the same, byte for byte. */
export const WEST = "1D15FF596DD4F3B2C1212A2E0C6E2B72F62C001E";
/** The Japanese and Korean cartridge: other code, the same work RAM. */
export const EAST = "A4DD8DC0B673AFE7372BA9C05C8D6090302DCF4E";

export const files = candidateFiles(readConfig()).filter((f) => /ristar/i.test(f));
export const load = (path: string): Uint8Array => cartridgeImage(new Uint8Array(readFileSync(path)));
const bySum = new Map(files.map((f) => [sha1Hex(load(f)), f]));
export const west = bySum.get(WEST);
export const east = bySum.get(EAST);

export function power(path: string, hz?: 50 | 60, wide = false): Genesis {
  const rom = load(path);
  const version = versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom).regions, hz && String(hz)));
  return new Genesis(rom, { version, sound: true, render: wide ? drawWide : true });
}

export type Input = (frame: number) => string;
/** Start through the logos and the title into round 1-1, then to the right with jumps and grabs. */
export const play: Input = (f) => {
  if (f < 1400) return f > 300 && f % 130 < 6 ? "Start" : "";
  return walk(f);
};
/** Right, with jumps and grabs. */
export const walk: Input = (f) => (f % 160 < 24 ? "Up+B" : f % 40 < 20 ? "Right+A" : "Right");
/** Both ways, so that the camera turns. */
export const wander: Input = (f) => (f % 700 < 420 ? walk(f) : f % 40 < 20 ? "Left+A" : "Left");

export function advance(m: Genesis, frames: number, input: Input): void {
  for (const end = m.frame + frames; m.frame < end; ) {
    m.setButtons(0, buttonMask(input(m.frame)));
    m.runFrame();
  }
}

/** The game's own round select, opened by a word on the password page. */
export function roundSelect(m: Genesis): void {
  const presses = new Map<number, string>();
  let f = 900;
  const press = (button: string, wait: number) => {
    presses.set(f, button);
    f += wait;
  };
  press("Start", 400);
  press("Start", 150);
  press("Down", 100);
  press("Start", 200);
  for (let i = 0; i < 3; i++) press("Down", 60);
  press("A", 170);
  // Seven letters to a row; the last row ends with END.
  let at = 0;
  for (const c of "ILOVEU>") {
    const to = c === ">" ? 27 : c.charCodeAt(0) - 65;
    for (; Math.floor(at / 7) < Math.floor(to / 7); at += 7) press("Down", 16);
    for (; Math.floor(at / 7) > Math.floor(to / 7); at -= 7) press("Up", 16);
    for (; at < to; at++) press("Right", 16);
    for (; at > to; at--) press("Left", 16);
    press("A", 16);
  }
  f += 244;
  press("Start", 80);
  press("Start", 300);
  advance(m, f, (now) => {
    for (let i = 0; i < 5; i++) if (presses.has(now - i)) return presses.get(now - i)!;
    return "";
  });
  assert.equal(m.ram[0xfe04] & 4, 4, "the word opens the round select");
}

/** On the round select: one round further. */
export function nextRound(m: Genesis): void {
  const from = m.frame;
  advance(m, 130, (f) => (f < from + 5 ? "Right" : ""));
}

export function inPlay(m: Genesis): boolean {
  return word(m.ram, 0xea00) === 12 && word(m.ram, 0xea02) === 5;
}

/** Identical input and timing, one ordinary picture and one with margins. */
export function pair(path: string, hz: 50 | 60 | undefined, width: number, height: number) {
  const plain = power(path, hz);
  const wide = power(path, hz, true);
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = width;
  rules.viewHeight = height;
  /** `snow`: pixels of the console's part that may differ, see THE_SLOPE in rounds.ts. */
  const step = (button: string, snow = 0) => {
    rules.beforeFrame();
    const big = renderer.outWidth !== renderer.width;
    // A bigger picture has no sprite limit: the same on both sides. The status display is moved in it.
    plain.renderer!.spriteLimit = !big;
    for (const m of [plain, wide]) {
      m.setButtons(0, buttonMask(button));
      m.runFrame();
    }
    assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM at " + wide.frame);
    assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video memory at " + wide.frame);
    const a = plain.renderer!;
    let other = 0;
    for (let y = 0; y < a.outHeight; y++) {
      const from = (y + renderer.top) * renderer.outWidth + renderer.left;
      for (let x = 0; x < a.width; x++) {
        if (a.pixels[y * a.width + x] !== renderer.pixels[from + x] && ++other > snow)
          assert.fail(`the console's picture at ${[wide.frame, x, y]}`);
      }
    }
    return other;
  };
  const both = (state: MachineState) => {
    plain.restore(state);
    wide.restore(state);
  };
  return { plain, wide, rules, renderer, step, both };
}

/**
 * How many cells the front and far planes hold that are not the map's, over all 512 pixels the chip keeps: what lies
 * right of the console's picture is what the sides showed before the game drew it.
 */
export function unlike(m: Genesis, cameraX: number, cameraY: number, farY: number): [number, number] {
  // A shake takes the camera a pixel above the round's top.
  const signed = (v: number) => (v << 16) >> 16;
  const { ram, vdp } = m;
  const bad: [number, number] = [0, 0];
  for (const layer of [0, 1]) {
    const x0 = layer ? 0 : (cameraX >> 4) * 2;
    const y0 = Math.max(0, signed(layer ? farY : cameraY) >> 4) * 2;
    for (let y = y0; y < y0 + 28; y++) {
      for (let x = x0; x < x0 + 64; x++) {
        const at = (layer ? 0xe000 : 0xc000) + (y & 31) * 128 + (x & 63) * 2;
        if (word(vdp.vram, at) !== mapEntry(ram, layer ? BACK : FRONT, x, y)) bad[layer]++;
      }
    }
  }
  return bad;
}
