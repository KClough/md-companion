// Ecco: The Tides of Time's Clues: only what the game showed. A message may hold several parts,
// one for each time it is heard (byte $0B ends a part), and the game shows one part a hearing; a
// "*" opens a part and is not drawn, and anywhere else the game leaves a blank for it. Without a
// game file on made-up messages; with a local game file, the cartridge's own messages are counted
// (numbers only: no word of the game's is written here).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { TALK, TALK_2, messagePages, messageParts, talks, talksTwice } from "../glyphs.ts";
import { fed, madeRam, madeRom, open, put32, record, testStore } from "./made.ts";

test("a message is read one part at a time, as the game shows it, and a mark the game leaves blank is not printed", () => {
  const rom = madeRom();
  assert.equal(talks(rom), true);
  assert.deepEqual([messageParts(rom, 20), messageParts(rom, 6), messageParts(rom, 99)], [3, 1, 0]);
  assert.deepEqual(messagePages(rom, 20), ["FIRST TIME OF ASKING", "A SECOND PAGE"], "the first hearing: nothing of the later ones");
  assert.deepEqual(messagePages(rom, 20, 0), messagePages(rom, 20));
  assert.deepEqual(messagePages(rom, 20, 1), ["SECOND TIME"]);
  assert.deepEqual(messagePages(rom, 20, 2), ["THIRD TIME", "AND ITS END"]);
  assert.deepEqual(messagePages(rom, 20, 9), ["THIRD TIME", "AND ITS END"], "past the last part the game shows the last again");
  assert.deepEqual(messagePages(rom, 21), ["A PAGE", "WITH A MARK INSIDE"]);
  assert.equal(messagePages(rom, 20, -1), null);
  assert.equal(messagePages(rom, 20, 1.5), null);
});

const heardIn = (events: HookEvent[]) => events.filter((e) => e.kind === "ecco2_heard").map((e) => [e.fields.n, e.fields.part]);

test("the watcher says which part the game is about to show, from the game's own count of hearings", () => {
  const ram = madeRam();
  const f = fed(madeRom(), ram, "tides-a");
  f.frame();
  const talk = (n: number) => {
    const before = f.events.length;
    f.machine.cpu.r[3] = n;
    f.machine.cpu.r[11] = 0;
    f.hooks.get(TALK)!(f.machine);
    return heardIn(f.events.slice(before));
  };
  assert.deepEqual(talk(20), [["20", "0"]], "never heard: the first part");
  // The game's table of messages heard (16 pairs at $FFD448: number, times): 20 heard once, then five times.
  ram.set([7, 3, 20, 1], 0xd448 + 4);
  assert.deepEqual(talk(20), [["20", "1"]]);
  ram[0xd448 + 7] = 5;
  assert.deepEqual(talk(20), [["20", "2"]], "more hearings than parts: the last part");
  // A message with one part is that part however often it was heard.
  assert.deepEqual(talk(7), [["7", "0"]]);
  // Only the first pair that names the message counts, as in the game's own search.
  ram.set([20, 0], 0xd448);
  assert.deepEqual(talk(20), [["20", "0"]]);
});

test("the second talk routine is listened to as well, with the speaker the game names; without it only the first is", () => {
  const ram = madeRam();
  const f = fed(madeRom(), ram, "tides-a");
  assert.deepEqual([...f.hooks.keys()], [TALK, TALK_2]);
  f.frame();
  const said = () => {
    const before = f.events.length;
    f.machine.cpu.r[3] = 0x500 | 20;
    // This routine keeps no speaker in a register: whatever is there is not one.
    f.machine.cpu.r[11] = 0x1234;
    f.hooks.get(TALK_2)!(f.machine);
    return f.events.slice(before).map((e) => [e.kind, e.fields.n, e.fields.part, e.fields.at]);
  };
  put32(ram, 0xa9e0, 0xffff0000 | record(ram, 2, 0xd9000, 0x2c, 1, 224, 104));
  assert.deepEqual(said(), [["ecco2_heard", "20", "0", "224,104"]]);
  // Its hearings are counted in the same table; a speaker that is no record is Ecco's own place.
  ram.set([20, 1], 0xd448);
  put32(ram, 0xa9e0, 0);
  assert.deepEqual(said(), [["ecco2_heard", "20", "1", "300,40"]]);
  const other = madeRom();
  other[0xbc26c + 3] = 0;
  assert.deepEqual([talks(other), talksTwice(other)], [true, false]);
  assert.deepEqual([...fed(other, madeRam()).hooks.keys()], [TALK]);
});

test("the Clues list holds each part that was shown, once, newest first, and nothing that was not", async () => {
  const page = await open(testStore());
  const list: HookEvent = { frame: 0, kind: "ecco2_glyphs", fields: { key: "L", count: "0", tag: "tides-a" }, data: new Uint8Array(0) };
  const heard = (n: number, part: number): HookEvent => ({
    frame: 0,
    kind: "ecco2_heard",
    fields: { key: "L", n: String(n), part: String(part), at: "10,10" },
    data: new Uint8Array(0),
  });
  const pages = () => page.views().guide.clues.map((c) => c.pages);
  page.take(1, madeRam(), [list]);
  page.take(2, null, [heard(20, 0)]);
  assert.deepEqual(pages(), [["FIRST TIME OF ASKING", "A SECOND PAGE"]]);
  page.take(3, null, [heard(20, 1)]);
  assert.deepEqual(pages(), [["SECOND TIME"], ["FIRST TIME OF ASKING", "A SECOND PAGE"]]);
  page.take(4, null, [heard(20, 0)]);
  assert.deepEqual(pages(), [["FIRST TIME OF ASKING", "A SECOND PAGE"], ["SECOND TIME"]]);
  // An event with no part (an earlier version's) is the first part.
  page.take(5, null, [{ frame: 0, kind: "ecco2_heard", fields: { key: "L", n: "21", at: "1,1" }, data: new Uint8Array(0) }]);
  assert.deepEqual(pages()[0], ["A PAGE", "WITH A MARK INSIDE"]);
});

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

test("the cartridge's own messages: one part a hearing, plain capitals, no mark printed", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.equal(talks(rom), true);
  let messages = 0;
  const withParts: string[] = [];
  for (let n = 0; n < 0x78; n++) {
    const parts = messageParts(rom, n);
    if (!parts) continue;
    messages++;
    let total = 0;
    for (let p = 0; p < parts; p++) {
      const pages = messagePages(rom, n, p);
      assert.ok(pages && pages.length > 0, `message ${n} part ${p} reads`);
      for (const page of pages!) assert.match(page, /^[A-Z .,!?':-]+$/, `message ${n} part ${p}`);
      total += pages!.length;
    }
    if (parts > 1) withParts.push(`${n}: ${parts} parts, ${messagePages(rom, n)!.length} page(s) at the first hearing, ${total} in all`);
  }
  t.diagnostic(`${messages} messages with text; with more than one part: ${withParts.join("; ")}`);
  // The two messages with parts: the first hearing shows 3 pages of 7 and 1 of 12.
  assert.deepEqual(
    [messageParts(rom, 68), messagePages(rom, 68)!.length, messageParts(rom, 91), messagePages(rom, 91)!.length],
    [4, 3, 10, 1],
  );
  assert.equal(withParts.length, 2);
});
