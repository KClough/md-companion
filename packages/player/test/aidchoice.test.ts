// A picture aid may offer more looks than off and on; a game without them keeps its two choices.

import { test } from "node:test";
import assert from "node:assert/strict";
import { aidPlacement } from "../aid.ts";
import { aidSetting, tweakRows } from "../player.ts";

const plain = { id: "exit", label: "Exit pointer", normal: "Off", changed: "On", hint: "" };
const looks = { ...plain, id: "mark", more: [{ value: "shadow", label: "Shadow" }] };

test("an aid's extra looks follow off and on in its row; without them the row is unchanged", () => {
  assert.deepEqual(
    tweakRows([], plain)[0].choices.map((c) => c.value),
    ["off", "on"],
  );
  assert.deepEqual(
    tweakRows([], looks)[0].choices.map((c) => c.value),
    ["off", "on", "shadow"],
  );
});

test("a stored choice the aid does not offer counts as off", () => {
  assert.equal(aidSetting({ "house.mark": "shadow" }, looks), "shadow");
  assert.equal(aidSetting({ "house.mark": "on" }, looks), "on");
  assert.equal(aidSetting({}, looks), "off");
  assert.equal(aidSetting({ "house.exit": "shadow" }, plain), "off");
  assert.equal(aidSetting({ "house.exit": "on" }, plain), "on");
});

test("a shadow mark keeps its place inside the picture", () => {
  assert.deepEqual(aidPlacement(320, 224, [{ x: 100, y: 90, kind: "shadow" }]), [{ x: 100, y: 90, kind: "shadow", inside: true }]);
});
