// The land's picture reaches a Map panel on another page: the game's page keeps it in the companion
// storage, and a second process, which shares no memory with it, finds it there from the views alone.
// By button presses from power-on. Skipped without the game.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { kingAndLaboratory, toHall, toValley } from "../bot/castle.ts";
import { LAND_PIXELS, LAND_STORE, decodeSeen, encodeSeen, seenSquares } from "../landart.ts";
import { Live, found } from "./live.ts";

const skip = found ? false : "the game is not here";

interface Seen {
  key: string;
  width: number;
  tiles: number;
}
interface Told {
  first: { castle: Seen | null; valley: Seen | null };
  after: { castle: Seen | null; valley: Seen | null };
  arrivals: number;
  seen: number;
}

/** A folder for the companion storage, and the sizes of what was written to it, in order. */
function folderStore(failFirst = 0) {
  const folder = mkdtempSync(join(tmpdir(), "land-page-"));
  const written: { key: string; bytes: number }[] = [];
  const store: PanelStore = {
    get: async () => null,
    set: async (key, bytes) => {
      if (failFirst-- > 0) throw new Error("the storage is full");
      writeFileSync(join(folder, key), bytes);
      written.push({ key, bytes: bytes.length });
    },
    keys: async () => [],
  };
  return { folder, store, written };
}

/** What a panel on another page finds, from the views as they cross to it. */
async function otherPage(
  g: Live,
  folder: string,
  name: string,
  change: (views: Live["views"]) => void = () => {},
): Promise<{ told: Told; sent: number }> {
  // The storage's answer to the game's page comes a moment after the write, and the views follow it.
  await new Promise((done) => setTimeout(done, 20));
  g.look();
  const crossing = JSON.parse(JSON.stringify(g.views)) as Live["views"];
  change(crossing);
  const text = JSON.stringify(crossing);
  const file = join(folder, `${name}.json`);
  writeFileSync(file, text);
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./landpage.ts", import.meta.url)), folder, file], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return { told: JSON.parse(run.stdout.trim().split("\n").at(-1)!) as Told, sent: text.length };
}

test("seen squares cross as short text and come back the same", () => {
  const seen = seenSquares([5 * 128 + 7, 5 * 128 + 8, 90 * 128 + 127]);
  const text = encodeSeen(seen);
  assert.ok(text.length < 80, `short (${text.length} letters)`);
  assert.deepEqual(decodeSeen(text), seen);
  assert.equal(encodeSeen(new Uint8Array(128 * 128)), "");
  assert.equal(decodeSeen("").some(Boolean), false);
  assert.equal(decodeSeen("zzzzzz.1").some(Boolean), false, "nonsense gives nothing seen");
});

