// Ecco: The Tides of Time's Clues on the running game (skipped without a local game file): the
// Secret Cave route by its button list from power-on, through the game
// module's watcher and the panels' observer, as the app feeds them. Scripted button presses. No
// word of the game's is written here: the message is compared with the cartridge's own bytes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { messagePages, talks, talksTwice } from "../glyphs.ts";
import type { TidesViews } from "../companion/guide.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { game } from "../module.ts";
import { FRAMES, RUNS, STEPS } from "../bot/secret-cave-clue.ts";

const found = findGames().find((g) => g.known.game.id === "ecco-tides-of-time");

function memoryStore(): PanelStore {
  const data = new Map<string, Uint8Array>();
  return {
    get: async (k) => data.get(k) ?? null,
    set: async (k, b) => void data.set(k, b),
    keys: async (p) => [...data.keys()].filter((k) => k.startsWith(p)).sort(),
  };
}

test("Secret Cave by its button list: nothing heard until the glyph speaks, then its message once, where it stands", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.equal(talks(rom), true);
  const pressed = new Uint8Array(FRAMES);
  let n = 0;
  for (const [mask, frames] of RUNS) for (let i = 0; i < frames; i++) pressed[n++] = mask;
  assert.equal(n, FRAMES);

  const m = new Genesis(rom);
  const plain = new Genesis(rom);
  const events: HookEvent[] = [];
  const watch = game.watch!(m, {
    push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  const page = (await pagePanels.observe!({ rom, store: memoryStore(), now: () => 0 })) as unknown as PageObserver<TidesViews>;
  const heard: HookEvent[] = [];
  const cluesAt: Record<string, number> = {};
  let heardAt = -1;
  let before: ReturnType<Genesis["snapshot"]> | null = null;
  const step = (frame: number): HookEvent[] => {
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
    for (const e of step(frame)) {
      if (e.kind !== "ecco2_heard") continue;
      heard.push(e);
      if (heardAt < 0) heardAt = frame;
    }
    for (const [name, when] of Object.entries(STEPS)) if (when === frame) cluesAt[name] = page.views().guide.clues.length;
    if (frame === STEPS.beforeSong) before = m.snapshot();
  }
  t.diagnostic(
    `clues listed at each step: ${JSON.stringify(cluesAt)}; heard at frame ${heardAt}: ${JSON.stringify(heard.map((e) => e.fields))}`,
  );
  // Nothing is listed until the game shows the message; from that frame on, one clue.
  assert.deepEqual(
    [cluesAt.levelInPlay, cluesAt.atGlyph, cluesAt.beforeSong, cluesAt.messageRead, cluesAt.messageGone, cluesAt.end],
    [0, 0, 0, 1, 1, 1],
  );
  assert.equal(heard.length, 1, "heard once");
  assert.equal(heardAt, STEPS.messageShown, "on the frame the game starts to show it");
  // Where: the glyph's own place, a few pixels from where the level's list puts it.
  const [x, y] = heard[0].fields.at.split(",").map(Number);
  assert.ok(Math.abs(x - 224) <= 4 && Math.abs(y - 488) <= 4, `heard at ${x},${y}`);
  // What: the cartridge's own message of that number, as readable pages.
  const number = Number(heard[0].fields.n);
  const pages = messagePages(rom, number);
  assert.ok(pages && pages.length >= 1 && pages.every((p) => /^[A-Z0-9 .,!?'":;-]+$/.test(p)), "the message reads as plain capitals");
  const clue = page.views().guide.clues[0];
  assert.deepEqual([clue.n, clue.pages], [number, pages]);
  // The aids only read.
  assert.ok(
    Buffer.from(encodeState(m.snapshot())).equals(Buffer.from(encodeState(plain.snapshot()))),
    "the machine with the watcher differs from the plain machine at the end",
  );

  // A rewind to before the song, the same buttons again: still listed once.
  m.restore(before!);
  watch.reset();
  let again = 0;
  for (let frame = STEPS.beforeSong + 1; frame <= STEPS.messageRead; frame++)
    again += step(frame).filter((e) => e.kind === "ecco2_heard").length;
  assert.equal(again, 1, "the game shows it again");
  assert.equal(page.views().guide.clues.length, 1, "and it is listed once");
});

test("the second talk routine's messages are listed too (made-up case: the glyph's call is sent to that routine)", {
  skip: found ? false : "no Ecco: The Tides of Time ROM found",
}, async (t) => {
  const own = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  assert.equal(talksTwice(own), true);
  const rom = new Uint8Array(own);
  // Both calls of the glyphs' routine to $BBD6E go to $BC21A instead; the glyph is given the number of a story message.
  for (const at of [0xa6cc6, 0xa6cd8]) {
    assert.deepEqual([...rom.subarray(at, at + 6)], [0x4e, 0xb9, 0x00, 0x0b, 0xbd, 0x6e]);
    rom.set([0xc2, 0x1a], at + 4);
  }
  for (const number of [37, 75]) {
    const m = new Genesis(new Uint8Array(rom));
    const events: HookEvent[] = [];
    const watch = game.watch!(m, {
      push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
    });
    const page = (await pagePanels.observe!({ rom, store: memoryStore(), now: () => 0 })) as unknown as PageObserver<TidesViews>;
    const heard: Record<string, string>[] = [];
    let frame = 0;
    for (const [mask, frames] of RUNS)
      for (let i = 0; i < frames; i++) {
        for (let r = 0; r < 0x3c; r++) {
          const at = 0xb134 + r * 0x80;
          if (m.ram[at + 0x13] === 0x40) m.ram[at + 0x71] = number;
        }
        m.setButtons(0, mask);
        m.runFrame();
        watch.afterFrame();
        const now = events.splice(0);
        for (const e of now) if (e.kind === "ecco2_heard") heard.push(e.fields);
        page.take(++frame, m.ram, now);
      }
    t.diagnostic(`message ${number}: heard ${JSON.stringify(heard.map((f) => [f.n, f.part, f.at]))}`);
    assert.deepEqual(
      heard.map((f) => [f.n, f.part, f.at]),
      [[String(number), "0", "224,487"]],
    );
    const clue = page.views().guide.clues[0];
    assert.equal(clue.n, number);
    assert.equal(clue.pages.length, 5);
    assert.deepEqual(clue.pages, messagePages(own, number));
  }
});
