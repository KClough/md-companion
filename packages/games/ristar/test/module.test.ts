import assert from "node:assert/strict";
import { test } from "node:test";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole } from "../../../machine/src/game.ts";
import { gameFor } from "../../index.ts";
import { findGamesIn } from "../../library.ts";
import { hasBuilder } from "../sprites.ts";
import { advance, east, files, inPlay, load, play, power, west } from "./play.ts";

const steam = files.filter((f) => /\.68k$/i.test(f));

test("every copy is Ristar, with the wide view and three buttons", { skip: !files.length }, () => {
  for (const f of files) {
    const { known, identity } = gameFor(load(f));
    assert.equal(known.game.id, "ristar", f);
    assert.ok(identity.support === "supported" || identity.support === "known-unverified", f);
    assert.ok(known.game.wideView && hasBuilder(load(f)), f);
    // Players report freezes with a six-button pad.
    assert.ok(!known.game.sixButton, f);
  }
});

test("a library that holds only the Steam file has the whole game", { skip: !steam.length }, () => {
  const found = findGamesIn(steam);
  assert.equal(found.length, 1);
  assert.equal(found[0].known.game.id, "ristar");
  assert.equal(found[0].identity.support, "supported");
  assert.ok(found[0].known.game.wideView);
});

test("each release gets the console it was made for", { skip: !west && !east }, () => {
  for (const [path, console] of [
    [west, undefined],
    // It stops with a message on any other.
    [east, "japan"],
  ] as const) {
    if (!path) continue;
    const rom = load(path);
    assert.equal(resolveConsole(gameFor(rom).known.game.region?.(rom), readCartridge(rom).regions, undefined), console);
  }
});

test("the Steam file starts and plays", { skip: !steam.length }, () => {
  const m = power(steam[0]);
  advance(m, 1700, play);
  assert.ok(inPlay(m), "in the first round");
  assert.ok(m.ram[0xc021] > 100, "and the player has walked");
});
