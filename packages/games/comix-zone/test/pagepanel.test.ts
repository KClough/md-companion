// This file holds spoilers: it plays the written route by button presses.
//
// The Page panel's working parts on the running game: the watcher's pictures of the panels the
// route goes through, the tracker's trail across loads and rewinds, and the picture made of both.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { type ArtMapPicture, decodeArtMap } from "../../shared/artmap.ts";
import { Pilot } from "../bot/pilot.ts";
import { FIRST_PAGE, follow, part } from "../bot/route.ts";
import { drawPage, INK, MARGIN } from "../companion/pagepicture.ts";
import { artKey, PageTracker } from "../companion/pagetracker.ts";
import { PANEL_ART_EVENT, pageArtWatch } from "../pageart.ts";
import { PAGE, PANEL } from "../memory.ts";
import { PAGES, readPage, surelyVisited } from "../pages.ts";
import { copies, power } from "./copies.ts";
import { journey } from "./journey.ts";

const jump = (frame: number): HookEvent => ({ frame, kind: "jump", fields: {}, data: new Uint8Array(0) });

test("the trail follows the route, and after a load keeps only what must be true", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const { states } = journey(copy);
    const machine = power(copy);
    const at = (step: string): Uint8Array => {
      const state = states.get(step);
      assert.ok(state, `${copy.name}: the route reached the end of step ${step}`);
      machine.restore(decodeState(state) as ReturnType<Genesis["snapshot"]>);
      return machine.ram;
    };
    // Followed in order, as the game moves from panel to panel.
    const tracker = new PageTracker(copy.rom);
    assert.deepEqual(tracker.view(power(copy).ram).index, -1, `${copy.name}: nothing before play`);
    const trails = ["2", "3", "4", "8"].map((step) => tracker.view(at(step)).trail);
    assert.deepEqual(trails, [[0], [0, 1], [0, 1, 2], [0, 1, 2, 3]], `${copy.name}: the trail along the route`);
    const view = tracker.view(machine.ram);
    assert.deepEqual([view.index, view.here], [0, 3], copy.name);
    assert.ok(
      view.hero && view.hero.x > 576 && view.hero.x < 824 && view.hero.y > 200,
      `${copy.name}: the hero stands in the fourth panel`,
    );
    // Back to an earlier moment (a rewind, or a continue): the trail is cut back to that panel.
    tracker.event(jump(0));
    assert.deepEqual(tracker.view(at("3")).trail, [0, 1], `${copy.name}: back in the second panel`);
    // A state loaded with no history: in the fifth panel either branch may lie behind; here the way is plain.
    const fresh = new PageTracker(copy.rom);
    assert.deepEqual(fresh.view(at("8")).trail, [0, 1, 2, 3], `${copy.name}: a loaded state's trail`);
    // A made-up case, not play: no script has reached pages 2 to 6, so the page and panel numbers
    // are written into a copy of work RAM. The trail is then what must lie behind that panel.
    const madeUp = at("8").slice();
    const put = (address: number, value: number) => {
      madeUp[address] = value >> 8;
      madeUp[address + 1] = value & 0xff;
    };
    for (let index = 1; index < PAGES; index++) {
      const layout = readPage(copy.rom, index);
      assert.ok(layout);
      for (const frame of layout.panels) {
        put(PAGE, index);
        put(PANEL, frame.index);
        const made = new PageTracker(copy.rom).view(madeUp);
        assert.deepEqual([made.index, made.here], [index, frame.index], `${copy.name}: made-up page ${index}`);
        assert.deepEqual(made.trail, surelyVisited(layout, frame.index), `${copy.name}: made-up page ${index}, panel ${frame.index}`);
        assert.equal(made.trail.at(-1), frame.index);
      }
    }
    // The three things on the first panel's floor, then none once picked up.
    assert.equal(new PageTracker(copy.rom).view(at("1")).floor.length, 3, `${copy.name}: three items lie in the first panel`);
    assert.equal(new PageTracker(copy.rom).view(at("2")).floor.length, 0, `${copy.name}: none after step 2`);
  }
});

