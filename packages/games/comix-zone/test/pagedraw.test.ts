// This file holds spoilers: it starts from the written route's saved moments.
//
// The Page panel as the page draws it, with a stand-in for the browser's elements: the sheet, the
// hero's dot, the words beside it and the three slots, and a tapped slot pressing its button on
// the running game. The panel's picture here is made up (one plain colour), not the game's.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { type ArtMapPicture, decodeArtMap, encodeArtMap } from "../../shared/artmap.ts";
import { pageLayout, pageName, pagePanels, waysOn } from "../companion/pagepanels.ts";
import { drawPage, MARGIN, regionOf } from "../companion/pagepicture.ts";
import { artKey } from "../companion/pagetracker.ts";
import { itemSlots } from "../memory.ts";
import { PANEL_ART_EVENT } from "../pageart.ts";
import { readPage } from "../pages.ts";
import { copies, power } from "./copies.ts";
import { journey } from "./journey.ts";
import { Part, standIn } from "./standin.ts";

/** A made-up picture of a panel: every cell one plain red. */
function plainRed(cellsX: number, cellsY: number): ArtMapPicture {
  const cram = new Uint16Array(64);
  cram[1] = 0x00e;
  const tiles = new Uint8Array(2 * 64);
  tiles.fill(1, 64);
  return {
    key: "made-up",
    width: cellsX * 8,
    height: cellsY * 8,
    cellsX,
    cellsY,
    cram,
    tiles,
    tileCount: 2,
    grid: new Uint16Array(cellsX * cellsY).fill(1),
    shadowHighlight: false,
  };
}

const settle = () => new Promise<void>((done) => setTimeout(done, 0));
// The room a panel has on the Duo's lower screen, under the row that names it.
const SIZE = { width: 1280, height: 857, mm: 8.13 };

test("the page's name and the ways on, in words", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  assert.deepEqual([0, 1, 2, 5].map(pageName), ["Episode 1, page 1", "Episode 1, page 2", "Episode 2, page 1", "Episode 3, page 2"]);
  const first = readPage(found[0].rom, 0);
  assert.ok(first);
  assert.deepEqual(
    [0, 1, 2, 6].map((panel) => waysOn(first, panel)),
    ["Way on: right", "Split: right or down", "Way on: down", "Page ends: right"],
  );
});

