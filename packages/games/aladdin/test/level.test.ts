// What the second-screen pages know of a level (level.ts): the pedlar's sums and the guardians from invented work
// RAM, and (with a local game file, skipped without it) by buttons the Market's picture, what lies in it, and an
// apple picked up that leaves the map.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { WatchFeed } from "../../../machine/src/game.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { artPictureFromEvent, decodeArtMap } from "../../shared/artmap.ts";
import { TO_PLAY, frames, walkRight } from "../buttons.ts";
import { signsOf } from "../companion/levelmap.ts";
import { advice, BONUS, offers } from "../companion/pagepanels.ts";
import { FIND_IDS, guardian, knownCode, levelMap, levelWatch, trade } from "../level.ts";
import { aladdinView, RAM } from "../status.ts";

const inPlay = (gems: string, lives: number): Uint8Array => {
  const ram = new Uint8Array(0x10000);
  ram.set([0x90, 0xd2], RAM.state);
  ram.set([0x31, 0x30], RAM.apples);
  ram.set([gems.charCodeAt(0), gems.charCodeAt(1)], RAM.gems);
  ram.set([8, 8], RAM.health);
  ram[RAM.lives] = 0x30 + lives;
  ram[RAM.continues] = 1;
  ram[0x7e21] = 1;
  return ram;
};

test("the pedlar: before and after, what is short, and which is worth more", () => {
  const t = trade(inPlay("07", 3))!;
  assert.deepEqual(
    offers(t).map((o) => [o.price, o.from, o.to, o.left]),
    [
      [5, 3, 4, 2],
      [10, 1, 2, -3],
    ],
  );
  assert.match(advice(t), /A continue brings 3 lives/);
  assert.match(advice(trade(inPlay("03", 3))!), /^2 more gems/);
  const nine = trade(inPlay("20", 9))!;
  assert.equal(offers(nine)[0]!.to, 9);
  assert.match(advice(nine), /nine lives/);
  assert.equal(trade(new Uint8Array(0x10000)), null);
  assert.equal(
    BONUS.reduce((sum, [, n]) => sum + n, 0),
    100,
  );
});

test("guardians: hits left, one more than the slot holds; the golden statue's blows are counted up", () => {
  const ram = inPlay("00", 3);
  const slot = 0x7e40 + 0x42 * 5;
  assert.equal(guardian(ram), null);
  ram.set([0x10, 9], slot);
  ram[slot + 0x34] = 0x18;
  assert.deepEqual([guardian(ram)!.left, guardian(ram)!.all], [10, 10]);
  ram.set([0x11, 0], slot);
  ram[slot + 0x34] = 0;
  assert.deepEqual([guardian(ram)!.name, guardian(ram)!.left], ["Jafar the snake", 1]);
  ram.set([0x8b, 0], slot);
  ram[slot + 0x34] = 0xf5;
  ram[0xf125] = 4;
  assert.equal(guardian(ram)!.left, 6);
  ram[0xf112] = 0xff;
  assert.equal(guardian(ram), null);
});

const found = findGames().find((g) => g.known.game.id === "aladdin");

test("the Market: its picture, what lies in it, the easily missed only when asked, and apples leaving the map", {
  skip: found ? false : "no Aladdin ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.ok(knownCode(rom));
  const m = new Genesis(rom, { render: false });
  let fields: Record<string, string> = {};
  let bytes = new Uint8Array(0);
  const feed = {
    push(kind: string, given: Record<string, string>, data?: ArrayLike<number>) {
      if (artPictureFromEvent({ frame: 0, kind, fields: given, data: Uint8Array.from(data ?? []) })) {
        fields = given;
        bytes = Uint8Array.from(data!);
      }
    },
  } as WatchFeed;
  const watch = levelWatch(m, feed);
  const play = (presses: number[]) => {
    for (const b of presses) {
      m.setButtons(0, b);
      m.runFrame();
      watch.afterFrame();
    }
  };
  play(frames(TO_PLAY));
  play(new Array(60).fill(0));
  const picture = decodeArtMap(bytes)!;
  assert.equal(fields.areaKey, "stage 1");
  assert.deepEqual([picture.width, Number(fields.rows) * 8], [4800, 720]);
  const signs = JSON.parse(fields.signs!);
  for (const name of ["apple", "gem", "genie", "life", "Round guard"]) assert.ok(signs[name], name);

  const count = (id: string) => levelMap(rom, m.ram)!.things.filter((v, i) => i % 3 === 2 && FIND_IDS[v] === id).length;
  assert.deepEqual([count("apple"), count("gem"), count("genie"), count("life")], [100, 10, 5, 1]);
  const map = levelMap(rom, m.ram)!;
  const shown = (secrets: boolean) => new Set(signsOf(map, secrets).map((s) => s.id));
  for (const id of ["genie", "life", "abu", "lamp", "end"] as const) {
    assert.ok(!shown(false).has(id), id);
    assert.ok(shown(true).has(id), id);
  }
  const before = [count("apple"), aladdinView(m.ram).apples];
  play(walkRight(500));
  const taken = aladdinView(m.ram).apples - before[1]!;
  assert.ok(taken > 0, "apples picked up on the way");
  assert.equal(before[0]! - count("apple"), taken);
});
