// The second screen's pages and the button for the blow behind: read from the running game, and held against its tables.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { Sheet } from "../../shared/sheet.ts";
import { mapButtons } from "../buttons.ts";
import { FIGHTERS, foesOf, toNextLife } from "../facts.ts";
import { drawFoes, helpAgainst, pressOf } from "../pages.ts";
import { openStatus, type View } from "../status.ts";

const copy = findGames().find((g) => g.known.game.id === "streets-of-rage-2" && g.identity.version?.startsWith("US"));
const rom = copy ? cartridgeImage(new Uint8Array(readFileSync(copy.path))) : null;
const skip = rom ? false : "no Streets of Rage 2 (US) ROM";
const put = (ram: Uint8Array, at: number, v: number) => ram.set([(v >> 8) & 0xff, v & 0xff], at);

/** The harm of each frame of a fighter's movement, from the game's own table. */
function harms(bytes: Uint8Array, fighter: number, movement: number): number[] {
  const own = 0x4940 + fighter * 2;
  const base = own + s16(bytes, own);
  const first = base + movement - 0x34 + s16(bytes, base - 0x30 + movement);
  return Array.from({ length: 24 }, (_, i) => bytes[first + (i + 1) * 4 + 2] & 0x7f);
}

test("US: one blow, the plain special and the slam from behind are the cartridge's figures", { skip }, () => {
  FIGHTERS.forEach(({ harm }, i) => {
    assert.ok(harms(rom!, i, 0x3a).slice(0, 4).includes(harm.blow), `${i}: a blow`);
    assert.ok(harms(rom!, i, 0x46).slice(0, 10).includes(harm.special), `${i}: the special`);
    if (i < 3) assert.equal(u16(rom!, 0xd558 + i * 8 + 6), harm.behind, `${i}: from behind`);
  });
});

test("US: the choice, the street with its foes, the hidden life, and X for the blow behind", { skip }, () => {
  const g = new Genesis(rom!.slice(), { sound: true, sixButton: true });
  const logic = openStatus({ rom, kept: {}, keep() {} });
  const run = (n: number, b = "") => {
    g.setButtons(0, b ? buttonMask(b) : 0);
    for (let i = 0; i < n; i++) g.runFrame();
  };
  const see = (): View => logic.observe(g.ram);
  run(180);
  for (let k = 0; k < 5; k++) {
    run(6, "Start");
    run(60);
  }
  assert.deepEqual(see().choosing, [1]);
  run(6, "Right");
  run(20);
  assert.deepEqual(see().choosing, [2]);
  run(6, "Start");
  run(420);
  const { street, status } = see();
  assert.equal(street?.sides[0].fighter, 2);
  assert.equal(status?.next, "20000 points");
  assert.deepEqual(street?.ground, [{ where: "left", what: "One more life" }]);

  const before = g.snapshot();
  let blow = false;
  for (let i = 0; i < 20; i++) {
    g.setButtons(0, mapButtons(g, i < 8 ? buttonMask("X") : 0));
    g.runFrame();
    blow ||= (u16(g.ram, 0xef0e) & ~1) === 0x4c;
  }
  assert.ok(blow, "X hits behind");
  g.restore(before);
  const lives = u16(g.ram, 0xef82);
  run(60, "Left");
  run(6, "B");
  run(20);
  assert.equal(u16(g.ram, 0xef82), lives + 1, "the life on the left is there");
});

test("a guardian with two bars: what is left, the help after a tap and kept, the next life", () => {
  const ram = new Uint8Array(0x10000);
  put(ram, 0xfc02, 0x8014);
  put(ram, 0xef00, 2);
  put(ram, 0xef0c, 2);
  put(ram, 0xf082, 0xffff);
  put(ram, 0xf100, 2);
  put(ram, 0xf10c, 14);
  put(ram, 0xf120, 100);
  put(ram, 0xf180, 104);
  put(ram, 0xf182, 1);
  ram.set(Buffer.from("BARBON  "), 0xf178);
  const kept: Record<string, unknown> = {};
  const logic = openStatus({ rom: null, kept, keep: (name, value) => (kept[name] = value) });
  logic.observe(ram);
  put(ram, 0xf182, 0);
  put(ram, 0xf180, 50);
  const street = logic.observe(ram).street!;
  assert.deepEqual([street.foes[0].left, street.foes[0].full, street.foes[0].guardian], [50, 208, true]);
  assert.ok(drawFoes(new Sheet(1280, 890), street, 8.13), "a button for the help");
  assert.match(helpAgainst(foesOf(ram)[0], FIGHTERS[1])[0], /Forward special once/);
  assert.equal(street.help, false);
  logic.act!({ help: true });
  assert.equal(openStatus({ rom: null, kept, keep() {} }).observe(ram).street!.help, true);

  ram.set([0x02, 0x00, 0x00, 0x04], 0xefb0);
  ram.set([0x01, 0x23, 0x40], 0xef96);
  assert.equal(toNextLife(ram, 0xef00), 20000 - 12340);
  ram[0xefb3] = 0;
  assert.equal(toNextLife(ram, 0xef00), null);
});

test("moves name the player's own buttons", () => {
  const own = { A: "X", B: "A", C: "B", X: "Y", Y: "" };
  assert.equal(pressOf("forward", own), "Forward and X");
  assert.equal(pressOf("back", own), "Y, or A and B");
  assert.equal(pressOf("back", { ...own, X: "" }), "A and B together");
});
