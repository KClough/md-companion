// The New Zealand Story: the first round by scripted buttons with the bigger picture on and off, the map and what the page says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { ART_MAP_EVENT, decodeArtMap } from "../../shared/artmap.ts";
import { Sheet } from "../../shared/sheet.ts";
import { observer, SECRETS_KEY, watch } from "../artmap.ts";
import { mapButtons } from "../buttons.ts";
import { mazeEntry, status, type Status } from "../level.ts";
import { game } from "../module.ts";
import { clock, drawWords, title, warpWords } from "../picture.ts";
import { before, wideView } from "../wideview.ts";
import { pair, play, rom, ROUND } from "./play.ts";

const skip = rom ? false : "no cartridge on this computer";

test("the first round in widescreen: the game and the console's picture stay the same, the sides are the maze", { skip }, () => {
  const { wide, rules, renderer, step } = pair(rom!);
  const pictures: ReturnType<typeof decodeArtMap>[] = [];
  const events: string[] = [];
  const watching = watch(wide, {
    push(kind: string, fields: Record<string, string>, data: Uint8Array) {
      if (kind !== ART_MAP_EVENT) return;
      events.push(fields.areaKey);
      pictures.push(decodeArtMap(data));
    },
  } as never);
  let far = 0;
  let last = "";
  let off = true;
  let maze = 0;
  let now: Status | null = null as Status | null;
  for (let f = 0; f < ROUND + 1500; f++) {
    step(play(f));
    watching.afterFrame();
    if (f === ROUND + 300) now = status(wide.ram);
    const size = `${renderer.outWidth}x${renderer.outHeight}`;
    // Bigger or smaller only while the display is off, and from the round's second frame on always with its sides.
    if (size !== last && f > 400) assert.ok(off, `the size changed in the light, frame ${f}`);
    const first = off;
    last = size;
    off = (wide.vdp.reg[1] & 0x40) === 0;
    if (rules.scene !== "map" || off || first) continue;
    maze++;
    assert.ok(renderer.mapDrawn, "frame " + f);
    far = Math.max(far, renderer.map!.extraCount!);
  }
  assert.ok(maze > 1000, `${maze} frames of the maze`);
  assert.ok(far > 4, "enemies and things beside the old picture");
  assert.deepEqual(events, ["round-0"]);
  assert.deepEqual([pictures[0]!.width, pictures[0]!.height], [1024, 1024]);
  assert.ok(now);
  assert.deepEqual([now.round, now.lives, now.air, now.warp], [0, 3, null, null]);
  assert.deepEqual(now.kiwi, { x: 728, y: 136 });
  // 14,400 frames from the start of the round.
  assert.ok(now.seconds > 232 && now.seconds < 238, String(now.seconds));
  assert.equal(
    now.letters
      .map((l) => l.letter)
      .sort()
      .join(""),
    "DETX",
  );
  // The door at the start stands on ground: not every cell is one tile.
  assert.notEqual(mazeEntry(wide.ram, 0, 0), mazeEntry(wide.ram, 40, 110));
});

test("score and lives keep their places in the whole picture while the console's part of it moves", { skip }, () => {
  const machine = new Genesis(rom!, { sound: true, render: drawWide });
  const rules = wideView(machine);
  const renderer = wideRenderer(machine)!;
  [rules.viewWidth, rules.viewHeight] = [480, 270];
  const lefts = new Set<number>();
  const places = new Set<string>();
  for (let f = 0; f < ROUND + 330; f++) {
    rules.beforeFrame();
    machine.setButtons(0, buttonMask(play(f)));
    machine.runFrame();
    if (!renderer.mapDrawn) continue;
    const { statusCount, statusEntry } = renderer.map!;
    assert.equal(statusCount, 14, "frame " + f);
    lefts.add(renderer.left);
    // The first digit of the score, and the number of lives.
    places.add([0, 11].map((n) => `${statusEntry![n * 4] + renderer.left},${statusEntry![n * 4 + 1] + renderer.top}`).join(" "));
  }
  assert.ok(lefts.size > 20, `${lefts.size} places of the console's part`);
  assert.deepEqual([...places], ["208,16 40,246"]);
});

test("at an end of the maze the console's picture stands at that side", () => {
  assert.equal(before(480, 256, 1024, 0), 0);
  assert.equal(before(480, 256, 1024, 400), 112);
  assert.equal(before(480, 256, 1024, 768), 224);
  assert.equal(before(270, 224, 1024, 10), 10);
});

const made = (part: Partial<Status>): Status => ({
  round: 4,
  lives: 3,
  seconds: 62,
  air: 9,
  you: { x: 0, y: 0 },
  kiwi: { x: 0, y: 0 },
  warp: { x: 0, y: 0, shots: 8, to: 4, out: { x: 9, y: 9 } },
  letters: [],
  held: [true, false, true, false, false, true],
  ...part,
});

test("the page's words, and room for them on the Duo's second screen", () => {
  assert.equal(clock(62), "1:02");
  assert.equal(title(made({})), "Round 2-1");
  assert.equal(title(made({ round: 13 })), "Final round");
  assert.equal(warpWords(made({})), "Shoot W 8 times: a way to the dot");
  const door = { x: 0, y: 0, shots: 0, to: 13, out: { x: 9, y: 9 } };
  assert.equal(warpWords(made({ warp: door })), "Walk into W: it leads to the final round");
  const back = new Sheet(1, 1);
  back.fill(0, 0, 1, 1, 0x10131c);
  for (const state of [made({}), made({ round: 12, seconds: 0, kiwi: null, warp: door })]) {
    const sheet = new Sheet(423, 841 - 98);
    drawWords(sheet, state, true, 8.13);
    assert.ok(
      sheet.px.subarray(sheet.w * (sheet.h - 2)).every((pixel) => pixel === back.px[0]),
      "the last lines are free",
    );
    for (let y = 0; y < sheet.h; y++) assert.equal(sheet.px[(y + 1) * sheet.w - 1], back.px[0], "line " + y);
  }
});

test("secrets are off until asked for, and the choice is kept", async () => {
  const kept = new Map<string, Uint8Array>();
  const store = {
    get: async (key: string) => kept.get(key) ?? null,
    set: async (key: string, bytes: Uint8Array) => void kept.set(key, bytes),
  } as never;
  const first = observer(new Uint8Array(0x200), store);
  await Promise.resolve();
  assert.equal(first.views().secrets, false);
  first.act!({ secrets: true });
  assert.equal(first.views().secrets, true);
  assert.deepEqual([...kept.get(SECRETS_KEY)!], [1]);
  const second = observer(new Uint8Array(0x200), store);
  await new Promise((done) => setTimeout(done));
  assert.equal(second.views().secrets, true);
});

test("the shoulder fires again and again, the game's own buttons are as they were", () => {
  const machine = { frame: 100 } as never as { frame: number };
  const at = (frame: number, buttons: string) => {
    machine.frame = frame;
    return mapButtons(machine as never, buttonMask(buttons));
  };
  assert.equal(at(100, "A+B+C+Right"), buttonMask("A+B+C+Right"));
  const held = Array.from({ length: 16 }, (_, i) => (at(101 + i, "X+B") === buttonMask("B+C") ? "C" : "-")).join("");
  assert.equal(held, "CCCC----CCCC----");
  const used = Object.values({ ...PAD_DEFAULTS, ...game.defaultButtons!.pad })
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
});
