import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { ART_MAP_EVENT, decodeArtMap } from "../../shared/artmap.ts";
import { closeGlyph } from "../../shared/smallletters.ts";
import { Sheet } from "../../shared/sheet.ts";
import { arrows, watch } from "../artmap.ts";
import { mapButtons } from "../buttons.ts";
import { game } from "../module.ts";
import { drawChallenge, drawRace, names, next, title } from "../picture.ts";
import { DRIVER_NAMES, LAST_RACE, raceName, status, type Status } from "../status.ts";
import { BLOCK, road } from "../track.ts";
import { pair, play, playPair, RACE, rom } from "./play.ts";

test("from power-on, 35 seconds of the first race: the game and its own part of the picture are untouched, and the size changes in the dark only", {
  skip: !rom,
}, () => {
  const { wide, rules, renderer, step } = pair(rom!);
  let big = false;
  let beside = 0;
  for (let f = 0; f < RACE + 2100; f++) {
    step(play(f));
    const lit = wide.vdp.cram.some((colour) => colour !== 0);
    if ((renderer.outWidth === 480) !== big) assert.ok(!lit, "the size changes while the picture is lit, frame " + f);
    big = renderer.outWidth === 480;
    if (f < RACE + 20 || rules.scene !== "map") continue;
    assert.ok(renderer.mapDrawn || !lit, "the sides are drawn, frame " + f);
    if (renderer.map!.extraCount! > 0) beside++;
  }
  assert.ok(beside > 200, "frames with cars beside the console's picture: " + beside);
});

test("head to head keeps the console's picture, where leaving it costs the point", { skip: !rom }, () => {
  const { wide, rules, renderer, step } = pair(rom!);
  for (let f = 0; f < 2000; f++) {
    step(playPair(f));
    assert.ok(renderer.outWidth <= 320 && rules.scene === "console", "frame " + f);
  }
  const now = status(wide.ram, rom!)!;
  assert.deepEqual([now.kind, now.racing, now.cars.length], ["pair", true, 2]);
  assert.equal(now.cars[0].points + now.cars[1].points, 8);
});

test("the page: the track's picture comes once, with the road inside it and every car", { skip: !rom }, () => {
  const machine = new Genesis(rom!, { render: true, sound: true });
  const sent: { width: number; height: number }[] = [];
  const watcher = watch(machine, {
    push(kind, _fields, data) {
      const picture = kind === ART_MAP_EVENT && decodeArtMap(data as Uint8Array);
      if (picture) sent.push(picture);
    },
  });
  for (let f = 0; f < RACE + 300; f++) {
    machine.setButtons(0, buttonMask(play(f)));
    machine.runFrame();
    watcher.afterFrame();
  }
  const found = road(rom!, machine.ram)!;
  assert.deepEqual(
    sent.map(({ width, height }) => [width, height]),
    [[found.width, found.height]],
  );
  assert.equal(found.way.length, 28);
  // One step of the lap after the other, block by block.
  found.way.forEach((place, i) => {
    const before = found.way[(i + 27) % 28];
    assert.ok(Math.max(Math.abs(place.x - before.x), Math.abs(place.y - before.y)) <= BLOCK * 2, "step " + i);
  });
  // The first arrow stands at the start and points up, as the cars do.
  assert.equal(Math.round((arrows(found)[0].turn * 180) / Math.PI), -90);
  const now = status(machine.ram, rom!)!;
  assert.deepEqual([now.kind, now.race, now.lives, now.cars.length], ["challenge", 0, 3, 4]);
  for (const car of now.cars)
    assert.ok(car.x > found.x && car.x < found.x + found.width && car.y > found.y && car.y < found.y + found.height, "car " + car.car);
  assert.equal(status(new Uint8Array(0x10000), rom!), null);
});

test("every race has its name, in letters the page has", { skip: !rom }, () => {
  assert.equal(raceName(rom!, 2), "Desktop Dropoff");
  for (let race = 1; race <= LAST_RACE; race++) {
    const name = raceName(rom!, race);
    assert.ok(name.length > 3, "race " + race);
    for (const letter of name.replace(/ /g, "")) assert.ok(closeGlyph(letter).rows.length > 0, `${letter} in ${name}`);
  }
});

const made = (part: Partial<Status>): Status => ({
  kind: "challenge",
  racing: false,
  race: 5,
  name: "Oatmeal In Over-Drive",
  laps: 3,
  cars: [],
  lives: 2,
  wins: 1,
  races: 2,
  drivers: DRIVER_NAMES.map((name, i) => ({ name, standing: i === 2 ? "you" : i < 4 ? "racing" : i < 6 ? "out" : "waiting" })),
  ...part,
});

test("the page's words, and room for them on the Duo's second screen", () => {
  assert.deepEqual(title(made({})), ["Race 5 of 25", "Oatmeal In Over-Drive"]);
  assert.deepEqual(title(made({ race: 0 })), ["Qualifying race", "Come first to get in"]);
  assert.deepEqual(next(made({})), ["Win 1 more for a bonus race", "Top two 2 more times: a rival is out"]);
  assert.deepEqual(next(made({ race: 0 })), []);
  assert.equal(names(made({}), "racing"), "Cherry, Chen, You, Walter");
  assert.equal(names(made({}), "out"), "Dwayne, Joel");
  const cars = [1, 2, 0, 3].map((car) => ({ car, colour: car, name: car ? "Dwayne" : "You", x: 0, y: 0, points: 4 }));
  const back = new Sheet(1, 1);
  back.fill(0, 0, 1, 1, 0x10131c);
  for (const [sheet, draw] of [
    [new Sheet(390, 841), drawRace],
    [new Sheet(1264, 841), drawChallenge],
  ] as const) {
    draw(sheet, made({ racing: true, cars }), 8.13);
    // Nothing reaches the bottom or the right edge.
    assert.ok(sheet.px.subarray(sheet.w * (sheet.h - 4)).every((pixel) => pixel === back.px[0]));
    for (let y = 0; y < sheet.h; y++) assert.equal(sheet.px[(y + 1) * sheet.w - 1], back.px[0], "line " + y);
  }
});

test("accelerate and brake have a second place on the lower shoulders, and every button one use", () => {
  const pressed = (buttons: string) => mapButtons(null as never, buttonMask(buttons));
  assert.equal(pressed("X"), buttonMask("B"));
  assert.equal(pressed("Y+Left"), buttonMask("A+Left"));
  assert.equal(pressed("A+B+C+Start"), buttonMask("A+B+C+Start"));
  const pad = { ...PAD_DEFAULTS, ...game.defaultButtons!.pad };
  const used = Object.values(pad)
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
  assert.deepEqual([pad.B, pad.A, pad.X, pad.Y], [["0"], ["2"], ["7"], ["6"]]);
});
