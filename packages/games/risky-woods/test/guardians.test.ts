import assert from "node:assert/strict";
import { test } from "node:test";
import { wideRenderer } from "../../../wideview/render.ts";
import { word } from "../map.ts";
import { wideView } from "../wideview.ts";
import { advance, play, power, rom } from "./play.ts";

const s16 = (v: number) => (v << 16) >> 16;

// Made up, to look at the view only: the first stage is swapped for a guardian's room as it starts,
// and the player is carried along it with the energy kept up. Not a way through the game.
test("A guardian partly in the console's picture is whole in the side", { skip: !rom }, () => {
  const m = power(60, true);
  const renderer = wideRenderer(m)!;
  let number = 0;
  m.onExec(0xba4bc, () => {
    m.ram[0x14c5] = number;
  });
  m.onExec(0xba6f2, () => {
    const { ram } = m;
    if (ram[0x1100] !== 0xff || word(ram, 0x110c) !== 0) return;
    const at = word(ram, 0x1108);
    const x = word(ram, at) + (word(ram, at) - word(ram, 0x11d0) < 190 ? 4 : 0);
    ram.set([x >> 8, x & 255], at);
    ram.set([0, 40], at + 4);
    ram[0x1156] = 0xb0;
  });
  advance(m, 520);
  const start = m.snapshot();
  const rules = wideView(m) as ReturnType<typeof wideView> & { extraCount: number; extraEntry: Int16Array };
  // Wide enough for every piece of the largest.
  rules.viewWidth = 1000;
  for (number = 9; number <= 12; number++) {
    m.restore(start);
    let away = 0;
    while (m.frame < 1900) {
      rules.beforeFrame();
      advance(m, m.frame + 1, (i) => (i < 1000 ? play(i) : ""));
      if (!renderer.mapDrawn) continue;
      // The game keeps the height and size of a piece it puts away at the far left. An unused place has no height.
      for (let e = 0x215c; e < 0x215c + 640; e += 8) {
        const y = s16(word(m.ram, e)) - 128;
        if (word(m.ram, e + 6) !== 1 || word(m.ram, e) === 0 || y <= -32 || y >= 176) continue;
        away++;
        let found = false;
        for (let n = 0; n < rules.extraCount * 4; n += 4)
          if (rules.extraEntry[n] >= 384 && rules.extraEntry[n + 1] === y && rules.extraEntry[n + 2] === (m.ram[e + 2] & 15)) found = true;
        assert.ok(found, `room ${number}, frame ${m.frame}: the piece at height ${y} is missing`);
      }
    }
    assert.ok(away > 0, `room ${number}: the guardian reached past the picture`);
  }
});
