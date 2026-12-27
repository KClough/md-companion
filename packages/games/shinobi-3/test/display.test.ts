import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { wideRenderer, drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { installDom } from "../../shining-force-2/test/minidom.ts";
import { u16 } from "../../shared/bytes.ts";
import { isDark } from "../../shared/fog.ts";
import { game } from "../module.ts";
import { MOST, type SceneView, before } from "../wideview.ts";
import { CRATE, DOOR, fixtures, leads, sceneNumber, sceneOf, wayOut } from "../level.ts";
import { arms, moves } from "../weapons.ts";
import { type PanelsView, drawTrail, open, pagePanels, signs } from "../companion/pagepanels.ts";
import { forest, run, start } from "../bot/play.ts";
import { tabLayout } from "../../../standalone/overlayer.ts";

test("the trail places the player and health drops relative to the camera", () => {
  const dots: number[][] = [],
    lines: number[][] = [],
    rectangles: number[][] = [];
  const ctx = {
    strokeRect() {},
    beginPath() {},
    stroke() {},
    lineTo(...v: number[]) {
      lines.push(v);
    },
    fillRect(...v: number[]) {
      rectangles.push(v);
    },
    arc(...v: number[]) {
      dots.push(v);
    },
  } as unknown as CanvasRenderingContext2D;
  drawTrail(ctx, {
    camera: { x: 228, y: 288 },
    trail: [
      { x: 333, y: 406, hit: true },
      { x: 340, y: 406, hit: false },
    ],
  });
  assert.deepEqual(lines, [
    [265, 230],
    [272, 230],
  ]);
  assert.deepEqual(rectangles.at(-1), [259, 224, 12, 12]);
  assert.deepEqual(dots[0].slice(0, 3), [272, 230, 9]);
});

test("one-screen buttons below the moved strip at both screen shapes", () => {
  for (const [width, height] of [
    [1920, 1080],
    [1280, 800],
  ]) {
    const zoom = width / 464;
    const t = tabLayout({
      width,
      height,
      dpr: 1,
      touch: true,
      count: pagePanels.panels.length + 1,
      picture: { left: 0, right: width, gamePx: zoom },
    });
    assert.ok(t);
    assert.ok(Math.min(...t.ys) > (height - 224 * zoom) / 2 + 24 * zoom);
  }
});
test("the picture stays inside the scene", () => {
  assert.equal(before(192, 2816, 0), 0);
  assert.equal(before(192, 2816, 1000), 96);
  assert.equal(before(192, 2816, 2496), 192);
  // A scene smaller than the picture stands in its middle.
  assert.equal(before(192, 464, 0), 24);
});

const found = findGames().find((g) => g.known.game.id === game.id);
const size = { width: 1280, height: 960, mm: 8.13 };

/** A machine with the wide view and the pages, and a plain one beside it that gets the same buttons. */
function pair(from: Genesis) {
  const plain = new Genesis(from.rom, { render: true });
  const wide = new Genesis(from.rom, { render: drawWide });
  for (const m of [plain, wide]) m.restore(from.snapshot());
  const rules = game.wideView!(wide) as SceneView;
  rules.viewWidth = 480;
  const kept: Record<string, unknown> = {};
  const logic = open({ rom: from.rom, kept, keep: (name, value) => (kept[name] = value), store: null });
  const watch = game.watch!(wide, {
    push: (kind, fields, data) => logic.event!({ kind, fields, frame: wide.frame, data: Uint8Array.from(data ?? []) }),
  });
  const out = wideRenderer(wide)!;
  let width = 0;
  const seen = { wide: 0, other: 0, sides: 0, beside: new Set<number>(), listed: new Set<number>() };
  const step = (buttons: number): PanelsView => {
    for (const m of [plain, wide]) m.setButtons(0, buttons);
    rules.beforeFrame();
    plain.runFrame();
    wide.runFrame();
    watch.afterFrame();
    if (out.outWidth !== width) {
      // A change of size belongs to a black screen.
      assert.ok(width === 0 || isDark(wide), `size ${width} to ${out.outWidth} at frame ${wide.frame}`);
      width = out.outWidth;
    }
    if (width > 320) {
      seen.wide++;
      // Every piece by its size and entry: those beside the picture, and those the game itself lists.
      const { vram, reg } = wide.vdp;
      for (let n = 0; n < rules.extraCount; n++)
        seen.beside.add((rules.extraEntry[n * 4 + 2] & 15) * 65536 + (rules.extraEntry[n * 4 + 3] & 0x7fff));
      for (let n = 6, at = ((reg[5] & 126) << 9) + 48; n < 80; n++, at += 8)
        seen.listed.add(vram[at + 2] * 65536 + (u16(vram, at + 4) & 0x7fff));
      if (wide.frame % 20 === 0) {
        const left = rules.pieces.left;
        for (let y = 24; y < 224; y++)
          for (let x = 0; x < width; x++) {
            const inside = x >= left && x < left + 320;
            if (!inside) seen.sides += out.pixels[y * width + x] !== 0xff000000 ? 1 : 0;
            else if (out.pixels[y * width + x] !== plain.renderer!.pixels[y * 320 + x - left]) seen.other++;
          }
      }
    }
    return logic.observe(wide.ram, wide.frame);
  };
  return { plain, wide, rules, step, seen, logic, kept };
}

test("the first forest and a room of the maze: the console's picture and memory stay, and the pages are true", { skip: !found }, () => {
  const warm = new Genesis(readFileSync(found!.path));
  start(warm);
  const a = pair(warm);
  let v = a.step(0);
  assert.equal(v.show, false);
  let hit = false;
  for (let i = 0; i < 700; i++) {
    v = a.step(buttonMask(i < 500 ? forest(i) : "Left"));
    hit ||= v.trail.some((p) => p.hit);
  }
  // A ninjitsu runs in a routine of its own: the picture keeps its size.
  for (let i = 0; i < 200; i++) v = a.step(buttonMask(i < 5 ? "A" : ""));
  assert.equal(v.stats!.magic, 0);
  assert.deepEqual(a.wide.ram, a.plain.ram);
  assert.ok(a.seen.wide > 800 && a.seen.sides > 100000, `${a.seen.wide} ${a.seen.sides}`);
  assert.equal(a.seen.other, 0);
  // What stands beside the picture is made of the pieces the game shows once it is in the picture.
  const known = [...a.seen.beside].filter((piece) => a.seen.listed.has(piece));
  assert.ok(known.length > 4 && known.length > a.seen.beside.size / 2, `${known.length} of ${a.seen.beside.size}`);
  assert.deepEqual([v.stats!.round, v.ground!.round, v.ground!.part], [1, 1, 1]);
  assert.ok(v.art && hit);
  assert.deepEqual(
    v.ground!.crates.map((c) => c.holds),
    [0, 2, 1, 0],
  );
  assert.deepEqual(arms(a.wide.ram)!.buttons, ["A", "B", "C"]);

  installDom();
  Object.assign(globalThis, {
    ImageData: class {
      data: Uint8ClampedArray;
      constructor(width: number, height: number) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  });
  const page = (id: string): string => {
    const root = document.createElement("div");
    pagePanels.panels.find((p) => p.id === id)!.draw(root, v, size);
    return root.textContent!;
  };
  assert.match(page("status"), /Health15 \/ 16/);
  // Nothing hidden is told before the tap, and the choice is kept.
  assert.match(page("trail"), /Round 1, part 1Show crates$/);
  a.logic.act!({ show: true });
  assert.deepEqual(a.kept, { "crates-shown": true });
  v = a.step(0);
  assert.match(page("trail"), /Hide crates5ShurikenPPower pack$/);
  assert.match(page("weapons"), /Shuriken13Sword13/);
  assert.match(page("moves"), /Dive kick: In the air, hold Down and press Attack \(B\)/);

  // Another round, by the game's own way of going to a part of one.
  for (const m of [a.plain, a.wide]) {
    m.ram.set([5, 1, 2], 0x37ac);
    m.ram[0x29] |= 8;
  }
  for (let i = 0; i < 1500 && !(v.ground?.scene === sceneOf(6, 2, 2) && v.art); i++) v = a.step(0);
  for (let i = 0; i < 200; i++) v = a.step(buttonMask(i % 60 < 24 ? "Right+C" : "Right"));
  assert.deepEqual(a.wide.ram, a.plain.ram);
  assert.equal(a.seen.other, 0);
  assert.equal(a.rules.differed, 0);
  assert.ok(wideRenderer(a.wide)!.outWidth > 320);
  assert.equal(v.ground!.scene, sceneNumber(a.wide.ram));
  assert.match(page("trail"), /^.*Round 6, room 3Hide crates and doors/);
  assert.deepEqual(
    v.ground!.doors.filter((d) => d.way).map((d) => d.to),
    [4],
  );
  assert.equal(signs(v.ground!).at(-1)!.text, "Way out");
});

test("the horse and the board, where the ground goes round, are wide as well", { skip: !found }, () => {
  const warm = new Genesis(readFileSync(found!.path));
  run(warm, 4120);
  const a = pair(warm);
  let v = a.step(0);
  for (let i = 0; i < 400; i++) v = a.step(0);
  assert.deepEqual(a.wide.ram, a.plain.ram);
  assert.equal(a.seen.other, 0);
  assert.ok(a.seen.wide > 300);
  assert.equal(v.stats!.round, 4);
  assert.equal(v.ground, null);
  assert.ok(v.camera && v.trail.length);
});

test("every room of the maze has a way to the guardian, and every crate a mark", { skip: !found }, () => {
  const rom = readFileSync(found!.path);
  for (let part = 0; part < 8; part++) {
    let at = part;
    for (let doors = 0; at >= 0; doors++) {
      assert.ok(doors < 8, `room ${part + 1}`);
      const scene = sceneOf(6, 2, at);
      const way = wayOut(rom, scene);
      const door = fixtures(rom, scene).find((f) => f.kind === DOOR && f.number === way);
      assert.ok(door, `room ${at + 1}`);
      at = leads(door);
    }
  }
  assert.ok(fixtures(rom, sceneOf(1, 1)).some((f) => f.kind === CRATE));
  assert.equal(moves(["C", "A", "B"]).filter((m) => m.how.includes("(A)")).length, 4);
  assert.ok(MOST <= 512);
});