test("the Page panel draws the sheet, the hero and the slots, and a tapped slot uses the item", async (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  standIn(t);
  for (const copy of found) {
    const { states } = journey(copy);
    const state = states.get("2");
    assert.ok(state, `${copy.name}: the route reached the end of step 2`);
    const machine = power(copy);
    const kept = new Map<string, Uint8Array>();
    const store: PanelStore = {
      get: async (key) => kept.get(key) ?? null,
      set: async (key, bytes) => void kept.set(key, bytes),
      keys: async (prefix) => [...kept.keys()].filter((key) => key.startsWith(prefix)).sort(),
    };
    assert.ok(pagePanels.observe);
    // Each session starts at its own moment, as two sittings do.
    const companion = await pagePanels.observe({ rom: copy.rom, store, now: () => 1_000_000 * (found.indexOf(copy) + 1) });
    const panel = pagePanels.panels[0];
    assert.deepEqual(
      pagePanels.panels.map((p) => p.title),
      ["Page", "Moves", "Health"],
    );
    const asked: unknown[] = [];
    let redraws = 0;
    const tools: PanelTools = { store, act: (action) => asked.push(action), redraw: () => redraws++, show: () => {} };
    const root = new Part("div");
    const draw = () => panel.draw(root as unknown as HTMLElement, companion.views(), SIZE, tools);

    // Before a game is under way: one line, no sheet.
    companion.take(machine.frame, machine.ram, []);
    draw();
    assert.match(root.textContent, /Start a game to see the comic page/, copy.name);
    assert.equal(root.querySelector("canvas"), null);

    // In the first panel with the three slots full; the made-up picture arrives as the watcher would send it.
    machine.restore(decodeState(state) as ReturnType<Genesis["snapshot"]>);
    const layout = readPage(copy.rom, 0);
    assert.ok(layout);
    const frame = layout.panels[0];
    const art: HookEvent = {
      frame: machine.frame,
      kind: PANEL_ART_EVENT,
      fields: { page: "0", panel: "0" },
      data: encodeArtMap(plainRed((frame.right - frame.left) >> 3, (frame.bottom - frame.top) >> 3)),
    };
    companion.take(machine.frame, machine.ram, [art]);
    assert.deepEqual(companion.views().page.art, {}, `${copy.name}: not announced before it is kept`);
    await settle();
    assert.deepEqual([...kept.keys()], [artKey(0, 0)]);
    const views = companion.views();
    assert.deepEqual([views.page.index, views.page.here, views.page.trail, Object.keys(views.page.art)], [0, 0, [0], ["0"]], copy.name);
    assert.deepEqual(JSON.parse(JSON.stringify(views)), views, `${copy.name}: the views can be sent from page to page`);

    draw();
    const canvas = root.querySelector("canvas");
    const sheet = root.querySelector(".sheet");
    const me = root.querySelector(".me");
    assert.ok(canvas && sheet && me, `${copy.name}: the sheet and the dot`);
    const px = (part: Part) => ["left", "top", "width", "height"].map((side) => Number.parseInt(part.style[side], 10));
    const at = pageLayout(SIZE);
    // The sheet where the layout puts it, whole, and the three slots whole beside it.
    assert.deepEqual(
      px(sheet),
      [Math.round(at.sheet.x), Math.round(at.sheet.y), Math.floor(at.sheet.w), Math.floor(at.sheet.h)],
      copy.name,
    );
    const slots = root.all(".slot");
    assert.equal(slots.length, 3);
    for (const slot of slots) {
      const [left, top, width, height] = px(slot);
      assert.ok(
        left >= at.sheet.x + at.sheet.w && left + width <= SIZE.width && top >= 0 && top + height <= SIZE.height,
        `${copy.name}: a slot at ${px(slot)}`,
      );
      assert.ok(height >= 97, `${copy.name}: a slot ${height} high can be tapped`);
    }
    assert.deepEqual([canvas.width, canvas.height], [layout.width + MARGIN * 2, layout.height + MARGIN * 2]);
    // The first drawing is the whole sheet, the picture still being fetched.
    assert.deepEqual(
      canvas.drawn.map((d) => [d.x, d.y, d.width, d.height]),
      [[0, 0, canvas.width, canvas.height]],
    );
    const sheetNow = new Uint8ClampedArray(canvas.drawn[0].data);
    const lay = (d: (typeof canvas.drawn)[number]) => {
      for (let y = 0; y < d.height; y++)
        sheetNow.set(d.data.subarray(y * d.width * 4, (y + 1) * d.width * 4), ((d.y + y) * canvas.width + d.x) * 4);
    };
    const inFirst = ((MARGIN + frame.top + 40) * canvas.width + MARGIN + frame.left + 40) * 4;
    assert.notDeepEqual([...sheetNow.subarray(inFirst, inFirst + 3)], [255, 0, 0]);
    // The picture comes from storage a moment later; the panel asks to be drawn again and draws that frame only.
    await settle();
    assert.equal(redraws, 1, `${copy.name}: one redraw when the picture is ready`);
    draw();
    const first = regionOf(layout, 0);
    assert.ok(first);
    assert.deepEqual(
      canvas.drawn.slice(1).map((d) => [d.x, d.y, d.width, d.height]),
      [[first.x, first.y, first.width, first.height]],
      `${copy.name}: only the first frame's part of the sheet`,
    );
    lay(canvas.drawn[1]);
    const red = [...sheetNow.subarray(inFirst, inFirst + 3)];
    assert.ok(red[0] > 200 && red[1] < 40 && red[2] < 40, `${copy.name}: the made-up red is on the sheet: ${red}`);
    // Nothing new: nothing drawn again, nothing fetched again.
    draw();
    await settle();
    assert.deepEqual([canvas.drawn.length, redraws], [2, 1]);

    // The hero's dot is inside the first panel, and the things on the floor are marks over the sheet:
    // when one moves, the sheet is not drawn again.
    const left = Number.parseFloat(me.style.left);
    const top = Number.parseFloat(me.style.top);
    assert.equal(me.hidden, false);
    assert.ok(
      left > ((MARGIN + frame.left) / canvas.width) * 100 && left < ((MARGIN + frame.right) / canvas.width) * 100,
      `${copy.name}: dot ${left}% across`,
    );
    assert.ok(
      top > ((MARGIN + frame.top) / canvas.height) * 100 && top < ((MARGIN + frame.bottom) / canvas.height) * 100,
      `${copy.name}: dot ${top}% down`,
    );
    const marks = root.all(".it");
    assert.deepEqual(
      marks.map((mark) => mark.hidden),
      [true, true, true],
      `${copy.name}: nothing lies on the floor after step 2`,
    );
    const seen = companion.views();
    const thrown = (x: number) =>
      panel.draw(root as unknown as HTMLElement, { ...seen, page: { ...seen.page, floor: [{ x, y: 176 }] } }, SIZE, tools);
    thrown(100);
    const markWas = marks[0].style.left;
    thrown(140);
    assert.deepEqual([marks[0].hidden, marks[1].hidden], [false, true]);
    assert.notEqual(marks[0].style.left, markWas, "the mark moves");
    assert.equal(canvas.drawn.length, 2, `${copy.name}: a moving item draws nothing on the sheet`);

    // A made-up moment: the hero steps into the second frame. Two frames' parts are drawn, and the
    // sheet is then pixel for pixel what a whole drawing gives.
    const stepped = { ...seen, page: { ...seen.page, here: 1, trail: [0, 1] } };
    panel.draw(root as unknown as HTMLElement, stepped, SIZE, tools);
    const parts = canvas.drawn.slice(2);
    assert.deepEqual(
      parts.map((d) => [d.x, d.y]),
      [0, 1].map((index) => [regionOf(layout, index)?.x, regionOf(layout, index)?.y]),
      `${copy.name}: the frame left and the frame entered`,
    );
    assert.ok(
      parts.reduce((sum, d) => sum + d.width * d.height, 0) < (canvas.width * canvas.height) / 4,
      `${copy.name}: a small part of the sheet`,
    );
    parts.forEach(lay);
    const madeUpRed = decodeArtMap(art.data);
    assert.ok(madeUpRed);
    const wholeAgain = drawPage({ page: layout, here: 1, seen: [0, 1], hero: null, floor: [], art: new Map([[0, madeUpRed]]) });
    assert.ok(
      Buffer.from(sheetNow.buffer).equals(Buffer.from(wholeAgain.rgba.buffer)),
      `${copy.name}: parts drawn one by one make the whole sheet`,
    );
    draw();
    assert.equal(canvas.drawn.length, 6, `${copy.name}: and back: two parts again`);

    // The words: where he is, his health, and the three things he carries, each on its line.
    const text = (selector: string) =>
      root
        .all(selector)
        .filter((part) => !part.hidden)
        .map((part) => part.textContent);
    assert.deepEqual(text(".head"), ["Episode 1, page 1"], copy.name);
    assert.deepEqual(text(".ln"), ["Way on: right", "Continues: 0", "Items: stand still"], copy.name);
    // Every line of words fits its box at the letters' usual size, by the width the layout reckons with.
    for (const line of root.all(".ln").filter((part) => !part.hidden)) {
      assert.equal(Number.parseFloat(line.style.fontSize), at.font, `${copy.name}: "${line.textContent}"`);
      assert.ok(
        line.textContent.length * 0.62 * at.font <= Number.parseInt(line.style.width, 10),
        `${copy.name}: "${line.textContent}" fits`,
      );
    }
    const head = root.querySelector(".head");
    assert.ok(
      head && Number.parseFloat(head.style.fontSize) >= at.font * 0.9,
      `${copy.name}: the heading's letters ${head?.style.fontSize}`,
    );
    assert.deepEqual(text(".hp"), ["100%"], copy.name);
    assert.deepEqual(
      slots.map((slot) => [slot.textContent, slot.disabled]),
      [
        ["X | Iced tea", false],
        ["Y | Knife", false],
        ["Z | Dynamite", false],
      ],
      copy.name,
    );
    for (const line of root.all(".ln").filter((part) => !part.hidden)) {
      const [x, y, width, height] = px(line);
      assert.ok(
        x >= at.sheet.x + at.sheet.w && x + width <= SIZE.width && y + height <= SIZE.height,
        `${copy.name}: a line of words at ${px(line)}`,
      );
    }

    // A tap on the left slot: the companion holds X for a moment, and the game uses the item.
    slots[0].click();
    assert.deepEqual(asked, [{ use: 0 }]);
    assert.ok(companion.act && companion.pad);
    const before = itemSlots(machine.ram);
    assert.ok(
      before.every((kind) => kind !== 0),
      `${copy.name}: three full slots`,
    );
    assert.equal(companion.pad(machine.ram, { buttons: 0, any: false }), 0, "nothing is pressed until a slot is tapped");
    companion.act(asked[0]);
    const pressed: number[] = [];
    for (let f = 0; f < 90; f++) {
      const mask = companion.pad(machine.ram, { buttons: 0, any: false });
      if (mask) pressed.push(mask);
      machine.setButtons(0, mask);
      machine.runFrame();
    }
    assert.deepEqual([...new Set(pressed)], [buttonMask("X")], `${copy.name}: only X`);
    assert.ok(pressed.length >= 2 && pressed.length <= 10, `${copy.name}: a short press, ${pressed.length} frames`);
    assert.deepEqual(
      itemSlots(machine.ram).map((kind, slot) => kind === 0 && before[slot] !== 0),
      [true, false, false],
      `${copy.name}: the left slot's item was used`,
    );
    // The panel follows: the left slot is empty and cannot be tapped.
    companion.take(machine.frame, machine.ram, []);
    draw();
    const after = root.all(".slot");
    assert.deepEqual(
      after.map((slot) => slot.disabled),
      [true, false, false],
      copy.name,
    );
    after[0].click();
    assert.equal(asked.length, 1, "an empty slot asks for nothing");
    // Anything else asked of the companion presses nothing.
    companion.act({ use: 7 });
    companion.act(null);
    assert.equal(companion.pad(machine.ram, { buttons: 0, any: false }), 0);
  }
});