test("the watcher sends each panel's picture as the game drew it, and the page is made of them", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  const copy = found[0];
  const machine = power(copy);
  const tracker = new PageTracker(copy.rom);
  const art = new Map<number, ArtMapPicture>();
  const kept = new Map<string, number>();
  const stamps = new Map<string, number>();
  const events: HookEvent[] = [];
  const watch = pageArtWatch(machine, {
    push(kind, fields, data) {
      events.push({ frame: machine.frame, kind, fields, data: Uint8Array.from(data ?? []) });
    },
  });
  // Something else takes the video chip's line hook after the watcher: the watcher goes round it.
  // This one notes the colours half-way down the picture, to compare with those at the frame's end.
  let others = 0;
  const midNow = new Uint16Array(64);
  machine.vdp.onLine = (line) => {
    others++;
    if (line === 100) midNow.set(machine.vdp.cram);
  };
  let mid: Set<number> | null = null;
  let end: Set<number> | null = null;
  const pilot = new Pilot(machine);
  pilot.onFrame = () => {
    watch.afterFrame();
    if (events.length === 0 || mid) return;
    mid = new Set([...midNow].map((word) => word & 0x0eee));
    end = new Set([...machine.vdp.cram].map((word) => word & 0x0eee));
  };
  const results = follow(machine, part(FIRST_PAGE, "1", "4"), { pilot });
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, true, true, true],
    "the route to the third panel",
  );
  pilot.wait(120);
  for (const ev of events) {
    assert.equal(ev.kind, PANEL_ART_EVENT);
    const keep = tracker.event(ev);
    assert.ok(keep, "every picture is kept");
    assert.equal(tracker.view(machine.ram).art[Number(ev.fields.panel)] ?? 0, stamps.get(keep.key) ?? 0, "not announced before it is kept");
    keep.kept();
    stamps.set(keep.key, tracker.view(machine.ram).art[Number(ev.fields.panel)]);
    kept.set(keep.key, keep.bytes.length);
    const picture = decodeArtMap(keep.bytes);
    assert.ok(picture, "and can be read back");
    art.set(Number(ev.fields.panel), picture);
  }
  assert.deepEqual([...kept.keys()].sort(), [artKey(0, 0), artKey(0, 1), artKey(0, 2)], "a picture for each panel passed through");
  assert.ok(events.length <= 12, `no flood of pictures: ${events.length} for three panels`);
  for (const size of kept.values()) assert.ok(size < 120_000, `a picture is small: ${size} bytes`);
  const page = readPage(copy.rom, 0);
  assert.ok(page);
  // The first panel is narrower than the picture, so all of it was on show: every cell is drawn.
  const first = art.get(0);
  assert.ok(first);
  assert.deepEqual([first.cellsX, first.cellsY], [30, 24]);
  assert.ok(
    first.grid.every((tile) => tile !== 0),
    "every cell of the first panel",
  );
  // The room's own colours, read on the lines it is drawn on: at the frame's end the sixteen
  // background colours are already those of the row of panels below.
  assert.ok(others > 1000, "the other hook is still called");
  const inked = [...first.cram];
  assert.ok(mid && end);
  assert.deepEqual(
    inked.filter((colour) => !mid?.has(colour)),
    [],
    "every colour of the first panel was on the picture half-way down",
  );
  assert.ok(inked.filter((colour) => !end?.has(colour)).length >= 4, "and several are gone by the frame's end");
  const view = tracker.view(machine.ram);
  assert.deepEqual([view.here, view.trail, Object.keys(view.art)], [2, [0, 1, 2], ["0", "1", "2"]]);
  const scene = { page, here: view.here, seen: view.trail, hero: view.hero, floor: view.floor, art };
  const picture = drawPage(scene);
  assert.deepEqual([picture.width, picture.height], [page.width + MARGIN * 2, page.height + MARGIN * 2]);
  const pixel = (x: number, y: number) => [...picture.rgba.subarray((y * picture.width + x) * 4, (y * picture.width + x) * 4 + 3)];
  // A panel not reached is bare paper; the panel in play has a yellow frame around it.
  assert.deepEqual(pixel(MARGIN + 100, MARGIN + 300), [...INK.sketch]);
  const here = page.panels[2];
  assert.deepEqual(pixel(MARGIN + here.left - 3, MARGIN + here.top + 50), [...INK.yellow]);
  // The same moment gives the same picture, and a drawn panel is not paper.
  assert.equal(createHash("sha1").update(drawPage(scene).rgba).digest("hex"), createHash("sha1").update(picture.rgba).digest("hex"));
  assert.notDeepEqual(pixel(MARGIN + 120, MARGIN + 100), [...INK.white]);
  // A loaded state: the watcher forgets what it had half seen but keeps what is drawn.
  watch.reset();
  const before = events.length;
  for (let f = 0; f < 200; f++) {
    machine.setButtons(0, 0);
    machine.runFrame();
    watch.afterFrame();
  }
  assert.equal(events.length, before, "nothing new to send while nothing changes");
});
