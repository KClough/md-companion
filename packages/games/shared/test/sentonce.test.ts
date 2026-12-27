import assert from "node:assert/strict";
import { test } from "node:test";
import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { KeptPart, SentOnce } from "../sentonce.ts";

test("a large part goes once, and again to a panel that has not got it", async () => {
  const once = new SentOnce<{ key: number; text: string }>();
  const whole = { key: 7, text: "ground" };
  const early = new KeptPart<typeof whole>();
  const tools = { act: (action: unknown) => assert.ok(once.asked(action)) } as PanelTools;
  assert.equal(early.of(once.part(whole), tools), whole);
  const second = once.part(whole);
  assert.deepEqual(second, { key: 7 });
  assert.equal(early.of(second, tools), whole);
  const late = new KeptPart<typeof whole>();
  assert.equal(late.of(second, tools), null);
  await Promise.resolve();
  assert.equal(late.of(once.part(whole), tools), whole);
  assert.equal(early.of(once.part({ key: 8, text: "dug" }), tools)?.text, "dug");
  assert.equal(once.asked({ job: 1 }), false);
});
