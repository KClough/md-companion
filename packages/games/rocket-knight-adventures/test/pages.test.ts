import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { Sheet } from "../../shared/sheet.ts";
import { hitsLeft, mapButtons, place, RELEASES, releaseOf, things, Watcher } from "../facts.ts";
import { blowsLeft, crystalsToLife, drawDifficulty, drawMoves, drawStatus, keyOf, moves, opening } from "../pagepanels.ts";
import type { View } from "../panels.ts";

const put = (b: Uint8Array, at: number, v: number): void => {
  b[at] = (v >> 8) & 255;
  b[at + 1] = v & 255;
};
/** A made-up cartridge with one release's code in its places, and work RAM with a stage being played. */
function made(n: number) {
  const r = RELEASES[n];
  const rom = new Uint8Array(0x100000);
  put(rom, r.builder, 0x47f9);
  put(rom, r.builder + 2, r.shapes >> 16);
  put(rom, r.builder + 4, r.shapes);
  put(rom, r.column, 0x2078);
  put(rom, r.column + 2, 0xb1fa);
  const ram = new Uint8Array(0x10000);
  put(ram, 0xb002, 4);
  put(ram, 0xc000, 1);
  put(ram, 0xfb12, 2);
  put(ram, 0xb1e4, 2048 - 32);
  put(ram, 0xb1e6, 2048 - 32);
  return { rom, ram, machine: { rom, ram } as unknown as Genesis };
}

test("a release is known by its own code; another cartridge is not", () => {
  RELEASES.forEach((r, n) => {
    assert.equal(releaseOf(made(n).rom), r);
  });
  assert.equal(releaseOf(new Uint8Array(0x100000)), null);
});

test("finds come from the part's table and go once they are taken", () => {
  const { rom, ram } = made(1);
  const table = 0x9000;
  put(rom, RELEASES[1].things + 8 + 2, table);
  // Square 8 of the plan: a life, and a crystal on land of another part.
  for (let i = 0; i <= 64; i++) put(rom, table + i * 2, i <= 8 ? 200 : 216);
  [
    [224, 352, 0x68, 0],
    [100, 1500, 0x66, 1],
  ].forEach((t, i) => {
    t.forEach((v, k) => {
      put(rom, table + 200 + i * 8 + k * 2, v);
    });
  });
  assert.equal(place(ram)?.key, "1-2");
  assert.deepEqual(things(ram, rom, RELEASES[1]), [{ find: "life", x: 224, y: 352 }]);
  // Its bit is set and nothing awake answers for it: taken.
  ram[0xb880 + 8 * 4 + 3] = 1;
  assert.deepEqual(things(ram, rom, RELEASES[1]), []);
  // Awake in the picture: still there.
  put(ram, 0xc300, 0x68);
  ram[0xc327] = 8;
  put(ram, 0xc332, 0xb880 + 8 * 4);
  assert.equal(things(ram, rom, RELEASES[1]).length, 1);
});

test("a guardian is counted from its full strength, and all one blow takes is one blow", () => {
  const { ram } = made(0);
  const w = new Watcher();
  put(ram, 0xc500, 0x5a);
  put(ram, 0xc540, 192);
  ram[0xc527] = 0x40;
  put(ram, 0xc580, 0x75);
  put(ram, 0xc5c0, 8);
  assert.deepEqual(
    w.look(ram, 100).map((g) => [g.left, g.full, g.open]),
    [[192, 192, true]],
    "an ordinary enemy is none",
  );
  put(ram, 0xc540, 180);
  w.look(ram, 104);
  put(ram, 0xc540, 160);
  assert.equal(w.look(ram, 108)[0].blow, 32);
  put(ram, 0xc540, 148);
  assert.deepEqual(w.look(ram, 200)[0], { id: 0xc500, kind: 0x5a, left: 148, full: 192, open: true, blow: 12 });
  put(ram, 0xc500, 0);
  assert.equal(w.look(ram, 204).length, 0);
  assert.equal(blowsLeft(148), "5 rocket bursts or 13 sword blows");
});

test("hits and crystals left", () => {
  assert.deepEqual([hitsLeft(64, 0), hitsLeft(64, 2), hitsLeft(64, 3), hitsLeft(16, 1)], [4, 3, 1, 1]);
  assert.equal(crystalsToLife({ score: 18_600, nextLife: 20_000 } as never), 3);
});

test("the right stick charges, and let go it starts the rocket the way it pointed", () => {
  const { ram, machine } = made(0);
  const stick = (x: number, y: number) => ({ leftX: 0, leftY: 0, rightX: x, rightY: y }) as never;
  const [A, B, C, X, UP, RIGHT, LEFT] = ["A", "B", "C", "X", "Up", "Right", "Left"].map((b) => buttonMask(b));
  assert.equal(mapButtons(machine, LEFT | B, stick(0.8, -0.8)), LEFT | B | A, "the left stick and the jump stay the player's");
  put(ram, 0xc05c, 63);
  assert.equal(mapButtons(machine, LEFT, stick(0, 0)), UP | RIGHT);
  for (let i = 0; i < 4; i++) mapButtons(machine, 0, stick(0, 0));
  assert.equal(mapButtons(machine, LEFT, stick(0, 0)), LEFT);
  put(ram, 0xc05c, 20);
  mapButtons(machine, 0, stick(1, 0));
  assert.equal(mapButtons(machine, 0, stick(0, 0)), 0, "let go too soon: no burst");
  assert.equal(mapButtons(machine, X, undefined), A);
  ram[0xb07b + 2] = 0x40;
  assert.equal(mapButtons(machine, X, undefined), C, "where the options menu put the sword");
});

test("the pages draw at the handheld's size, with the button inside the page", () => {
  const { ram } = made(0);
  const h = { health: 40, charge: 60, lives: 2, credits: 5, score: 0, nextLife: 20_000, difficulty: 0, sword: "A", jump: "B" } as const;
  const g = { id: 1, kind: 0x5a, left: 112, full: 192, open: true, blow: 32 };
  const v = { release: 0, hero: h, place: place(ram), guardians: [g], bar: "", shown: { finds: false, how: true } } as unknown as View;
  const s = new Sheet(1200, 823);
  const b = drawStatus(s, v, 8.13);
  assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.w <= s.w && b.y + b.h <= s.h && b.h >= 40, JSON.stringify(b));
  assert.equal(drawStatus(s, { ...v, guardians: [] }, 8.13), null);
  drawMoves(s, moves("X", "A", "R2", "pad"), null, 8.13);
  drawDifficulty(s, 1, 2, null, 8.13);
  assert.ok(!moves("X", "A", "R2", "keys").some((m) => m.press.includes("stick")));
  assert.deepEqual(
    keyOf({
      things: [
        { find: "apple", x: 0, y: 0 },
        { find: "life", x: 0, y: 0 },
        { find: "apple", x: 9, y: 0 },
      ],
    }),
    [
      { find: "life", words: "Extra life" },
      { find: "apple", words: "Apple, 1 heart x 2" },
    ],
  );
  const size = { width: 1200, height: 823, mm: 8.13 };
  assert.equal(opening(8192, 256, size).folds, true);
  assert.ok(typeof opening(320, 2272, size).mode === "number", "a tall part opens large");
});
