import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import type { WatchFeed } from "../../../machine/src/game.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { ART_MAP_EVENT, decodeArtMap } from "../../shared/artmap.ts";
import { watch } from "../artmap.ts";
import { mapButtons } from "../buttons.ts";
import { words } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { emeralds, status } from "../status.ts";
import { play, rom } from "./play.ts";

test("each table has as many emeralds as it asks for", { skip: !rom }, () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((table) => emeralds(rom!, table).length),
    [3, 3, 5, 5],
  );
  // The slime tank in the middle of Toxic Caves holds the first.
  assert.deepEqual(emeralds(rom!, 0)[0], { x: 640, y: 1348 });
});

test("the map's picture comes once, and the page says where Sonic is and what is left", { skip: !rom }, () => {
  const machine = new Genesis(rom!, { render: true });
  const sent: { width: number; height: number }[] = [];
  const feed: WatchFeed = {
    push(kind, _fields, data) {
      if (kind !== ART_MAP_EVENT) return;
      const picture = decodeArtMap(data as Uint8Array);
      if (picture) sent.push(picture);
    },
  };
  const watcher = watch(machine, feed);
  assert.equal(status(machine.ram, rom!), null);
  for (let f = 0; f < 760; f++) {
    machine.setButtons(0, buttonMask(play(f)));
    machine.runFrame();
    watcher.afterFrame();
  }
  assert.deepEqual(
    sent.map((p) => [p.width, p.height]),
    [[1280, 2048]],
  );
  const now = status(machine.ram, rom!)!;
  assert.deepEqual(words(now), { name: "Toxic Caves", found: "Emeralds", emeralds: "0 of 3", rings: "58" });
  assert.ok(now.sonic!.x > 168 && now.sonic!.x < 488 && now.sonic!.y > 1824, JSON.stringify(now.sonic));
  // Made up: the first emerald taken, as the game marks it.
  const ram = machine.ram.slice();
  ram[0x5758 + 0x32 + 1] = 0xff;
  ram[0x5758 + 0x47] = 1;
  const later = status(ram, rom!)!;
  assert.deepEqual(
    later.emeralds.map((e) => e.taken),
    [true, false, false],
  );
  assert.equal(words(later).emeralds, "1 of 3");
});

test("L1 and R1 are the left and right flipper, also where the game's own option moves them", () => {
  const ram = new Uint8Array(0x10000);
  const pressed = (names: string) => mapButtons({ ram }, buttonMask(names));
  assert.equal(pressed("X"), buttonMask("A"));
  assert.equal(pressed("Y+Left"), buttonMask("B+Left"));
  assert.equal(pressed("A+C+Start"), buttonMask("A+C+Start"));
  ram[0xf8d7] = 1;
  assert.equal(pressed("X+Y"), buttonMask("A+C"));
  ram[0xf8d7] = 2;
  assert.equal(pressed("X+Y"), buttonMask("B+C"));
  // Every controller button has one use.
  const used = Object.values({ ...PAD_DEFAULTS, ...game.defaultButtons!.pad })
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual(game.defaultButtons!.pad!.X, ["4"]);
  assert.deepEqual(game.defaultButtons!.pad!.Y, ["5"]);
});
