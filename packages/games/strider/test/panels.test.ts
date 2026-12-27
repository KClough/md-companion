import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { drawWide } from "../../../wideview/render.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { GAMES } from "../../index.ts";
import { findGames } from "../../library.ts";
import { decodeArtMap, recallArtPicture, ART_STORE_KEY, composeCell } from "../../shared/artmap.ts";
import { startAt, LONG_LIFE_BAR, MORE_TIME } from "../houserules.ts";
import { rooftop } from "../bot/rooftop.ts";
import { wideView, mapEntry } from "../wideview.ts";
import { counters, player } from "../panels.ts";
import { bankSum, banksReady, belongs, gear, guardians, PARTS, place, powerUps, THING, things } from "../parts.ts";
import { pagePanels, figures } from "../companion/pagepanels.ts";
import { game } from "../module.ts";

const found = findGames().find((g) => g.known.game.id === "strider");
const cartridge = () => new Uint8Array(readFileSync(found!.path));
async function follow(m: Genesis) {
  const events: HookEvent[] = [];
  const stored = new Map<string, Uint8Array>();
  const watch = game.watch!(m, {
    push: (kind, fields, bytes) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(bytes ?? []) }),
  });
  const panels = await pagePanels.observe!({
    rom: m.rom,
    now: Date.now,
    store: {
      async keys() {
        return [...stored.keys()];
      },
      async get(k) {
        return stored.get(k) ?? null;
      },
      async set(k, v) {
        stored.set(k, v);
      },
    },
  });
  return {
    stored,
    panels,
    watch,
    step() {
      watch.afterFrame();
      panels.take(m.frame, m.ram, events.splice(0));
      return panels.views();
    },
  };
}
test("Status follows the actual counters and a jump, with the stage map and both corners", { skip: !found, timeout: 120000 }, async () => {
  assert.equal(GAMES.find((g) => g.game === game)?.pagePanels, pagePanels);
  const rom = cartridge();
  const m = new Genesis(rom, { render: drawWide, sound: true });
  const snapshots: ReturnType<Genesis["snapshot"]>[] = [];
  rooftop(rom, (machine) => snapshots.push(machine.snapshot()));
  const { watch, step, stored, panels } = await follow(m);
  assert.equal(step().status, null);
  const expected = [
    [338, 179, 3, "0", "1:25"],
    [498, 199, 3, "50", "1:23"],
    [766, 192, 2, "100", "1:21"],
  ];
  for (const [i, snap] of snapshots.entries()) {
    m.restore(snap);
    watch.reset();
    const v = step().status!;
    assert.deepEqual([v.x, v.y, v.health, v.score, v.time], expected[i]);
    assert.deepEqual(figures(v), [
      ["Health", v.health + " / 3"],
      ["Spare lives", "2"],
      ["Time", v.time],
      ["Score", v.score],
    ]);
  }
  m.restore(snapshots[0]);
  watch.reset();
  const plain = new Genesis(rom, { render: drawWide, sound: true });
  plain.restore(snapshots[0]);
  const wide = wideView(m);
  wide.viewWidth = 640;
  wide.viewHeight = 360;
  wide.panelsAtEdges = true;
  const palette = m.vdp.cram.slice();
  let cycled = false;
  for (let i = 0; i < 100; i++) {
    plain.setButtons(0, 0);
    m.setButtons(0, 0);
    wide.beforeFrame();
    plain.runFrame();
    m.runFrame();
    step();
    if (m.vdp.cram[62] !== palette[62]) cycled = true;
  }
  assert.ok(cycled);
  await Promise.resolve();
  const view = panels.views();
  assert.ok(view.stored);
  assert.equal(stored.get(ART_STORE_KEY), recallArtPicture(view.art));
  const area = place(m.ram)!;
  assert.equal(banksReady(m.ram), 3);
  const pic = decodeArtMap(stored.get(ART_STORE_KEY)!)!;
  assert.deepEqual([pic.width, pic.height], [area.width, area.height]);
  assert.ok(pic.tileCount > 10);
  const tile = new Uint8Array(64);
  for (let y = 0; y < pic.cellsY; y += 7)
    for (let x = 0; x < pic.cellsX; x += 7) {
      if (!belongs(m.ram, x * 8 + area.left, y * 8 + area.top, 3)) continue;
      const entry = mapEntry(m, 0, x + area.left / 8, y + area.top / 8);
      composeCell(m.vdp.vram, entry, entry, m.vdp.reg[7] & 63, pic.shadowHighlight, tile, 0);
      const at = 64 * pic.grid[y * pic.cellsX + x];
      assert.deepEqual(pic.tiles.slice(at, at + 64), tile);
    }
  assert.deepEqual(m.ram, plain.ram);
  assert.equal(m.renderer!.outWidth, 640);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 320; x++) {
      // The status display stays whole in the top-left corner.
      assert.equal(m.renderer!.pixels[y * 640 + x], plain.renderer!.pixels[y * 320 + x]);
    }
  wide.panelsAtEdges = false;
  wide.beforeFrame();
  m.runFrame();
  plain.runFrame();
  assert.equal(wide.topPanel, 0);
  for (let y = 0; y < 16; y++)
    assert.deepEqual(
      m.renderer!.pixels.slice((68 + y) * 640 + 160, (68 + y) * 640 + 480),
      plain.renderer!.pixels.slice(y * 320, y * 320 + 320),
    );
});
// Separate regression of the existing Starting stage Tweak. The route above always runs unpatched.
test("each Starting stage choice feeds the map and counters during the first phase", { skip: !found, timeout: 150000 }, async () => {
  for (let stage = 1; stage < 5; stage++) {
    const rom = cartridge();
    writePatch(rom, startAt(stage), true);
    if (stage === 1) {
      writePatch(rom, LONG_LIFE_BAR, true);
      writePatch(rom, MORE_TIME, true);
    }
    const m = new Genesis(rom, { sound: true, render: drawWide });
    const { step } = await follow(m);
    const wide = wideView(m);
    wide.viewWidth = 400;
    wide.viewHeight = 256;
    wide.panelsAtEdges = true;
    let checked = false;
    for (let i = 0; i < 2250; i++) {
      const start = i >= 500 && i < 980 && (i - 500) % 158 < 5;
      const resume = stage === 4 && i >= 1695 && i < 1700 && m.vdp.reg[18] === 3;
      m.setButtons(0, start || resume ? buttonMask("Start") : 0);
      if (i >= 1000) wide.beforeFrame();
      m.runFrame();
      if (i < 1000) continue;
      const v = step();
      if (!v.art || !v.status || wide.topPanel !== 16) continue;
      assert.equal(v.status.stage, stage + 1);
      assert.equal(v.status.phase, 1);
      assert.equal(v.status.max, stage === 1 ? 5 : 3);
      if (stage === 1) assert.ok(Number(v.status.time[0]) >= 2);
      assert.equal(m.renderer!.outWidth, 400);
      assert.deepEqual(v.status, { ...player(m.ram), ...counters(m), guardians: guardians(m.ram, m.rom) });
      checked = true;
      break;
    }
    assert.ok(checked, "no settled picture for stage " + (stage + 1));
  }
});

