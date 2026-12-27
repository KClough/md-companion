import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { GAMES } from "../../index.ts";
import type { WatchFeed } from "../../../machine/src/game.ts";
import { select, starts } from "../bot/starts.ts";
import { wideView, TWO_PLAYER, MODE_LEVEL, GAME_MODE } from "../wideview.ts";
import { inSight, keyOf } from "../companion/actmap.ts";
import { pagePanels, ringRows, scores, stageWords } from "../companion/pagepanels.ts";
import { actMap, actWatch, guardian, hunt, knownTables, specialStage } from "../act.ts";
import { actView } from "../status.ts";
const found = findGames().find((g) => g.known.game.id === "sonic-2");
test("map and scores only in a one-player act", () => {
  assert.equal(GAMES.find((g) => g.game.id === "sonic-2")?.pagePanels, pagePanels);
  const sample = new Uint8Array(65536);
  sample[0xb000] = 1;
  assert.equal(actView(sample), null);
  sample[GAME_MODE] = MODE_LEVEL;
  assert.ok(actView(sample));
  sample[TWO_PLAYER + 1] = 1;
  assert.equal(actView(sample), null);
});
test("five one-player starts show the player, local landscape and both corners", { skip: !found, timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const samples = [
    ["Emerald Hill 1", 4, 100, 1245, 557],
    ["Emerald Hill 2", 0, 0, 1307, 541],
    ["Chemical Plant 1", 6, 0, 1193, 512],
    ["Chemical Plant 2", 0, 0, 1141, 203],
    ["Aquatic Ruin 1", 0, 0, 982, 957],
  ] as const;
  let index = 0,
    flashed = false;
  starts(rom, (m, name) => {
    const [title, rings, score, x, y] = samples[index++];
    const v = actView(m.ram)!;
    assert.equal(v.title, title);
    assert.deepEqual(scores(v), [
      ["Rings", String(rings)],
      ["Time", "0:08"],
      ["Score", String(score)],
      ["Lives", "3"],
    ]);
    const map = actMap(rom, m.ram, "0".repeat(512));
    assert.deepEqual([map.x, map.y], [x, y]);
    assert.ok(map.x < map.left + map.width && map.y >= map.top && map.y < map.top + map.height);
    assert.ok(map.marks.some((k) => k.kind === "end"));
    const h = hunt(rom, m.ram);
    assert.equal(map.rings.length / 2, h.lying);
    if (rings) assert.equal(h.laid - h.lying, rings);
    const wide = new Genesis(rom, { render: drawWide, sound: true });
    wide.restore(m.snapshot());
    const rules = wideView(wide);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    rules.panelsAtEdges = true;
    let moved = 0;
    for (let i = 0; i < 160; i++) {
      m.setButtons(0, buttonMask("Right"));
      wide.setButtons(0, buttonMask("Right"));
      rules.beforeFrame();
      if (rules.scene === "act") {
        const { spriteSet, spriteEntry } = rules.map;
        assert.equal(spriteSet.filter((s) => s === 2).length, 10, name);
        assert.deepEqual([...spriteEntry.slice(0, 3)], [-144, -60, 13]);
        assert.deepEqual([...spriteEntry.slice(32, 35)], [-144, 268, 5]);
        if ((spriteEntry[23] & 0xffff) === 0x86d2) flashed = true;
        moved++;
      }
      m.runFrame();
      wide.runFrame();
    }
    assert.ok(moved > 60, name + " " + moved);
    assert.deepEqual(wide.ram, m.ram);
    assert.equal(wide.renderer!.outWidth, 640);
    rules.panelsAtEdges = false;
    rules.beforeFrame();
    assert.ok(rules.map.spriteSet.every((s) => !s));
  });
  assert.equal(index, 5);
  assert.ok(flashed);
});

