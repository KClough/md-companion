// Deliveries to a companion in the same page: straight to it, after the tick, and kept when it fails.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedEvent } from "../../companion-kit/src/feed.ts";
import { companionLink } from "../companionlink.ts";
import type { PlayerState } from "../state.ts";

test("a companion in the page gets each delivery as it is, and one it could not take again", async () => {
  const got: [number, Uint8Array | null, FeedEvent[]][] = [];
  let resent = 0;
  let fails = false;
  const link = companionLink({
    state: { superseded: false, feed: { resend: () => resent++ } } as unknown as PlayerState,
    send: async () => assert.fail("no request is made"),
    log: () => {},
    companion: (frame, ram, events) => {
      if (fails) throw new Error("a companion's fault");
      got.push([frame, ram, events]);
    },
  });
  const event: FeedEvent = { frame: 4, kind: "x", fields: { a: "1" }, data: new Uint8Array([1]) };
  const ram = new Uint8Array(4);
  link.queue([event]);
  const sent = link.push(4, ram);
  assert.equal(got.length, 0, "not inside the display's tick");
  assert.ok(link.busy());
  await sent;
  assert.deepEqual(got, [[4, ram, [event]]]);
  fails = true;
  link.queue([event]);
  await link.push(8, ram);
  assert.equal(resent, 1);
  fails = false;
  await link.push(12, ram);
  assert.deepEqual(got[1], [12, ram, [event]]);
});
