import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, power, rom } from "./play.ts";
import { inspectEdges } from "./edges.ts";
import { wideView } from "../wideview.ts";

test("The live sprite list and both planes agree through both seams for 300 consecutive frames", { skip: !rom }, () => {
  const m = power(60, true),
    rules = wideView(m);
  rules.viewWidth = 448;
  advance(m, 1040);
  const counts = inspectEdges(m);
  for (let i = 0; i < 300; i++) {
    rules.beforeFrame();
    advance(m, m.frame + 1);
  }
  assert.equal(counts.frames, 300);
  assert.ok(counts.left > 0 && counts.right > 0, JSON.stringify(counts));
});