test("The act's ground, its signs and its secrets come from the cartridge", { skip: !found, timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.ok(knownTables(rom));
  select(rom, [0], (m) => {
    let sent: { width: string; solid: string; areaKey: string } | null = null;
    const watch = actWatch(m, {
      push(kind: string, fields: Record<string, string>) {
        if (kind === "art_map") sent = fields as unknown as typeof sent;
      },
    } as WatchFeed);
    for (let i = 0; i < 60; i++) {
      m.runFrame();
      watch.afterFrame();
    }
    assert.ok(sent);
    const { solid, areaKey, width } = sent as { width: string; solid: string; areaKey: string };
    assert.equal(areaKey, "act 0-0");
    assert.equal(width, "2048");
    const map = () => actMap(rom, m.ram, solid);
    const monitors = (secrets: boolean) =>
      inSight(map().marks, secrets)
        .filter((k) => k.kind === "monitor")
        .map((k) => k.n);
    assert.deepEqual(monitors(false), [4, 5, 4, 7, 4, 7, 4, 4, 4]);
    // Two shields, an extra life, and the ten rings behind the scenery at 3432, 720.
    assert.deepEqual(monitors(true), [6, 4, 5, 4, 4, 7, 6, 4, 7, 4, 4, 1, 4]);
    assert.deepEqual(
      map()
        .marks.filter((k) => k.behind)
        .map((k) => [k.x, k.y]),
      [[3432, 720]],
    );
    assert.equal(keyOf(map(), false, true).length, 2);
    assert.equal(keyOf(map(), true, true)[1]!.text, "With 50 rings: special stage");
    // The second star post counts the first as passed.
    m.ram[0xfe30] = 2;
    assert.deepEqual(
      map()
        .marks.filter((k) => k.kind === "post")
        .map((k) => k.used),
      [true, true, false],
    );
    assert.equal(hunt(rom, m.ram).posts, 1);
  });
});
test("A guardian's hits, and when one counts", () => {
  const ram = new Uint8Array(65536);
  ram[GAME_MODE] = MODE_LEVEL;
  assert.equal(guardian(ram), null);
  // A part of it first, then the guardian itself.
  ram[0xb500] = ram[0xb540] = 0x89;
  ram[0xb572] = 5;
  assert.deepEqual([guardian(ram)?.left, guardian(ram)?.all, guardian(ram)?.open], [5, 8, false]);
  ram[0xb560] = 0x0f;
  assert.equal(guardian(ram)?.open, true);
  ram[0xb560] = 0x9a;
  assert.equal(guardian(ram)?.open, false);
  ram[0xb572] = 0;
  assert.equal(guardian(ram), null);
});
test("Rings wanted, in an act and in the special stage", () => {
  const ram = new Uint8Array(65536);
  ram[GAME_MODE] = MODE_LEVEL;
  ram[0xfe21] = 60;
  const value = (label: string) => ringRows(hunt(null, ram)).find((r) => r[0].startsWith(label))?.[1];
  assert.equal(value("Extra life"), "40 more");
  assert.equal(value("Super"), "7 emeralds more");
  ram[0xfe1b] = 2;
  assert.equal(value("Extra life"), "140 more");
  ram[0xffb1] = 7;
  assert.equal(value("Super"), "Jump");
  assert.equal(value("Special"), undefined);

  ram[GAME_MODE] = 0x10;
  assert.equal(specialStage(ram), null, "not before the stage says what it wants");
  ram[0xfe17] = 1;
  ram[0xdb8d] = 40;
  ram[0xfe21] = 30;
  ram[0xfed1] = 5;
  ram[0xdb8a] = 0x80;
  // Two rings, a bomb, the end of a segment, a ring, the hand that counts, then the next part's ring.
  ram.set([1, 0x40, 2, 0x40, 0x41, 0x80, 0xff, 3, 0x40, 0xfe, 4, 0x40], 0x8000);
  ram[0xb400] = 0x60;
  const s = specialStage(ram)!;
  assert.deepEqual([s.rings, s.wants, s.ahead], [35, 40, 4]);
  assert.equal(stageWords(s).text, "5 more, but only 4 ahead");
  assert.equal(stageWords({ ...s, rings: 41 }).good, true);
});
