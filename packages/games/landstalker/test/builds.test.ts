// Which copies get the wide view and Tweaks (builds.ts): made-up images holding only the code looked
// for, then the French cartridge itself when it is on this computer (skipped without it).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchFits, writePatch } from "../../../machine/src/patch.ts";
import { classify } from "../../copies.ts";
import { findGames } from "../../library.ts";
import type { CartridgeFacts } from "../../identify.ts";
import { FRENCH, US, ownWalkTable } from "../builds.ts";
import { fontOf } from "../gamestyle.ts";
import { game } from "../module.ts";

const put = (rom: Uint8Array, at: number, hex: string) => rom.set(Buffer.from(hex, "hex"), at);
/** An image with a Landstalker header, the region letter and the code of one layout. */
function image(region: string, layout: CartridgeFacts | null): Uint8Array {
  const rom = new Uint8Array(0x200000);
  rom.set(Buffer.from("SEGA MEGA DRIVE "), 0x100);
  rom.set(Buffer.from("GM MK-1353 -00"), 0x180);
  for (const s of layout?.layoutSamples ?? []) put(rom, s.at, s.hex);
  rom[0x1f0] = region.charCodeAt(0);
  put(rom, 0x18fc, "103900ff0f8e");
  return rom;
}
/** The header's checksum made right, as on a cartridge nobody changed. */
function sound(rom: Uint8Array): Uint8Array {
  let sum = 0;
  for (let i = 0x200; i < rom.length; i += 2) sum = (sum + (rom[i]! << 8) + rom[i + 1]!) & 0xffff;
  put(rom, 0x18e, sum.toString(16).padStart(4, "0"));
  return rom;
}
function copy(rom: Uint8Array) {
  const c = classify(rom);
  assert.ok(c.ok);
  return c.copy;
}

test("a cartridge of a country not checked plays with the console's own picture", () => {
  for (const rom of [sound(image("E", null)), sound(image("J", null)), sound(image("E", US))]) {
    assert.equal(copy(rom).id, "landstalker");
    assert.equal(copy(rom).extras, false);
    assert.match(copy(rom).note, /no widescreen or Tweaks/);
  }
});

test("a changed copy of the US or the French cartridge keeps them, whatever its checksum says", () => {
  assert.equal(copy(image("U", US)).extras, true);
  for (const rom of [image("J", FRENCH), sound(image("E", FRENCH))]) {
    assert.equal(copy(rom).id, "landstalker");
    assert.equal(copy(rom).extras, true);
    assert.equal(copy(rom).version, "French, changed copy");
  }
});

test("the French translation is known by its own walking routine, and steering repoints its table", () => {
  const rom = image("J", FRENCH);
  const at = 0x1f0000;
  put(rom, 0x18fc, "4ef9001f0000");
  const rule = game.houseRules![0]!;
  assert.equal(rule.patchFor!(rom), null, "some other routine");
  assert.equal(patchFits(rom, rule.patch), false, "and the cartridge's patch is refused there");
  put(rom, at, "103900ff0f8e4bf900ff54000240000f4a7900ff12de660e123900ff114602010002e7098001e5082f3b00044e75");
  const table = ownWalkTable(rom)!;
  assert.equal(table, at + 46);
  assert.equal(copy(rom).version, "French fan translation");
  const walker = (index: number) => Buffer.from(rom).readUInt32BE(table + index * 4);
  const patch = rule.patchFor!(rom)!;
  assert.ok(patchFits(rom, patch));
  writePatch(rom, patch, true);
  assert.deepEqual([1, 8, 2, 4].map(walker), [0x1a48, 0x1c5c, 0x1df2, 0x1f7c], "up, right, down, left");
  assert.deepEqual([18, 20, 17, 24].map(walker), [0x1a48, 0x1c5c, 0x1df2, 0x1f7c], "opposites while confused");
  writePatch(rom, patch, false);
  assert.ok(
    [1, 8, 2, 4].every((i) => walker(i) === 0),
    "taken off again",
  );
});

const french = findGames()
  .find((g) => g.known.game.id === "landstalker")
  ?.copies?.find((c) => c.version.startsWith("France"));
test("the French cartridge: checked, on the European console, letters with accents", { skip: !french }, () => {
  const rom = new Uint8Array(readFileSync(french!.path));
  assert.equal(french!.extras, true);
  assert.equal(game.region!(rom), "europe");
  assert.equal(fontOf(rom)?.last, 0x62);
  assert.ok(patchFits(rom, game.houseRules![0]!.patch));
});
