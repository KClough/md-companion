// The Page panel's layout, by numbers: on every screen the sheet and the three slots are whole,
// apart from one another and big enough to tap; words come after and give way first.

import assert from "node:assert/strict";
import { test } from "node:test";
import { allHints } from "../companion/hints.ts";
import { type Box, type PageLayout, pageLayout, slotWords, wrapFont } from "../companion/pagepanels.ts";

const inside = (box: Box, width: number, height: number): boolean =>
  box.x >= 0 && box.y >= 0 && box.w > 0 && box.h > 0 && box.x + box.w <= width + 0.01 && box.y + box.h <= height + 0.01;
const apart = (a: Box, b: Box): boolean =>
  a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;
const parts = (at: PageLayout): Box[] =>
  [at.sheet, ...at.slots, at.health, at.toggle, at.hint, at.heading, ...at.lines].filter((box): box is Box => box !== null);

function whole(at: PageLayout, width: number, height: number, what: string): void {
  const all = parts(at);
  for (const box of all) assert.ok(inside(box, width, height), `${what}: ${JSON.stringify(box)} is cut`);
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) assert.ok(apart(all[i], all[j]), `${what}: parts ${i} and ${j} overlap`);
  // The sheet keeps its shape.
  assert.ok(Math.abs(at.sheet.w / at.sheet.h - 856 / 984) < 0.01, `${what}: the sheet's shape ${at.sheet.w} by ${at.sheet.h}`);
}

// The screens the panels are shown on: width, height and the page's unit in pixels.
const SCREENS: [string, number, number, number][] = [
  ["the Duo's lower screen", 1280, 857, 8.13],
  ["a PC column, narrow", 480, 924, 6],
  ["a PC column, wider", 640, 1224, 6],
  ["the pop-up at the Duo's unit", 1240, 977, 8.13],
  ["a wide pop-up", 1000, 484, 6],
  ["one wide screen's side panel", 560, 1000, 8.13],
  ["a low wide strip", 1280, 420, 8.13],
];

test("on every screen the sheet and the three slots are whole and the slots can be tapped", () => {
  for (const [what, width, height, unit] of SCREENS) {
    const at = pageLayout({ width, height, mm: unit });
    whole(at, width, height, what);
    for (const slot of at.slots) assert.ok(slot.h >= 12 * unit - 0.01 || height < 60 * unit, `${what}: a slot ${slot.h} high`);
    assert.ok(at.sheet.h >= height * 0.55, `${what}: the sheet is ${at.sheet.h} of ${height} high`);
  }
  // The Duo: the sheet takes the whole height, the slots stand beside it with the bar and the words.
  const duo = pageLayout({ width: 1280, height: 857, mm: 8.13 });
  assert.equal(duo.mode, "beside");
  assert.deepEqual([duo.sheet.w, Math.round(duo.sheet.h)], [731, 841]);
  assert.ok(duo.health && duo.heading && duo.lines.length === 4, "room for the bar, the heading and four lines");
  // A narrow column: the slots in a row under the sheet.
  const column = pageLayout({ width: 480, height: 924, mm: 6 });
  assert.equal(column.mode, "stacked");
  assert.ok(column.slots[0].y === column.slots[2].y && column.slots[0].y >= column.sheet.y + column.sheet.h);
});

test("any screen at all: nothing is cut and nothing overlaps", () => {
  for (const unit of [3.78, 6, 8.13, 10])
    for (let width = 240; width <= 2000; width += 55)
      for (let height = 240; height <= 1400; height += 45) {
        const at = pageLayout({ width, height, mm: unit });
        whole(at, width, height, `${width} by ${height} at ${unit}`);
        assert.ok(at.slots[0].h >= Math.min(12 * unit, height * 0.2), `${width} by ${height} at ${unit}: slots ${at.slots[0].h} high`);
      }
});

test("words give way first, then the letters' size", () => {
  // Room in plenty: the whole name. Less: the short one at the same size. Less still: smaller letters, never under twelve pixels.
  assert.deepEqual(slotWords("Super-hero fist", 400, 40), { text: "Super-hero fist", font: 40 });
  assert.deepEqual(slotWords("Super-hero fist", 200, 40), { text: "Fist", font: 40 });
  const tight = slotWords("Dynamite", 150, 40);
  assert.equal(tight.text, "Dynamite");
  assert.ok(tight.font < 40 && tight.font >= 3.7 * 8, `letters ${tight.font}`);
  assert.equal(slotWords("Dynamite", 40, 40).font, 12);
  for (const name of ["Dynamite", "Super-hero fist", "Iced tea", "Knife", "Grenade", "Mystery item", "Item", "Empty"]) {
    // On the Duo and in the narrowest PC column the name, whole or short, fits its slot at a readable size.
    for (const [width, height, unit] of [
      [1280, 857, 8.13],
      [480, 924, 6],
    ]) {
      const at = pageLayout({ width, height, mm: unit });
      const room = at.slots[0].w - at.font * (at.mode === "stacked" ? 1 : 3);
      const words = slotWords(name, room, at.font);
      assert.ok(words.text.length * 0.62 * words.font <= room + 0.01, `${name} in ${width}: ${JSON.stringify(words)} in ${room}`);
      assert.ok(words.font >= 3.7 * unit - 0.01);
    }
  }
});

test("with the hints' switch and an open hint the sheet and the three slots are still whole", () => {
  for (const [what, width, height, unit] of SCREENS) {
    const shut = pageLayout({ width, height, mm: unit });
    const open = pageLayout({ width, height, mm: unit }, true);
    whole(open, width, height, `${what}, a hint`);
    assert.deepEqual([open.sheet, open.slots], [shut.sheet, shut.slots], `${what}: a hint moves neither the sheet nor the slots`);
    if (open.hint) assert.ok(open.toggle !== null && open.lines.length === 0, `${what}: the hint takes the lines' room`);
  }
  for (const unit of [3.78, 6, 8.13, 10])
    for (let width = 240; width <= 2000; width += 85)
      for (let height = 240; height <= 1400; height += 65)
        whole(pageLayout({ width, height, mm: unit }, true), width, height, `${width} by ${height} at ${unit}, a hint`);
  // The Duo: a switch to tap, and a hint box that holds the longest hint's words at a readable size.
  const duo = pageLayout({ width: 1280, height: 857, mm: 8.13 }, true);
  assert.ok(duo.toggle && duo.toggle.h >= 97 && duo.hint && duo.hint.h >= 97 * 2, JSON.stringify([duo.toggle, duo.hint]));
  for (const hint of allHints()) {
    const font = wrapFont([hint.nudge, hint.answer], duo.hint.w - duo.font * 1.3, duo.hint.h - duo.font * 1.2, duo.font, 8.13);
    const perLine = Math.floor((duo.hint.w - duo.font * 1.3) / (0.62 * font));
    const rows = Math.ceil(hint.nudge.length / perLine) + Math.ceil(hint.answer.length / perLine);
    assert.ok(font >= 3.7 * 8.13 && rows * font * 1.25 <= duo.hint.h - duo.font * 1.2, `"${hint.nudge}": ${rows} rows at ${font}`);
  }
});

test("hints are short: no filler, two sentences at most", () => {
  for (const hint of allHints()) {
    for (const words of [hint.nudge, hint.answer]) {
      assert.ok(words.split(/[.!?]\s/).length <= 2, words);
      assert.doesNotMatch(words, /try to|well done|great|maybe|perhaps|\b[ABCXYZ]\b/, words);
    }
    assert.ok(hint.nudge.length <= 45 && hint.answer.length <= 80, `${hint.nudge} / ${hint.answer}`);
  }
});
