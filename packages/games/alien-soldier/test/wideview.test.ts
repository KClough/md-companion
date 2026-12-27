// The opening of stage 1 with the wide view and without it: the same game, and the same picture in the middle.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { CAMERA_X } from "../memory.ts";
import { wideView } from "../wideview.ts";
import { OPENING, power, rom } from "./play.ts";

const WIDTH = 480;

test("stage 1 is wider, one size from black to black, and the console's part and work RAM stay as they were", { skip: !rom }, () => {
  const plain = power();
  // The chip leaves out pieces when a line is too full; the wide picture never does, so the plain one may not either.
  plain.renderer!.spriteLimit = false;
  const wide = power(true);
  const view = wideView(wide);
  view.viewWidth = WIDTH;
  let given = 0;
  let sizes = "";
  const run = (frames: number, buttons: string) => {
    for (let i = 0; i < frames; i++, given++) {
      const mask = buttons ? buttonMask(buttons) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      view.beforeFrame();
      plain.runFrame();
      wide.runFrame();
      const [a, b] = [plain.renderer!, wide.renderer!];
      const size = String(b.outWidth);
      if (!sizes.endsWith(size)) sizes += " " + size;
      if (given % 16 !== 0) continue;
      assert.ok(Buffer.from(plain.ram).equals(Buffer.from(wide.ram)), `work RAM at ${given}`);
      if (given % 64 !== 0) continue;
      const own = a.outWidth;
      const left = b.outWidth === WIDTH ? wideRenderer(wide)!.left : 0;
      for (let y = 0; y < 224; y++) {
        const [at, from] = [y * own, y * b.outWidth + left];
        assert.ok(
          Buffer.from(b.pixels.slice(from, from + own).buffer).equals(Buffer.from(a.pixels.slice(at, at + own).buffer)),
          `line ${y} at ${given}`,
        );
      }
    }
  };
  for (const [frames, buttons] of OPENING) run(frames, buttons);
  for (let i = 0; i < 12; i++) {
    run(60, "Right+B");
    run(26, "Right+C");
    run(40, "Right+B");
  }
  assert.match(sizes, /^( 256| 320)+ 480$/);
  assert.ok(word(wide.ram, CAMERA_X) > 160, "he got on");
});
