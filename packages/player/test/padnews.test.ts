// "Controller connected" is said only for a controller that really arrives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { padNews } from "../session.ts";

test("a controller that was there when the page opened is not announced at its first press; a later one is", () => {
  const news = padNews(() => true);
  assert.equal(news.arrived(), false, "the first press");
  assert.equal(news.arrived(), true, "a second controller");
});

test("one that leaves and comes back is announced, before its first press too", () => {
  const used = padNews(() => true);
  used.arrived();
  used.left();
  assert.equal(used.arrived(), true);

  let present = true;
  const unused = padNews(() => present);
  unused.changed();
  present = false;
  unused.changed();
  present = true;
  unused.changed();
  assert.equal(unused.arrived(), true);
});

test("with none there at the start, or on a PC, every arrival is announced", () => {
  const news = padNews(() => false);
  assert.equal(news.arrived(), true);
  assert.equal(news.arrived(), true);
});
