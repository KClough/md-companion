// Ecco: The Tides of Time on the running game (skipped without a local game file): marks belong to
// the playthrough. The Two Tides route by its button list from power-on,
// through the app's own feed (which names the playthrough and puts the name in every saved
// position), the game module's watcher and the panels' observer. Then the console is switched off
// and on, as the app does it, and the same password is typed again: a password start, with nothing
// of the first run on the map. Then a position saved in the first run is loaded: its own marks are
// back. Then a new game from the bay: another playthrough, with nothing kept. Scripted button
// presses; the position loaded is a saved position of this same run and is named as such.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { OWN_PLAY } from "../glyphs.ts";
import { shownMarks } from "../companion/guide.ts";
import { recordNames } from "../companion/kept.ts";
import { game } from "../module.ts";
import { FRAMES, RUNS, STEPS } from "../bot/two-tides-glyphs.ts";
import { open, testStore } from "./made.ts";
import type { Page } from "./made.ts";

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

/** The app's own name for a playthrough, made at power-on: never one of this game's. */
let appNames = 0;
const appName = () => `6770a1b2c3d4${(appNames++).toString(16).padStart(2, "0")}`;

/** The console switched on with this game, wired as the app wires it: the feed's name goes on to the watcher. */
function powerOn(rom: Uint8Array, tag: string) {
  const m = new Genesis(rom);
  const feed = new CompanionFeed(m, appName);
  const watch = game.watch!(m, {
    push: (kind, fields, data) => feed.push(kind, fields, data),
    get holding() {
      return feed.holding;
    },
    get tag() {
      return feed.tag;
    },
    adopt: (own) => feed.adopt(own),
  });
  feed.tag = tag;
  const names: string[] = [];
  let frame = 0;
  return {
    m,
    feed,
    watch,
    names,
    get frame() {
      return frame;
    },
    /** One frame with these buttons, as the app runs it; the page is given what the feed sends. */
    step(mask: number, page: Page): HookEvent[] {
      m.setButtons(0, mask);
      m.runFrame();
      watch.afterFrame();
      const events = feed.afterFrame();
      frame++;
      if (names.at(-1) !== feed.tag) names.push(feed.tag);
      page.take(frame, m.ram, events);
      return events;
    },
  };
}

const marks = (o: Page, mode: "met" | "all" = "met") =>
  shownMarks(o.views().guide, mode).map((x) => `${x.kind}${x.id.toString(16)}${x.met ? "+met" : ""}${x.open ? "+open" : ""}`);

test("a password start and a new game show nothing of an earlier game; a position saved in it shows its own marks again", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const pressed = new Uint8Array(FRAMES);
  let n = 0;
  for (const [mask, frames] of RUNS) for (let i = 0; i < frames; i++) pressed[n++] = mask;
  const store = testStore();
  const page = await open(store, rom);

  // The first game: power-on, the password, Two Tides to the opened barrier.
  const first = powerOn(rom, "");
  for (let f = 1; f <= FRAMES; f++) first.step(pressed[f - 1], page);
  t.diagnostic(`first game: playthrough names in turn ${JSON.stringify(first.names)}`);
  assert.equal(first.names.length, 2, "one of this game's names on the title, another when the bay is left");
  assert.ok(first.names.every((name) => name.startsWith(OWN_PLAY)));
  const firstPlay = first.names[1];
  const atEnd = marks(page);
  assert.deepEqual(atEnd, ["barrier12+met+open", "key13+met"]);
  const kept = { ...page.views().guide.remembered };
  assert.deepEqual(kept, { glyphs: 2, clues: 0, pin: false });
  const saved = { machine: first.m.snapshot(), tag: first.feed.tag };
  assert.equal(saved.tag, firstPlay, "a position saved now carries the playthrough's name");
  await page.settled();
  assert.deepEqual([...store.data.keys()], [recordNames(firstPlay)[0]]);

  // The console off and on (the app keeps the name across it), and the same password again.
  const second = powerOn(rom, first.feed.tag);
  const plain = new Genesis(rom);
  const until = STEPS.levelInPlay + 150;
  for (let f = 1; f <= until; f++) {
    second.step(pressed[f - 1], page);
    plain.setButtons(0, pressed[f - 1]);
    plain.runFrame();
  }
  t.diagnostic(`password start: playthrough names in turn ${JSON.stringify(second.names)}`);
  assert.equal(second.names.length, 2, "the name kept across power-on, and a new one when the bay is left");
  const secondPlay = second.names[1];
  assert.ok(secondPlay.startsWith(OWN_PLAY) && secondPlay !== firstPlay);
  assert.equal(page.views().map.on, true, "Two Tides is on the map");
  assert.deepEqual(marks(page), [], "none of the first game's marks");
  assert.deepEqual(marks(page, "all"), ["barrier12", "key13", "barrier15"], "the level's glyphs are the same ones, shut and unmet");
  assert.deepEqual(page.views().guide.remembered, { glyphs: 0, clues: 0, pin: false });
  assert.ok(Buffer.from(second.m.ram).equals(Buffer.from(plain.ram)), "naming a playthrough changes nothing in the game's memory");

  // A saved position of the first game, loaded as the app loads one: its name comes with it.
  second.m.restore(saved.machine);
  second.feed.loaded(saved.tag);
  second.watch.reset();
  second.step(0, page);
  assert.equal(second.feed.tag, firstPlay, "nothing is named anew after a load");
  assert.deepEqual(marks(page), atEnd, "its own marks, the barrier open by the game's own state");
  assert.deepEqual(page.views().guide.remembered, kept);

  // A new game from the bay: Start twice, then right, out of the bay into the first level.
  const third = powerOn(rom, second.feed.tag);
  const hold = (frames: number, buttons: string[] = []) => {
    for (let i = 0; i < frames; i++) third.step(buttonMask(buttons as never), page);
  };
  hold(700);
  hold(8, ["Start"]);
  hold(200);
  hold(8, ["Start"]);
  hold(400);
  hold(700, ["Right"]);
  hold(200);
  t.diagnostic(`new game: playthrough names in turn ${JSON.stringify(third.names)}; level byte $${third.m.ram[0xa7d0].toString(16)}`);
  assert.equal(third.m.ram[0xa7d0], 0x0e, "the first level");
  assert.equal(third.names.length, 2);
  assert.ok(third.names[1].startsWith(OWN_PLAY) && ![firstPlay, secondPlay].includes(third.names[1]));
  assert.deepEqual(page.views().guide.remembered, { glyphs: 0, clues: 0, pin: false });
  await page.settled();
  assert.deepEqual([...store.data.keys()], [recordNames(firstPlay)[0]], "only the game that met something has a record");
});
