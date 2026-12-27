// The people beside the console's picture, on a walk from the hall to the shops. Skipped without the game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { toHall, toShopPassage } from "../bot/castle.ts";
import { wideView } from "../wideview.ts";
import { found } from "./live.ts";

/** The game's own part of the picture: the rest of the 320 is the portraits' strip. */
const FIELD = 224;
/** The party's own tiles: the four may move at once, as after a talk. */
const party = (attr: number) => (attr & 2047) >= 0x4ff && (attr & 2047) < 0x523;

test("townspeople stand beside the picture before they come into it, and the game goes on as without", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide, sound: false });
  const plain = new Genesis(rom.slice(), { render: false, sound: false });
  const view = wideView(m);
  view.viewWidth = 480;
  view.viewHeight = 270;
  let before: number[][] = [];
  let beside = 0;
  let cameIn = 0;
  const inside = ([x, y]: number[]) => x > -16 && x < FIELD && y > -24 && y < FIELD;
  for (const [frames, button] of [...toHall, ...toShopPassage])
    for (let i = 0; i < frames; i++) {
      for (const g of [m, plain]) g.setButtons(0, button ? buttonMask(button) : 0);
      view.beforeFrame();
      m.runFrame();
      plain.runFrame();
      const now: number[][] = [];
      const { people } = view;
      for (let e = 0; e < people.count * 4; e += 4) if (!party(people.entries[e + 3])) now.push([...people.entries.slice(e, e + 4)]);
      for (const one of before.length && now.length ? now.filter(inside) : []) {
        const was = before.find(([x, y, , attr]) => Math.abs(x - one[0]) <= 8 && Math.abs(y - one[1]) <= 8 && attr === one[3]);
        assert.ok(was, `nobody comes from nowhere (${one})`);
        if (!inside(was)) cameIn++;
      }
      beside += now.filter((one) => !inside(one)).length;
      before = now;
    }
  assert.ok(beside > 1000, `people beside the picture (${beside})`);
  assert.ok(cameIn > 2, `and some of them came into it (${cameIn})`);
  assert.deepEqual(m.ram, plain.ram);
});
