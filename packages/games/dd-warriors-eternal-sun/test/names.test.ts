// Members who share a name: the game lets the player call all four the same. What the journal tells of
// gains, levels and falls goes by the party as a whole, whoever stands where.

import { test } from "node:test";
import assert from "node:assert/strict";
import { partyNews } from "../panels.ts";
import type { Follow } from "../panels.ts";
import { PlayRecord } from "../record.ts";
import { EVENT } from "../watch.ts";

const member = (name: string, level = 1, down = false): Follow => ({ name, level, down });

test("levels and falls of members who share a name are told for the one they happened to", () => {
  const [a, b] = [member("A", 1), member("A", 3)];
  const none = { level: [], fell: [] };
  assert.deepEqual(partyNews([a, b], [b, a]), none, "they change places");
  assert.deepEqual(partyNews([a, b], [b, member("A", 2)]), { level: [["A", 2]], fell: [] });
  assert.deepEqual(partyNews([a, a], [member("A", 2), member("A", 2)]), {
    level: [
      ["A", 2],
      ["A", 2],
    ],
    fell: [],
  });
  assert.deepEqual(partyNews([a, member("A", 3, true)], [member("A", 3, true), a]), none);
  assert.deepEqual(partyNews([a, member("A", 3, true)], [member("A", 1, true), member("A", 3, true)]), { level: [], fell: ["A"] });
  assert.deepEqual(partyNews([a, a], [member("B"), a]), none, "someone new has neither risen nor fallen");
});

test("a gain that was never told is the party's own, with equal names and with members changing places", () => {
  const record = new PlayRecord();
  let frame = 0;
  const say = (did: string, fields: Record<string, string> = {}) =>
    record.event({ kind: EVENT, frame: (frame += 60), fields: { did, ...fields } } as never);
  record.event({ kind: "campaign", frame: 1, fields: { id: "one" } } as never);
  say("new");
  say("step", { place: "24", cell: "1", size: "17x9" });
  say("people", { people: "A:1:false:100,A:1:false:75,B:1:false:20", place: "24" });
  say("people", { people: "A:1:false:75,B:1:false:20,A:1:false:100", place: "24" });
  const told = () => record.line.events.filter((e) => e.id !== "floor").map((e) => `${e.id} ${e.what}`);
  assert.deepEqual(told(), []);
  say("people", { people: "A:1:false:120,A:1:false:75,B:1:false:20", place: "24" });
  assert.deepEqual(told(), ["gained 20"]);
  // Both rise to the same level, one told as it happened and one not.
  say("level", { who: "A", level: "2" });
  say("people", { people: "A:2:false:120,A:2:false:75,B:1:true:20", place: "24" });
  assert.deepEqual(told(), ["gained 20", "level A:2", "level A:2", "fell B"]);
});
