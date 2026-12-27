import assert from "node:assert/strict";
import { test } from "node:test";
import { woodsButtons } from "../bot/woods.ts";
import { word } from "../map.ts";
import { FarObjects } from "../objects.ts";
import { inspectEdges } from "./edges.ts";
import { pair } from "./pair.ts";
import { advance, power, rom } from "./play.ts";

const s16 = (v: number) => (v << 16) >> 16;

test("Every object the game draws comes out the same from the cartridge's pictures", { skip: !rom }, () => {
  const m = power(60);
  const far = new FarObjects(m);
  const kinds = new Set<number>();
  let checked = 0;
  advance(m, 950, woodsButtons);
  // The same place the module looks at: the list is ready and about to be sent.
  m.onExec(0xaed7a, () => {
    const { ram } = m;
    far.left = far.right = 512;
    for (let at = 0x152a; at < 0x152a + 50 * 46; at += 46) {
      const kind = ram[at + 10];
      const base = (word(ram, at + 36) * 65536 + word(ram, at + 38)) >>> 5;
      const picture = ram[at + 8];
      // In use, in the picture, shown, not the player, with its present picture sent to video memory.
      if (!ram[at + 12] || ram[at + 13] || !kind || kind & 0x80 || !base || !(ram[at + 43] || ram[at + 42] === picture)) continue;
      const list = word(ram, at + 34);
      far.clear();
      far.add(
        kind,
        picture,
        ram[at + 11] >= 128,
        s16(word(ram, at)) - word(ram, 0x11d2),
        s16(word(ram, at + 4)) - s16(word(ram, 0x11d8)),
        word(ram, list + 4) & 0xe000,
      );
      let n = 0;
      for (let i = 0; i < word(ram, at + 40); i++) {
        const e = list + i * 8;
        const y = s16(word(ram, e)) - 128;
        // Unused places, and pieces wholly above the picture or under the status bar, which the sides leave out.
        if (word(ram, e + 6) === 1 || y >= 176 || y <= -32) continue;
        const [x, top, size, attr] = far.entries.subarray(n * 4, n * 4 + 4);
        assert.deepEqual(
          [x, top, size],
          [s16(word(ram, e + 6)) - 128, y, ram[e + 2] & 15],
          `kind ${kind} picture ${picture} at ${m.frame}`,
        );
        const own = attr & 2047,
          tile = word(ram, e + 4) & 2047,
          tiles = ((size >> 2) + 1) * ((size & 3) + 1);
        assert.equal(attr & 0xf800, word(ram, e + 4) & 0xf800);
        assert.equal(
          Buffer.compare(far.tiles.subarray(own * 32, (own + tiles) * 32), m.vdp.vram.subarray(tile * 32, (tile + tiles) * 32)),
          0,
          `tiles of kind ${kind} picture ${picture} at ${m.frame}`,
        );
        n++;
        checked++;
      }
      kinds.add(kind & 63);
    }
  });
  advance(m, 2700, woodsButtons);
  assert.ok(checked > 8000, String(checked));
  assert.ok(kinds.size > 8, [...kinds].join());
});

test("What the stage starts at rest stands in the side before the player's place starts it", { skip: !rom }, () => {
  const { plain, wide, rules, step } = pair(60, 860);
  advance(plain, 1000, woodsButtons);
  wide.restore(plain.snapshot());
  const stats = inspectEdges(wide);
  const far = rules as unknown as { extraCount: number; extraEntry: Int16Array };
  // The next entries of the stage's list wait still; once started they are the game's, at the very same place.
  let last = new Map<number, number>();
  let started = 0;
  for (let f = 1001; f <= 2150; f++) {
    const before = word(plain.ram, 0x14d8);
    step(woodsButtons);
    const { ram } = plain;
    const waiting = new Map<number, number>();
    for (let at = word(ram, 0x14d8); word(ram, at) !== 0xffff; at += 12) {
      const x = word(ram, at + 2) - word(ram, 0x11d2);
      if (ram[at + 7] === 9 && x < 540) waiting.set(at, x);
    }
    for (const [at, x] of waiting) {
      let found = false;
      for (let n = 0; n < far.extraCount; n++) if (Math.abs(far.extraEntry[n * 4] - x) <= 4) found = true;
      assert.ok(found, `waiting ${at.toString(16)} at ${x}, frame ${f}`);
    }
    if (word(ram, 0x14d8) !== before && last.has(before)) started++;
    last = waiting;
  }
  assert.equal(started, 1);
  assert.ok(stats.frames > 1140 && stats.right > 100000, JSON.stringify(stats));
});
