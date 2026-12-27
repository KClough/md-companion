import assert from "node:assert/strict";
import { test } from "node:test";
import { spellWords } from "../../shared/axepages.ts";
import { status } from "../status.ts";

test("Status reads each player's magic and each foe's strength", () => {
  const ram = new Uint8Array(65536);
  assert.equal(status(ram), null);
  ram[0xc203] = 20;
  ram[0xc105] = 3;
  ram.set([3, 0, 48, 0, 1, 0, 0, 2], 0xfe7c);
  ram.set([2, 0, 16, 0, 9, 0, 0, 1], 0xfe8c);
  // A foe set up and hurt, one beyond a spell's reach, and one of a kind with no figure.
  for (const [at, kind, left, x] of [
    [0xd100, 128 | 56, 14, 300],
    [0xd180, 128 | 56, 16, 600],
    [0xd200, 128 | 9, 16, 300],
  ]) {
    ram[at] = kind;
    ram[at + 0x64] = left;
    ram.set([x >> 8, x & 255], at + 0x1c);
  }
  const view = status(ram)!;
  assert.deepEqual(view.foes, [{ left: 14, full: 16, x: 172, z: 0 }]);
  assert.deepEqual(
    view.players.map((p) => [p.name, p.magic, p.most]),
    [
      ["Gilius", 1, 4],
      ["Tyris Flare", 9, 9],
    ],
  );
  assert.deepEqual(spellWords(view.players[0]), ["Cast now: each foe loses 4", "With one more: loses 8"]);
  assert.deepEqual(spellWords(view.players[1]), ["Cast now: each foe loses 40", "Full: no stronger cast."]);
  ram[0xc104] = 4;
  assert.equal(status(ram)!.foes[0].full, undefined);
  assert.deepEqual(spellWords(status(ram)!.players[0]), []);
});
