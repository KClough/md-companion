// Warriors of the Eternal Sun's map, notes, journal and pins, in the running game: buttons from
// power-on, the game's own watchers and the panel's own logic. Needs a ROM in the library.

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { u16 } from "../../shared/bytes.ts";
import {
  allSilverRooms,
  firstLook,
  kingAndLaboratory,
  loadGame1,
  newPartyOverGame1,
  saveGame1,
  secondLook,
  titleLoadGame2,
  toHall,
  toSilverRooms,
  toValley,
} from "../bot/castle.ts";
import type { Book, SheetView } from "../companion.ts";
import { FLOORS, choices } from "../guide.ts";
import { cellOf, groundOf, placeKey, sideOf, whereIs, wholeFloor } from "../places.ts";
import type { OnFloor } from "../places.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "no ROM found";
afterEach(() => {
  choices.map = "explored";
  choices.notes = "off";
});

const walked = (sheet: SheetView | null) =>
  (sheet?.squares ?? [])
    .filter((q) => q.how === "walked")
    .map((q) => `${q.x + sheet!.left},${q.y + sheet!.top}`)
    .sort();
/** The party's own column, row and facing on the floor. */
const partyAt = ({ sheet }: Book) => sheet?.party && [sheet.party.x + sheet.left, sheet.party.y + sheet.top, sheet.party.facing];
const texts = (book: Book) => book.journal.map((j) => j.text);
const bytesOf = (p: ArrayBufferView) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
/** What must not change when only the choice of what to look at does. */
const history = (book: Book) =>
  JSON.stringify([walked(book.sheet), book.sheet?.walked, book.journal, book.goals, book.sheet?.pins, book.places]);

test("the first floor: a square opens for a step, never for a turn or a wall; its walls are the game's own", { skip }, () => {
  const live = new Live();
  assert.equal(live.look().on, false, "nothing before a game is under way");
  live.play(toHall);
  assert.equal(live.look().sheet?.title, "The castle");
  live.play(toSilverRooms);
  let book = live.look();
  assert.equal(book.sheet?.title, "Silver rooms");
  assert.deepEqual(walked(book.sheet), ["10,7"]);
  assert.deepEqual(partyAt(book), [10, 7, 0]);
  assert.deepEqual(
    book.sheet?.ways.map(([x, y]) => [x + book.sheet!.left, y + book.sheet!.top]),
    [[10, 8]],
    "the stairs the party came by",
  );
  assert.deepEqual(texts(book), ["Entered the Silver rooms."]);

  // Turn all round, then walk into the wall on the east.
  for (let i = 0; i < 4; i++)
    live.play([
      [8, "Right"],
      [40, ""],
    ]);
  live.play([
    [8, "Right"],
    [40, ""],
    [10, "Up"],
    [45, ""],
  ]);
  assert.deepEqual(partyAt(live.look()), [10, 7, 1]);
  live.play([
    [8, "Left"],
    [40, ""],
  ]);
  assert.deepEqual(walked(live.look().sheet), ["10,7"]);

  live.play(allSilverRooms);
  book = live.look();
  const ram = live.machine.ram;
  const at = whereIs(ram) as OnFloor;
  const whole = wholeFloor(ram, at);
  assert.equal(book.sheet?.walked, 14);
  assert.deepEqual(walked(book.sheet), [...whole.keys()].map((c) => `${c % 16},${Math.floor(c / 16)}`).sort(), "every square there is");
  for (const q of book.sheet!.squares) {
    // The way out is a door beside the first square; the game draws it as one too.
    assert.equal(q.sides, whole.get((q.y + book.sheet!.top) * 16 + q.x + book.sheet!.left), `sides of ${q.x},${q.y}`);
  }
  // North is up: the landmark behind the west door of the bottom row.
  choices.notes = "seen";
  assert.ok(live.look().notes.some((n) => n.x === 12 && n.y === 8 && /privy/.test(n.text) && n.walked));
});

