import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { WatchFeed } from "../../../machine/src/game.ts";
import { PAD_DEFAULTS } from "../../../player/controls.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { ART_MAP_EVENT, decodeArtMap } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { racePage } from "../companion/pages.ts";
import { game } from "../module.ts";
import { raceOf } from "../race.ts";
import { placesOf, wideView } from "../wideview.ts";
import { press, rom, TO_CAR_SHOP } from "./play.ts";

test("every controller button has one use", () => {
  const used = Object.values({ ...PAD_DEFAULTS, ...game.defaultButtons!.pad })
    .flat()
    .filter((code) => code !== "");
  assert.equal(new Set(used).size, used.length);
});

test("the first race: the map, the shoulders' weapons, and a bigger picture that leaves the game's own alone", { skip: !rom }, () => {
  const plain = new Genesis(rom!, { sound: true, render: true, sixButton: true });
  const wide = new Genesis(rom!, { sound: true, render: drawWide, sixButton: true });
  const rules = wideView(wide);
  const renderer = wideRenderer(wide)!;
  rules.viewWidth = 480;
  rules.viewHeight = 270;
  // The displays stay where the console has them, so that the whole middle compares.
  rules.panelsAtEdges = false;
  const sent: { width: number; height: number }[] = [];
  const feed: WatchFeed = {
    push(kind, _fields, data) {
      const picture = kind === ART_MAP_EVENT && decodeArtMap(data as Uint8Array);
      if (picture) sent.push(picture);
    },
  };
  const watcher = game.watch!(plain, feed);
  let said: ReturnType<typeof placesOf> | null = null;
  let compared = 0;
  let race = 0;
  const run = (buttons: string, frames: number): void =>
    press(
      [plain, wide],
      buttons,
      frames,
      () => {
        rules.beforeFrame();
        if (plain.ram[0xc257] === 0x1e) said = placesOf(plain.ram, true);
        plain.renderer!.spriteLimit = renderer.outWidth === 320 && renderer.outHeight === 224;
      },
      () => {
        watcher.afterFrame();
        assert.equal(Buffer.compare(plain.ram, wide.ram), 0, "work RAM, frame " + wide.frame);
        assert.equal(Buffer.compare(plain.vdp.vram, wide.vdp.vram), 0, "video RAM, frame " + wide.frame);
        if (race === 0 && rules.scene !== "map") return;
        race++;
        assert.ok(rules.scene === "map" && renderer.mapDrawn, "drawn from the track, frame " + wide.frame);
        const p = plain.renderer!;
        for (let y = 0; y < 224; y++) {
          const at = (y + renderer.top) * renderer.outWidth + renderer.left;
          const own = p.pixels.subarray(y * 320, (y + 1) * 320);
          const x = own.findIndex((c, i) => c !== renderer.pixels[at + i]);
          assert.equal(x, -1, `frame ${wide.frame}, line ${y}, column ${x}`);
        }
        // Where the game does show a car or a shot, it stands where the module would put it.
        if (!said || plain.ram[0xc257] !== 0x1a) return;
        for (const [i, [x, y]] of said.away) {
          const chip = [u16(plain.vdp.vram, 0xf000 + i * 8 + 6) - 128, u16(plain.vdp.vram, 0xf000 + i * 8) - 128];
          if (chip[1] === -127 || chip[1] >= 224 || x < -64 || x >= 320) continue;
          assert.deepEqual(chip, [x, y], `sprite ${i}, frame ${wide.frame}`);
          compared++;
        }
      },
    );
  for (const wait of [...TO_CAR_SHOP, 300]) {
    run("", wait);
    run("Start", 6);
  }
  run("", 500);
  run("Start", 6);
  run("", 330);
  assert.deepEqual(
    sent.map((p) => [p.width, p.height]),
    [[3072, 912]],
  );
  const arms = (): string =>
    raceOf(plain.ram, rom!)!
      .arms[0].map((arm) => arm.left)
      .join();
  assert.equal(arms(), "1,2,1");
  // R1, L1 and R2, with the thumb on the accelerator, once the lights have gone out.
  run("B", 100);
  run("B+Y", 12);
  run("B", 60);
  assert.equal(arms(), "0,2,1");
  // Held a moment longer, L1 drops both slicks.
  run("B+Z", 12);
  run("B", 60);
  assert.equal(arms(), "0,0,1");
  run("B+X", 12);
  run("B", 60);
  assert.equal(arms(), "0,0,0");
  for (let i = 0; i < 12; i++) {
    run("B+Left", 12);
    run("B", 78);
  }
  assert.ok(compared > 1000, "sprites compared: " + compared);
  const now = raceOf(plain.ram, rom!)!;
  assert.deepEqual(
    now.racers.map((r) => r.name),
    ["You", "Viper", "Shred", "Rip"],
  );
  assert.deepEqual(now.racers.map((r) => r.place).sort(), [1, 2, 3, 4]);
  // On the Duo's lower screen the letters keep Size 4.
  assert.ok(racePage(now, true, 1200, 823, 5, (text, px) => text.length * px * 0.68).size >= 4);
});
