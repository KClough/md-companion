// Ecco: The Tides of Time's map marks on the running game (skipped without a local game file): the
// Two Tides route by its button list from power-on, through the game
// module's watcher and the panels' observer, as the app feeds them. Scripted button presses; the
// positions loaded further down are saved positions of this same run and are named as such.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { ECCO_FLAGS, KEY_HELD, known } from "../glyphs.ts";
import { shownMarks } from "../companion/guide.ts";
import type { TidesViews } from "../companion/guide.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { FRAMES, RUNS, STEPS } from "../bot/two-tides-glyphs.ts";

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

function memoryStore(): PanelStore {
  const data = new Map<string, Uint8Array>();
  return {
    get: async (k) => data.get(k) ?? null,
    set: async (k, b) => void data.set(k, b),
    keys: async (p) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}
const openPanels = async (rom: Uint8Array) =>
  (await pagePanels.observe!({ rom, store: memoryStore(), now: () => 0 })) as unknown as PageObserver<TidesViews>;

/** The marks the Map panel draws, as words: "barrier12+met+open". */
const marks = (o: PageObserver<TidesViews>, mode: "met" | "all" = "met") =>
  shownMarks(o.views().guide, mode).map((x) => `${x.kind}${x.id.toString(16)}${x.met ? "+met" : ""}${x.open ? "+open" : ""}`);

/** The route's barrier glyph (number $12, sort $14): its record's address, or 0. */
function barrierRecord(ram: Uint8Array): number {
  for (let at = 0xb134; at < 0xb134 + 0x3c * 0x80; at += 0x80) {
    const routine = ((ram[at + 0xc] << 24) | (ram[at + 0xd] << 16) | (ram[at + 0xe] << 8) | ram[at + 0xf]) >>> 0;
    if (routine === 0xa6c4a && ram[at + 0x13] === 0x14 && ram[at + 0x12] === 0x12) return at;
  }
  return 0;
}

test("Two Tides by its button list: pushed back with no key, the key glyph, the barrier opened by the game, and nothing else marked", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.equal(known(rom), true);
  const pressed = new Uint8Array(FRAMES);
  let n = 0;
  for (const [mask, frames] of RUNS) for (let i = 0; i < frames; i++) pressed[n++] = mask;
  assert.equal(n, FRAMES);

  // The app's machine with the module's watcher, and a plain machine given the same buttons.
  const m = new Genesis(rom);
  const plain = new Genesis(rom);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  const every = await openPanels(rom);
  // A second page that gets work RAM only every 32nd frame, as at eight times speed.
  const sparse = await openPanels(rom);
  const all: HookEvent[] = [];
  const at: Record<string, string[]> = {};
  const saved: Record<string, ReturnType<Genesis["snapshot"]>> = {};
  let openedByGame = -1;
  let openEvent = -1;
  let keyBit = -1;
  let keyGone = -1;
  let rangAt = -1;
  const seenAt: Record<string, number> = {};
  const metAt: Record<string, number> = {};
  const whenSeen: Record<string, string[]> = {};
  const step = (frame: number, page: PageObserver<TidesViews>): HookEvent[] => {
    m.setButtons(0, pressed[frame - 1]);
    m.runFrame();
    watch.afterFrame();
    const now = events.splice(0);
    page.take(frame, m.ram, now);
    return now;
  };
  for (let frame = 1; frame <= FRAMES; frame++) {
    plain.setButtons(0, pressed[frame - 1]);
    plain.runFrame();
    const now = step(frame, every);
    all.push(...now);
    sparse.take(frame, frame % 32 === 0 ? m.ram : null, now);
    if (frame > STEPS.levelInPlay) {
      const rec = barrierRecord(m.ram);
      if (openedByGame < 0 && rec && m.ram[rec + 0x7a] !== 0) openedByGame = frame;
      if (rangAt < 0 && rec && m.ram[rec + 0x15] !== 0) rangAt = frame;
      const held = (m.ram[ECCO_FLAGS] & KEY_HELD) !== 0;
      if (keyBit < 0 && held) keyBit = frame;
      if (keyBit >= 0 && keyGone < 0 && !held) keyGone = frame;
    }
    for (const e of now) {
      if (e.kind !== "ecco2_glyph") continue;
      const name = `${e.fields.kind}${Number(e.fields.id).toString(16)}`;
      if (e.fields.seen === "1" && !(name in seenAt)) {
        seenAt[name] = frame;
        whenSeen[name] = marks(every);
      }
      if (e.fields.met === "1" && !(name in metAt)) metAt[name] = frame;
    }
    if (openEvent < 0 && now.some((e) => e.kind === "ecco2_glyph" && e.fields.id === String(0x12) && e.fields.open === "1"))
      openEvent = frame;
    for (const [name, when] of Object.entries(STEPS)) {
      if (when !== frame) continue;
      at[name] = marks(every);
      saved[name] = m.snapshot();
      assert.ok(Buffer.from(m.ram).equals(Buffer.from(plain.ram)), `work RAM differs from the plain machine at ${name}`);
    }
  }

  // The aids only read: the whole machine (work RAM, video memory, sound) ends equal to the plain machine's.
  assert.ok(
    Buffer.from(encodeState(m.snapshot())).equals(Buffer.from(encodeState(plain.snapshot()))),
    "the machine with the watcher differs from the plain machine at the end",
  );
  t.diagnostic(`marks at each step: ${JSON.stringify(at)}`);
  t.diagnostic(
    `key song from frame ${keyBit} to ${keyGone}; the game opened the barrier at frame ${openedByGame}; the open event came at frame ${openEvent}; it rang to a song with no key at frame ${rangAt}`,
  );
  t.diagnostic(`first on the picture: ${JSON.stringify(seenAt)}; first met: ${JSON.stringify(metAt)}`);
  // Each glyph was on the picture, as a mark that says nothing of its kind, before the game showed what it is.
  assert.deepEqual(whenSeen.barrier12, ["barrier12"], "seen at the tunnel, not yet known as a barrier");
  assert.deepEqual(whenSeen.key13, ["barrier12+met", "key13"], "the key glyph seen, not yet known as a key");
  assert.ok(seenAt.barrier12 > STEPS.tunnel && seenAt.barrier12 < metAt.barrier12 && metAt.barrier12 <= STEPS.pushedBack);
  assert.ok(seenAt.key13 > STEPS.nearKeyGlyph && seenAt.key13 < metAt.key13 && metAt.key13 <= STEPS.keyTouched);
  // The level's three glyphs were listed, and only the two on the route were ever spoken of.
  assert.ok(
    all.some((e) => e.kind === "ecco2_glyphs" && e.fields.count === "3"),
    "the level's list of three glyphs was sent",
  );
  assert.deepEqual(
    [...new Set(all.filter((e) => e.kind === "ecco2_glyph").map((e) => `${e.fields.kind}${Number(e.fields.id).toString(16)}`))].sort(),
    ["barrier12", "key13"],
    "the second barrier was never on the picture and was never marked",
  );
  // What the map showed along the way.
  assert.deepEqual(at.levelInPlay, [], "nothing before a glyph has been on the picture");
  assert.deepEqual(at.pushedBack, ["barrier12+met"], "the barrier that pushed Ecco back is a barrier");
  // The song with no key reached the barrier (the game set it ringing) and opened nothing.
  assert.ok(rangAt > STEPS.pushedBack && rangAt <= STEPS.rangWithoutKey, `the barrier rang to the song at frame ${rangAt}`);
  assert.ok(rangAt < keyBit, "it rang before Ecco had any key song");
  assert.deepEqual(at.rangWithoutKey, ["barrier12+met"]);
  assert.deepEqual(at.sungWithoutKey, ["barrier12+met"], "a song without the key opens nothing");
  assert.deepEqual(at.firstBreath, ["barrier12+met"]);
  assert.deepEqual(at.keyTouched, ["barrier12+met", "key13+met"], "the glyph that gave the song is the key");
  assert.deepEqual(at.tunnelWithKey, ["barrier12+met", "key13+met"]);
  assert.deepEqual(at.end, ["barrier12+met+open", "key13+met"]);
  // The key song: held from the touch until the barrier took it, on the frame the barrier opened.
  assert.ok(keyBit > STEPS.nearKeyGlyph && keyBit <= STEPS.keyTouched, `the key bit was set at frame ${keyBit}`);
  assert.ok(
    openedByGame > STEPS.tunnelWithKey && openedByGame <= STEPS.sungWithKey,
    `the game opened the barrier at frame ${openedByGame}`,
  );
  assert.ok(keyGone > STEPS.tunnelWithKey && keyGone <= openedByGame, `the key song went at frame ${keyGone}`);
  assert.equal(every.views().guide.keyHeld, false);
  // The opening is told on the frame the game opens the barrier.
  assert.equal(openEvent, openedByGame, "the open event comes on the game's own frame");
  // With work RAM only every 32nd frame the map ends the same.
  assert.deepEqual(marks(sparse), at.end);
  // Every glyph: the second barrier too, as a hint.
  assert.deepEqual(marks(every, "all"), ["barrier12+met+open", "key13+met", "barrier15"]);
  // Ecco's last breath was taken at the surface.
  const air = all.filter((e) => e.kind === "ecco2_air" && e.fields.at);
  assert.ok(air.length >= 2, "two breaths on the route");
  assert.ok(
    Number(air[air.length - 1].fields.at.split(",")[1]) < 320,
    `the last breath is at the surface (${air[air.length - 1].fields.at})`,
  );

  // A saved position of the end, loaded into a new machine with a new watcher and a page that
  // remembers nothing: the opened barrier is shown from the game's own state.
  const loaded = new Genesis(rom);
  loaded.restore(saved.end);
  const loadedEvents: HookEvent[] = [];
  const loadedWatch = game.watch!(loaded, {
    push: (kind, fields, data) => loadedEvents.push({ frame: loaded.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  const blank = await openPanels(rom);
  for (let i = 0; i < 16; i++) {
    loaded.setButtons(0, 0);
    loaded.runFrame();
    loadedWatch.afterFrame();
    blank.take(i + 1, loaded.ram, loadedEvents.splice(0));
  }
  assert.deepEqual(marks(blank), ["barrier12+open"]);

  // The saved position from before the song, loaded into the running session (the watcher is told,
  // as the player tells it): shut again at once, still known as a barrier, the key song held again.
  m.restore(saved.tunnelWithKey);
  watch.reset();
  const again: HookEvent[] = [];
  again.push(...step(STEPS.tunnelWithKey + 1, every));
  assert.deepEqual(marks(every), ["barrier12+met", "key13+met"], "no opened mark is left over from the other line of play");
  assert.equal(every.views().guide.keyHeld, true);
  // The same buttons again open it again, on the same frame.
  let openedAgain = -1;
  for (let frame = STEPS.tunnelWithKey + 2; frame <= STEPS.through; frame++) {
    const now = step(frame, every);
    again.push(...now);
    if (openedAgain < 0 && marks(every)[0] === "barrier12+met+open") openedAgain = frame;
  }
  assert.equal(openedAgain, openedByGame, "the same frames played again open the barrier on the same frame");
  assert.equal(again.filter((e) => e.kind === "ecco2_glyph" && e.fields.open === "1").length, 1);

  // A rewind to the frame before the opening, which then runs one frame: the map shows it opened,
  // from that frame's state. A rewind to two frames before, one frame run: still shut.
  m.restore(saved.tunnelWithKey);
  watch.reset();
  for (let frame = STEPS.tunnelWithKey + 1; frame <= openedByGame - 2; frame++) step(frame, every);
  const twoBefore = m.snapshot();
  step(openedByGame - 1, every);
  const oneBefore = m.snapshot();
  step(openedByGame, every);
  step(openedByGame + 1, every);
  assert.deepEqual(marks(every), ["barrier12+met+open", "key13+met"]);
  m.restore(twoBefore);
  watch.reset();
  step(openedByGame - 1, every);
  assert.deepEqual(marks(every), ["barrier12+met", "key13+met"], "rewound to before the opening: shut");
  m.restore(oneBefore);
  watch.reset();
  step(openedByGame, every);
  assert.deepEqual(marks(every), ["barrier12+met+open", "key13+met"], "rewound onto the opening frame: opened");
});
