import assert from "node:assert/strict";
import { test } from "node:test";
import { timeLines } from "../linetimer.ts";

test("timing a frame's lines leaves the hooks as they would have been without it", () => {
  const drawn: string[] = [];
  const plain = (line: number) => void drawn.push(`plain ${line}`);
  const vdp: { onLine: ((line: number) => void) | null } = { onLine: plain };
  let added = 0;
  const frame = () => {
    for (let line = 0; line < 3; line++) vdp.onLine?.(line);
  };
  // A game's hook for one frame, which puts the plain one back on the last line.
  vdp.onLine = (line) => {
    drawn.push(`own ${line}`);
    if (line === 2) vdp.onLine = plain;
  };
  let undo = timeLines(vdp, () => added++);
  frame();
  undo();
  assert.deepEqual(drawn, ["own 0", "own 1", "own 2"], "the game's hook draws the timed frame");
  assert.equal(vdp.onLine, plain, "and is gone after it");
  assert.equal(added, 3);
  undo = timeLines(vdp, () => added++);
  frame();
  undo();
  assert.equal(vdp.onLine, plain);
  assert.deepEqual(drawn.slice(3), ["plain 0", "plain 1", "plain 2"]);
  vdp.onLine = null;
  timeLines(vdp, () => added++)();
  assert.equal(vdp.onLine, null);
});