test("Status and Map follow play in every stage down to the last life", { skip: !found, timeout: 300000 }, async () => {
  for (let stage = 0; stage < 5; stage++) {
    const rom = cartridge();
    if (stage) writePatch(rom, startAt(stage), true);
    const m = new Genesis(rom, { sound: true, render: drawWide });
    const { step } = await follow(m);
    const wide = wideView(m);
    wide.viewWidth = 640;
    wide.viewHeight = 360;
    let shown = 0,
      mapped = 0;
    const lives = new Set<string>();
    for (let i = 0; i < 1430 + 2700; i++) {
      const t = i - 1430;
      const walk = buttonMask(t % 900 < 700 ? "Right" : "Left") | (t % 90 < 6 ? buttonMask("C") : 0);
      const message = stage === 4 && i >= 1695 && i < 1700 && m.vdp.reg[18] === 3;
      m.setButtons(
        0,
        i < 1430 ? (i >= 500 && i < 980 && (i - 500) % 158 < 5 ? buttonMask("Start") : 0) : message ? buttonMask("Start") : walk,
      );
      wide.beforeFrame();
      m.runFrame();
      // After a game over the game goes back to the title: the stretch ends there.
      if (i > 1430 && m.ram[0xfc0a] !== stage) break;
      const v = step();
      if (!v.status) continue;
      shown++;
      assert.equal(v.status.stage, stage + 1);
      assert.ok(v.status.health <= v.status.max);
      assert.deepEqual(
        v.status,
        { ...player(m.ram), ...counters(m), guardians: guardians(m.ram, m.rom) },
        `stage ${stage + 1} frame ${m.frame}`,
      );
      lives.add(v.status.spare);
      if (!v.art) continue;
      mapped++;
    }
    assert.ok(shown > 1000, `stage ${stage + 1}: Status on ${shown} frames`);
    assert.ok(mapped > 1000, `stage ${stage + 1}: Map on ${mapped} frames`);
    // Walking into enemies loses every life: the panels are followed through each death down to the last life.
    assert.deepEqual([...lives], ["2", "1", "0"], `stage ${stage + 1}`);
  }
});