test("the full layout and the guide notes record nothing", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  live.play(toSilverRooms);
  const before = history(live.look());
  const ram = live.machine.ram.slice();
  choices.map = "full";
  let book = live.look();
  assert.equal(book.sheet?.full, true);
  assert.equal(book.sheet?.squares.length, 14, "only this floor's rooms, not the seven others on the same sheet");
  assert.equal(book.sheet?.squares.filter((q) => q.how === "walked").length, 1);
  assert.equal(history(book), before);
  for (const [level, notes, hint] of [
    ["off", 0, false],
    ["seen", 1, false],
    ["hints", 1, true],
    ["full", 4, false],
  ] as const) {
    choices.notes = level;
    book = live.look();
    assert.equal(book.notes.length, notes, level);
    assert.equal(book.hint !== "", hint, level);
    assert.equal(history(book), before, level);
  }
  choices.map = "explored";
  choices.notes = "off";
  live.play([[60, ""]]);
  book = live.look();
  assert.equal(history(book), before);
  assert.equal(book.sheet?.squares.filter((q) => q.how === "layout").length, 0);
  assert.deepEqual(ram.subarray(0x912c, 0x9384), live.machine.ram.subarray(0x912c, 0x9384));
  // In the castle the full layout is the ground inside its walls.
  live.play([
    [8, "Right"],
    [40, ""],
    [8, "Right"],
    [40, ""],
    [10, "Up"],
    [250, ""],
  ]);
  choices.map = "full";
  book = live.look();
  assert.equal(book.sheet?.title, "The castle");
  assert.equal(book.sheet?.squares.length, 26 * 22);
  assert.equal(walked(book.sheet).length, book.sheet?.walked);
});

test("each saved game keeps its own map, journal and pins, and an earlier one goes back", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  live.play(toSilverRooms);
  live.play(firstLook);
  live.logic.act!({ pin: { place: "24", x: 11, y: 5, text: "Smells nice" } });
  live.play(saveGame1);
  live.logic.act!({ look: "24" });
  let book = live.look();
  const first = history(book);
  assert.equal(book.sheet?.walked, 4);
  assert.deepEqual(book.sheet?.pins, [{ x: 11 - book.sheet!.left, y: 5 - book.sheet!.top, text: "Smells nice" }]);

  live.play(secondLook.slice(0, -12));
  live.logic.act!({ pin: { place: "24", x: 12, y: 8, text: "Danger" } });
  live.play(secondLook.slice(-12));
  live.logic.act!({ look: "24" });
  book = live.look();
  const second = history(book);
  assert.equal(book.sheet?.pins.length, 2);
  assert.ok(book.sheet!.walked > 4);

  live.play(loadGame1);
  live.logic.act!({ look: "24" });
  assert.equal(history(live.look()), first, "game 1 goes back in all three");

  live.power();
  assert.equal(live.look().on, false, "the title shows no old game as if it were now");
  live.play(titleLoadGame2);
  live.logic.act!({ look: "24" });
  book = live.look();
  assert.equal(history(book), second, "game 2 after the power was off");
  assert.equal(book.partial, false);

  // The same names on the same spot, saved over game 1: not the same game.
  live.power();
  live.play(newPartyOverGame1.slice(0, 9));
  assert.equal(live.look().sheet?.walked, 1);
  assert.deepEqual([live.look().journal, live.look().goals, live.look().places.length], [[], [], 1]);
  live.play(newPartyOverGame1.slice(9));
  live.logic.act!({ look: "24" });
  assert.deepEqual(walked(live.look().sheet), ["10,6", "10,7"]);
  assert.deepEqual(live.look().sheet?.pins, []);
});

test("the king, a hidden way, things picked up, stairs and the gate: each once in the journal", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  assert.deepEqual(live.look().goals, [], "no goal before the king has spoken");
  live.play(kingAndLaboratory);
  live.logic.act!({ look: "18" });
  let book = live.look();
  const lab = book.sheet!;
  assert.equal(lab.title, "Magic laboratory");
  const side = (x: number, y: number, d: number) => lab.squares.find((q) => q.x + lab.left === x && q.y + lab.top === y)?.sides?.[d];
  assert.deepEqual([side(2, 1, 0), side(2, 0, 2)], ["h", "h"], "the wall walked through, from both sides");
  assert.equal(texts(book).length, 5);
  assert.match(texts(book)[0], /king/);
  assert.match(texts(book)[1], /magic shop/);
  assert.equal(texts(book)[2], "Entered the Magic laboratory.");
  assert.match(texts(book)[3], /^Picked up: \w/);
  assert.match(texts(book)[4], /^Picked up: \w/);
  assert.notEqual(texts(book)[3], texts(book)[4]);
  live.logic.act!({ look: null });
  book = live.look();
  assert.deepEqual(book.sheet?.ways, [[book.sheet!.party!.x, book.sheet!.party!.y]], "the stairs down are marked in the castle too");
  live.play(toValley);
  book = live.look();
  assert.equal(book.here, "land");
  assert.equal(book.sheet?.title, "The valley");
  assert.equal(texts(book).at(-1), "Went out into the valley.");
  assert.equal(texts(book).filter((t) => /magic shop/.test(t)).length, 1, "the shop was entered twice");
  assert.deepEqual(
    book.goals.map((g) => g.done),
    [true, false, false],
  );
  choices.map = "full";
  const sheet = live.look().sheet!;
  assert.deepEqual([sheet.full, sheet.checked], [false, false], "the valley's layout is not offered");
  assert.equal(sheet.squares.length, walked(sheet).length);
});

