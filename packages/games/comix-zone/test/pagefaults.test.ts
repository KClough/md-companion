// This file holds spoilers: it follows the written route by button presses.
//
// Faults a player would meet on the Page panel: pictures taken when the page is not on show, a
// kept picture losing what it had, a trail that guesses after a load, and hidden items called lying.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { type ArtMapPicture, decodeArtMap, encodeArtMap } from "../../shared/artmap.ts";
import { Pilot } from "../bot/pilot.ts";
import { DEFEAT, follow } from "../bot/route.ts";
import { observer } from "../companion/observer.ts";
import { artKey, PageTracker } from "../companion/pagetracker.ts";
import { health, PAGE, PANEL } from "../memory.ts";
import { mergeArt, PANEL_ART_EVENT, pageArtWatch } from "../pageart.ts";
import { readPage, surelyVisited } from "../pages.ts";
import { copies, power } from "./copies.ts";
import { journey } from "./journey.ts";

/** A made-up picture: `drawn` cells in one plain colour, the rest not seen yet. */
function plain(cellsX: number, cellsY: number, colour: number, drawn: (cell: number) => boolean): ArtMapPicture {
  const cram = new Uint16Array(64);
  cram[1] = colour;
  const tiles = new Uint8Array(2 * 64);
  tiles.fill(1, 64);
  const grid = new Uint16Array(cellsX * cellsY);
  for (let i = 0; i < grid.length; i++) grid[i] = drawn(i) ? 1 : 0;
  return { key: "made-up", width: cellsX * 8, height: cellsY * 8, cellsX, cellsY, cram, tiles, tileCount: 2, grid, shadowHighlight: false };
}
/** The colour word of a picture's cell, or -1 where nothing is drawn. */
const colourAt = (picture: ArtMapPicture, cell: number): number =>
  picture.grid[cell] ? picture.cram[picture.tiles[picture.grid[cell] * 64]] : -1;
const settle = () => new Promise<void>((done) => setTimeout(done, 0));

test("no picture is taken after a defeat, at the title, or while the screen is dark", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    const events: { frame: number; picture: ArtMapPicture }[] = [];
    const watch = pageArtWatch(machine, {
      push(kind, _fields, data) {
        const picture = kind === PANEL_ART_EVENT && data ? decodeArtMap(Uint8Array.from(data)) : null;
        if (picture) events.push({ frame: machine.frame, picture });
      },
    });
    const pilot = new Pilot(machine);
    let defeatAt = 0;
    pilot.onFrame = () => {
      watch.afterFrame();
      if (!defeatAt && machine.frame > 1500 && health(machine.ram) <= 0) defeatAt = machine.frame;
    };
    assert.ok(
      follow(machine, DEFEAT, { pilot }).every((r) => r.ok),
      `${copy.name}: the route to a defeat`,
    );
    // On through the game's own end: the title and whatever it shows by itself.
    pilot.wait(3300);
    assert.ok(defeatAt > 0, `${copy.name}: the hero was defeated`);
    assert.ok(events.length >= 1, `${copy.name}: the first frame was pictured in play`);
    assert.deepEqual(
      events.filter((e) => e.frame > defeatAt).map((e) => e.frame),
      [],
      `${copy.name}: pictures after the defeat at ${defeatAt}`,
    );
    for (const e of events) {
      const lit = new Set([...e.picture.cram].filter((word) => word !== 0)).size;
      assert.ok(lit >= 8, `${copy.name}: the picture sent at ${e.frame} is dark (${lit} colours)`);
    }
  }
});

test("a kept picture only gains cells: a new small one is laid over it", async () => {
  // The new pictures nearly agree with the kept one (a shade apart): pictures that do not are never joined.
  const kept = plain(6, 4, 0x00e, () => true);
  const fresh = plain(6, 4, 0x02e, (cell) => cell % 6 < 2);
  const merged = mergeArt(kept, fresh);
  assert.deepEqual(
    [...merged.grid].map((_, cell) => colourAt(merged, cell)),
    [...kept.grid].map((_, cell) => (cell % 6 < 2 ? 0x02e : 0x00e)),
    "the new cells over the old, the old where the new has none",
  );
  assert.equal(mergeArt(null, fresh), fresh);
  assert.equal(
    mergeArt(
      plain(5, 4, 0x00e, () => true),
      fresh,
    ),
    fresh,
    "another size is another picture",
  );
  const back = decodeArtMap(encodeArtMap(merged));
  assert.ok(back);
  assert.deepEqual(
    [...back.grid].map((_, cell) => colourAt(back, cell)),
    [...merged.grid].map((_, cell) => colourAt(merged, cell)),
  );
  // Through the companion: the app is opened again, the store holds a whole picture, a small one arrives.
  const held = new Map<string, Uint8Array>([[artKey(0, 1), encodeArtMap(kept)]]);
  const store: PanelStore = {
    get: async (key) => held.get(key) ?? null,
    set: async (key, bytes) => void held.set(key, bytes),
    keys: async (prefix) => [...held.keys()].filter((key) => key.startsWith(prefix)).sort(),
  };
  const companion = observer(null, store, 5000);
  const event = (picture: ArtMapPicture): HookEvent => ({
    frame: 1,
    kind: PANEL_ART_EVENT,
    fields: { page: "0", panel: "1" },
    data: encodeArtMap(picture),
  });
  companion.take(1, null, [event(fresh), event(plain(6, 4, 0x02c, (cell) => cell === 23))]);
  for (let i = 0; i < 6; i++) await settle();
  const now = decodeArtMap(held.get(artKey(0, 1)) ?? new Uint8Array(0));
  assert.ok(now);
  assert.deepEqual(
    [...now.grid].map((_, cell) => colourAt(now, cell)),
    [...kept.grid].map((_, cell) => (cell === 23 ? 0x02c : cell % 6 < 2 ? 0x02e : 0x00e)),
    "both new pictures over the kept one, in order",
  );
});

test("after a load the trail keeps only what must be true, in the same frame too", (t) => {
  const copy = copies()[0];
  if (!copy) return t.skip("no Comix Zone ROM here");
  const { states } = journey(copy);
  const state = states.get("8");
  assert.ok(state);
  const machine = power(copy);
  machine.restore(decodeState(state) as ReturnType<typeof machine.snapshot>);
  // A made-up case: the panel numbers are written into a copy of work RAM. The fifth frame of the
  // first page is reached by two ways (0,1,2,3,4 and 0,1,4).
  const ram = machine.ram.slice();
  const put = (address: number, value: number) => {
    ram[address] = value >> 8;
    ram[address + 1] = value & 0xff;
  };
  const layout = readPage(copy.rom, 0);
  assert.ok(layout);
  const tracker = new PageTracker(copy.rom);
  put(PAGE, 0);
  for (const panel of [0, 1, 2, 3, 4]) {
    put(PANEL, panel);
    tracker.view(ram);
  }
  assert.deepEqual(tracker.view(ram).trail, [0, 1, 2, 3, 4], "walked the long way");
  tracker.event({ frame: 0, kind: "jump", fields: {}, data: new Uint8Array(0) });
  assert.deepEqual(tracker.view(ram).trail, surelyVisited(layout, 4), "a state loaded in the same frame");
  assert.deepEqual(surelyVisited(layout, 4), [0, 1, 4]);
});
