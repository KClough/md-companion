// The Jump shadow's three choices: the original game (no mark), a diamond, or a shadow on the ground.
// Invented work RAM for the reader alone; no game runs here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { tweakRows } from "../../../player/player.ts";
import { wideView } from "../wideview.ts";

/** Nigel in a room, falling, with the floor far below him. */
function falling() {
  const m = new Genesis(new Uint8Array(0x200000), { render: drawWide });
  const put = (at: number, v: number) => ((m.ram[at] = v >> 8), (m.ram[at + 1] = v & 255));
  put(0x1204, 149);
  m.ram[0x5400] = 20;
  m.ram[0x5401] = 20;
  put(0x5428, 0xd192 + 2 * (20 * 74 + 20));
  put(0x1c00, 0x66b4);
  put(0x5418, 20 * 16);
  put(0x541a, 20 * 16 + 15);
  put(0x541c, 20 * 16);
  put(0x541e, 20 * 16 + 15);
  put(0x540e, 288);
  put(0x5410, 232);
  put(0x5412, 50);
  put(0x542c, 0x10);
  put(0x0f50, 0xfe00);
  return wideView(m);
}

test("the Tweaks row offers the original game, a diamond and a shadow, in that order", () => {
  const row = tweakRows([], falling().aid).find((one) => one.id === "house.jump-shadow");
  assert.deepEqual(row?.choices, [
    { value: "off", label: "Original" },
    { value: "on", label: "Diamond" },
    { value: "shadow", label: "Shadow" },
  ]);
});

test("each choice marks the same spot: nothing, a diamond, or a shadow", () => {
  const rules = falling();
  const at = (on: boolean, choice: string) => {
    rules.aidOn = on;
    rules.aidChoice = choice;
    rules.beforeFrame();
    return rules.pointer();
  };
  assert.deepEqual(at(false, "off"), []);
  assert.deepEqual(at(true, "on"), [{ x: 160, y: 154, kind: "key" }]);
  assert.deepEqual(at(true, "shadow"), [{ x: 160, y: 154, kind: "shadow" }]);
});