test("a panel on another page finds the castle, the valley and newly seen land; nothing before a picture, and after a load", {
  skip,
}, async () => {
  const { folder, store, written } = folderStore();
  const g = new Live({ render: true, store });

  // Before any picture: the views name none, and the other page finds none and asks for none.
  const before = await otherPage(g, folder, "before");
  assert.deepEqual(before.told.after, { castle: null, valley: null });
  assert.equal(before.told.arrivals, 0);
  assert.equal(written.length, 0);

  // In the hall: the castle's picture, not in the other page's memory, comes from the storage.
  g.play(toHall);
  const hall = await otherPage(g, folder, "hall");
  assert.deepEqual(hall.told.first, { castle: null, valley: null }, "the other page has no memory of the game's page");
  assert.equal(hall.told.after.castle?.width, LAND_PIXELS, "the castle's picture came from the storage");
  assert.equal(hall.told.after.castle?.key, g.views.land?.art.castle);
  assert.equal(hall.told.after.valley, null);
  assert.equal(hall.told.arrivals, 1, "and the panel was told to draw again, once");
  assert.ok(hall.told.seen > 0);

  // A load: the place kept before the walk comes back, and the picture is still found.
  const saved = g.save();
  const writesAtSave = written.length;
  for (const [frames, button] of kingAndLaboratory.slice(0, 6)) g.press(frames, button);
  g.restore(saved);
  g.press(30);
  const loaded = await otherPage(g, folder, "loaded");
  assert.equal(loaded.told.after.castle?.width, LAND_PIXELS, "after a load the castle's picture is found");
  assert.equal(loaded.told.after.castle?.key, g.views.land?.art.castle);

  // Out of the gate: both pictures, each under its own name.
  const fresh = new Live({ render: true, store });
  fresh.play(toHall);
  fresh.play(kingAndLaboratory);
  fresh.play(toValley);
  fresh.press(120);
  const gate = await otherPage(fresh, folder, "gate");
  assert.equal(gate.told.after.valley?.width, LAND_PIXELS, "the valley's picture came from the storage");
  assert.equal(gate.told.after.castle?.width, LAND_PIXELS, "and the castle's with it");
  assert.notEqual(gate.told.after.valley?.key, gate.told.after.castle?.key);
  assert.deepEqual(new Set(written.map((w) => w.key)), new Set([LAND_STORE.castle, LAND_STORE.valley]));
  // The game builds the picture again after the laboratory's stairs and after the gate; only moving
  // tiles differ, so each land was written once and no more.
  assert.deepEqual(
    written.slice(writesAtSave).map((w) => w.key),
    [LAND_STORE.castle, LAND_STORE.valley],
    "one picture a land on the way to the valley",
  );

  // A walk north uncovers land: more is seen, and no picture is written or read again for it.
  const writes = written.length;
  const sentBefore = JSON.stringify(fresh.views.land).length;
  for (let i = 0; i < 6; i++) fresh.press(40, "Up");
  const walked = await otherPage(fresh, folder, "walked");
  assert.ok(walked.told.seen > gate.told.seen, `more land is seen after the walk (${gate.told.seen} then ${walked.told.seen})`);
  assert.equal(written.length, writes, "walking writes no picture");
  assert.equal(walked.told.after.valley?.key, gate.told.after.valley?.key, "the same picture as before the walk");
  // What crosses with every look is small: the keys, the party's place and the seen squares as runs.
  const seenText = fresh.views.book.sheet?.land?.seen ?? "";
  assert.ok(
    sentBefore < 400 && seenText.length < 400,
    `a few hundred letters (${sentBefore} for the land, ${seenText.length} for what is seen)`,
  );
  assert.ok(writesAtSave >= 1);
  for (const w of written) assert.ok(w.bytes < 2_000_000, `a picture is under 2 MB (${w.bytes})`);
});

test("made up: while a newer picture is still being written, the other page keeps the one that is there", { skip }, async () => {
  const { folder, store } = folderStore();
  const g = new Live({ render: true, store });
  g.play(toHall);
  // The game's page has a newer picture of the castle whose bytes are not in the storage yet.
  const waiting = await otherPage(g, folder, "waiting", (views) => {
    views.land!.art.castle = "castle#newer.9";
  });
  assert.equal(waiting.told.after.castle?.width, LAND_PIXELS, "the castle is not left out");
  assert.equal(waiting.told.after.castle?.key, g.views.land?.art.kept?.castle, "it is the picture the storage holds");
});

test("a picture whose write failed is written again at the next picture, and found then", { skip }, async () => {
  const { folder, store, written } = folderStore(1);
  const g = new Live({ render: true, store });
  g.play(toHall);
  await new Promise((done) => setTimeout(done, 20));
  g.look();
  assert.equal(written.length, 0, "the first write failed");
  assert.equal(g.views.land?.art.kept?.castle, undefined, "and the views do not say it is there");
  // Down to the laboratory and back: the game builds the same land again.
  g.play(kingAndLaboratory);
  const again = await otherPage(g, folder, "again");
  assert.deepEqual(
    written.map((w) => w.key),
    [LAND_STORE.castle],
    "written at the next picture",
  );
  assert.equal(g.views.land?.art.kept?.castle, g.views.land?.art.castle);
  assert.equal(again.told.after.castle?.width, LAND_PIXELS, "and the other page finds it");
});

test("the castle's first write fails and the valley's does not: the castle is written again soon, without another picture of it", {
  skip,
}, async () => {
  const { folder, store, written } = folderStore(1);
  const g = new Live({ render: true, store });
  g.play(toHall);
  // No fade from here on: the game builds no further picture, and the party only stands.
  for (let i = 0; i < 12; i++) {
    g.press(60);
    g.look();
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.deepEqual(
    written.map((w) => w.key),
    [LAND_STORE.castle],
    "tried again within some seconds of play",
  );
  const soon = await otherPage(g, folder, "soon");
  assert.equal(soon.told.after.castle?.width, LAND_PIXELS, "and the other page has the castle");
});