test("the pick-ups, the gear and a guardian are read as the game keeps them", () => {
  const r = new Uint8Array(0x10000);
  const put = (at: number, ...bytes: number[]) => r.set(bytes, at);
  // One seen capsule, one nobody sees until it is struck, one already taken.
  const thing = (at: number, state: number, kind: number, x: number) => {
    put(at, 1, 0, state);
    put(at + 8, x >> 8, x & 255);
    put(at + 0x16, kind, 0x1a);
  };
  thing(0xb9a0, 0, THING.sword, 0x500);
  thing(0xb9f0, 0, THING.life + 14, 0x600);
  thing(0xba40, 4, THING.health, 0x700);
  assert.deepEqual(
    things(r).map((t) => [t.kind, t.x, t.hidden]),
    [
      [THING.sword, 0x500, false],
      [THING.life, 0x600, true],
    ],
  );
  // Three bars, two with a robot: all three are health.
  put(0xfc27, 3);
  put(0xfc3e, 0x81, 0x83, 0x83);
  put(0xfc3c, 2);
  put(0xfc3a, 0, 40);
  const g = gear(r);
  assert.deepEqual([g.health, g.robots, g.blows], [3, 2, 40]);
  const gives = (kind: number) => powerUps(g, 2).find((p) => p.kind === kind)!;
  assert.equal(gives(THING.panther).good, true);
  assert.equal(gives(THING.robot).good, false);
  assert.equal(gives(THING.bar).gives, "Bars 3 to 4");
  // The gorilla of stage 2 after five blows, on the screen and then far from it.
  put(0xa6e0, 1, 1, 2);
  put(0xa6e0 + 0x17, 6);
  put(0xa6e0 + 0x1e, 5);
  assert.deepEqual(
    guardians(r, new Uint8Array(0x30000)).map((f) => [f.id, f.left, f.all]),
    [["gorilla", 19, 24]],
  );
  put(0xa6e0 + 8, 0x10);
  assert.deepEqual(guardians(r, new Uint8Array(0x30000)), []);
  // Land of another part in a bank is not this part's.
  put(0xfc0a, 0);
  put(0xfc26, 1);
  put(0xeb00 + 6 * 32 + 6, 1);
  assert.notEqual(bankSum(r, false), PARTS[0]![1]!.low);
  assert.equal(belongs(r, 0x600, 0x600, banksReady(r)), false);
  assert.equal(belongs(r, 0x600, 0x600, 1), true);
});
