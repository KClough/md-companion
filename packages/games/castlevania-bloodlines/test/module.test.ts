// Castlevania: Bloodlines: the Tweaks fit the player's ROM and keep the ROM's power-on word sum,
// and (with the player's ROM, found by library.ts; skipped without it) buttons reach play, where
// the wide view grows and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { castlevaniaBloodlines } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { MAX_LEFT, MAX_RIGHT, inPlay, margins } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";
import { mapButtons } from "../buttons.ts";
import { arms, change, choosing, FLAME, guardians, weaponTable } from "../facts.ts";
import { METER } from "../gamestyle.ts";
import { marks, observer, part } from "../map.ts";
import { buttons, opening } from "../opening.ts";

const found = findGames().find((g) => g.known.game.id === "castlevania-bloodlines");

/** The game's own check (ROM $320): the 16-bit sum of the words from $200 to the end. */
function powerOnSum(rom: Uint8Array): number {
  let sum = 0;
  for (let p = 0x200; p + 1 < rom.length; p += 2) sum = (sum + ((rom[p] << 8) | rom[p + 1])) & 0xffff;
  return sum;
}

test("the module is the catalogue line with a wide view and three Tweaks", () => {
  assert.equal(game.id, castlevaniaBloodlines.id);
  assert.equal(game.title, castlevaniaBloodlines.title);
  assert.ok(game.wideView);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["health", "lives", "jewels"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x100000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("the margins never pass what the game keeps true, and add up to the wish while they can", () => {
  for (let total = 0; total <= 1000; total++) {
    const [left, right] = margins(total);
    assert.ok(left >= 0 && left <= MAX_LEFT && right >= 0 && right <= MAX_RIGHT);
    assert.equal(left + right, Math.min(total, MAX_LEFT + MAX_RIGHT));
  }
});

test("each Tweak fits a ROM in the library and keeps its power-on sum, alone and together", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sum = powerOnSum(rom);
  assert.equal(sum, (rom[0x18e] << 8) | rom[0x18f], "the header holds the sum");
  const all = rom.slice();
  for (const r of HOUSE_RULES) {
    assert.ok(patchFits(rom, r.patch), r.id);
    const one = rom.slice();
    writePatch(one, r.patch, true);
    assert.equal(powerOnSum(one), sum, r.id);
    writePatch(all, r.patch, true);
  }
  assert.equal(powerOnSum(all), sum, "all on");
});

test("buttons reach play; the wide view grows there and work RAM equals a plain machine's", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const plain = new Genesis(rom);
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  // Four Starts reach stage 1 by frame 3,150; then walk right through the first area into the second.
  const press: [number, string][] = [
    [600, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [150, ""],
    [5, "Start"],
    [2080, ""],
    [600, "Right"],
    [60, "Right+A"],
    [300, "Right"],
  ];
  const watch = game.watch!(wide, { push() {} });
  let grown = 0;
  for (const [frames, button] of press) {
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      const mask = button ? button.split("+").reduce((m, b) => m | buttonMask(b), 0) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      watch.afterFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (wide.renderer!.outWidth > 320) {
        grown++;
        assert.equal(wide.renderer!.outWidth, 320 + MAX_LEFT + MAX_RIGHT);
        assert.equal(wide.renderer!.outHeight, 224);
      }
    }
  }
  assert.ok(inPlay(plain));
  assert.ok(grown > 300, `the wide view was on for ${grown} frames`);
});

test("a special on the way: what is carried after it and what is lost; the flame needs the fourth strength and 8 jewels", () => {
  assert.equal(change(0, 20, 1, 1, -1), null);
  assert.deepEqual(change(0, 20, 0, 0, 1), { lies: 1, after: 1, lost: 0 });
  assert.deepEqual(change(0, 20, -1, 0, 2), { lies: 2, after: 2, lost: -1 });
  assert.deepEqual(change(3, 20, 1, 1, 1), { lies: 1, after: FLAME, lost: 1 });
  assert.deepEqual(change(3, 7, 1, 1, 1), { lies: 1, after: 1, lost: -1 });
  const table = weaponTable({ hunter: 0, strength: 0, jewels: 9, special: 0, change: change(0, 9, 0, 0, 1), crest: 3 }, true);
  assert.equal(table.notes[0], "Now harm 4, throws 9. After: harm 10, throws 9. Sacred water is lost.");
  assert.deepEqual(
    table.rows.slice(0, 2).map((r) => r.cells.map((c) => c.after)),
    [
      ["4", "1", "9"],
      ["7", "4", "2"],
    ],
  );
});

test("a guardian: blows count whole, thrown things half; one that has fallen is not shown", () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, v: number) => {
    ram[at] = v >> 8;
    ram[at + 1] = v & 255;
  };
  put(0xe880, 1);
  put(0xe880 + 0x16, 0x4b);
  put(0xe880 + 0x54, 192);
  ram[0x9c1f] = 2;
  ram[0xfb0e] = 0x25;
  const [g] = guardians(ram);
  assert.deepEqual([g!.name, g!.left, g!.blows, g!.throws, g!.strongThrows], ["Gear machine", 192, 49, 39, 49]);
  put(0xe880 + 0x54, 0xfffe);
  assert.deepEqual(guardians(ram), []);
});

test("the strong throw and the high leap on one button each; the choice, the map and its signs", {
  skip: !found && "no ROM",
  timeout: 90000,
}, async () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const seen = await observer({ get: async () => null, set: async () => {}, keys: async () => [] }, rom, METER);
  const play = (stage: number) => {
    const m = new Genesis(rom);
    const watch = game.watch!(m, {
      push: (kind, fields, data) => seen.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]),
    });
    const frame = (mask: number) => {
      m.setButtons(0, mapButtons(m, mask));
      m.runFrame();
      watch.afterFrame();
    };
    let chose = false;
    for (const mask of buttons(opening(stage))) {
      frame(mask);
      chose ||= choosing(m.ram) !== null;
    }
    return { m, frame, chose };
  };

  const john = play(1);
  assert.ok(john.chose);
  assert.equal(arms(john.m.ram).hunter, 0);
  for (let i = 0; i < 60; i++) john.frame(0);
  seen.take(john.m.frame, john.m.ram, []);
  const view = seen.views();
  assert.ok(view.art, "the map is drawn");
  assert.ok(view.at!.x > 0 && view.at!.x < 200);
  // Fallen out of the part: the ring stays on the map's picture.
  const fallen = john.m.ram.slice();
  fallen[0xb31c] = 3;
  seen.take(john.m.frame, fallen, []);
  assert.equal(seen.views().at!.y, part(fallen, rom)!.height - 1);
  assert.deepEqual(
    marks(john.m.ram, rom, part(john.m.ram, rom)!).map((k) => k.sign),
    [">"],
  );
  john.m.ram[0x9c1f] = 2;
  john.m.ram[0xfb0e] = 0x20;
  for (let i = 0; i < 40; i++) john.frame(i < 3 ? buttonMask("X") : 0);
  assert.equal(john.m.ram[0xfb0e], 0x16);

  const eric = play(2);
  assert.equal(arms(eric.m.ram).hunter, 1);
  for (let i = 0; i < 60; i++) eric.frame(0);
  let leapt = false;
  for (let i = 0; i < 90; i++) {
    eric.frame(i < 3 ? buttonMask("Y") : 0);
    leapt ||= eric.m.ram[0x9ca1] === 0x19 && eric.m.ram[0x9ca9]! >= 2;
  }
  assert.ok(leapt, "Eric leaps on the spear");
});