test("a saved state and a rewind bring the record back to their moment", { skip }, () => {
  const live = new Live();
  live.play(toHall);
  live.play(toSilverRooms);
  live.play(allSilverRooms.slice(0, 4));
  const early = live.save();
  const then = history(live.look());
  live.play(allSilverRooms.slice(4, 30));
  const late = live.save();
  const now = history(live.look());
  assert.notEqual(now, then);
  live.restore(early);
  live.play([[2, ""]]);
  assert.equal(live.look().on, false, "nothing is shown until the moment is found");
  live.play([[40, ""]]);
  assert.equal(history(live.look()), then);
  live.restore(late);
  live.play([[40, ""]]);
  assert.equal(history(live.look()), now);
  // The page opened again on a saved state, as after a restart.
  live.power();
  live.restore(early);
  live.play([[40, ""]]);
  assert.equal(history(live.look()), then);
});

test("the ground is the game's own, and work RAM and the picture are the same with the panel or without it", { skip }, () => {
  const live = new Live({ render: true });
  const plain = new Genesis(live.rom, { render: true, sound: false });
  let frame = 0;
  let squares = 0;
  for (const [n, b] of [...toHall, ...toSilverRooms, ...allSilverRooms.slice(0, 12)]) {
    for (let i = 0; i < n; i++) {
      live.press(1, b);
      // The panel asked about everything at once, as with every setting changed while playing.
      choices.map = frame % 2 ? "full" : "explored";
      choices.notes = frame % 3 ? "full" : "off";
      if (frame % 5 === 0) live.look();
      plain.setButtons(0, b ? buttonMask(b) : 0);
      plain.runFrame();
      assert.ok(Buffer.compare(live.machine.ram, plain.ram) === 0, `work RAM, frame ${++frame}`);
      const [mine, theirs] = [live.machine.renderer!.pixels, plain.renderer!.pixels];
      assert.ok(Buffer.compare(bytesOf(mine), bytesOf(theirs)) === 0, `the picture, frame ${frame}`);
    }
    const at = whereIs(plain.ram);
    if (at?.kind !== "land") continue;
    // The game's own copy of the ground on screen, which it tests for walking, against the cartridge's land.
    const ground = groundOf(live.rom, at.x, at.y);
    for (let i = 0; i < 36; i++) {
      const x: number = at.x * 6 + (i % 6);
      const y: number = at.y * 6 + Math.floor(i / 6);
      assert.equal(ground[i], u16(plain.ram, 0x7000 + 2 * ((y & 31) * 64 + (x & 63))) & 0x8000 ? "#" : ".", `${x},${y}`);
    }
    squares++;
  }
  assert.ok(squares > 3);
});

test("every checked place has a name, notes on its own sheet and a hint", () => {
  assert.deepEqual(Object.keys(FLOORS).map(Number), [18, 19, 20, 21, 22, 23, 24, 25]);
  const names = Object.values(FLOORS).map((f) => f.name);
  assert.equal(new Set(names).size, names.length);
  for (const f of Object.values(FLOORS)) {
    assert.ok(f.hint && f.notes.length);
    assert.equal(new Set(f.notes.map((n) => `${n.x},${n.y}`)).size, f.notes.length);
    for (const n of f.notes) assert.ok(n.x >= f.paper[0] && n.x < f.paper[0] + 8 && n.y >= f.paper[1] && n.y < f.paper[1] + 8 && n.text);
  }
});

test("a door, a wall and a hidden way are told apart by the near face of the square beyond", () => {
  const ram = new Uint8Array(0x10000);
  const face = (cell: number, d: number, v: number) => (ram[0xe234 + 4 * cell + d] = v);
  // A sheet 3 by 3, standing in the middle: north a door, east a wall, south hidden, west open.
  face(1, 2, 7);
  face(5, 3, 4);
  face(7, 0, 8);
  assert.deepEqual(
    [0, 1, 2, 3].map((d) => sideOf(ram, 3, 3, 4, d)),
    ["d", "w", "h", "o"],
  );
  assert.equal(whereIs(ram), null);
  assert.equal(placeKey({ kind: "floor", floor: 20, w: 3, h: 3, x: 1, y: 1, facing: 0 }), "20");
  assert.equal(cellOf({ kind: "land", land: 1, x: 2, y: 3, px: 0, py: 0 }), 3 * 128 + 2);
});
