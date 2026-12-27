// Warriors of the Eternal Sun: the player's own Rewind, held and let go in the running game, brings back
// the map, the journal and the goals of the moment gone back to and nothing of any other. Buttons from
// power-on; needs a ROM in the library. The last tests are about what is kept, on made-up play.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { panelSetup } from "../../../standalone/pagehost.ts";
import { allSilverRooms, firstLook, kingAndLaboratory, saveGame1, titleLoadGame2, toHall, toSilverRooms, toValley } from "../bot/castle.ts";
import { MapBook } from "../companion.ts";
import { whereIs } from "../places.ts";
import { PlayRecord } from "../record.ts";
import { EVENT } from "../watch.ts";
import { Live, found } from "./live.ts";
import type { Presses, Saved } from "./live.ts";

const skip = found ? false : "no ROM found";

/** All there is to see of a game: the squares of every place, the journal, the goals, the pins. */
function all(live: Live) {
  const book = live.look();
  const cells: string[] = [];
  for (const { key } of book.places) {
    live.logic.act!({ look: key });
    const sheet = live.look().sheet!;
    for (const q of sheet.squares) if (q.how === "walked" && key !== "land") cells.push(`${key} ${q.x + sheet.left},${q.y + sheet.top}`);
    // The valley's sheet is a window on the land; its squares are counted whole.
    if (key === "land") cells.push(`land ${sheet.walked}`);
  }
  live.logic.act!({ look: null });
  return {
    cells: cells.sort(),
    journal: book.journal.map((j) => j.text),
    goals: book.goals.map((g) => `${g.done} ${g.text}`),
    partial: book.partial,
  };
}
type All = ReturnType<typeof all>;

const flat = (presses: Presses) => presses.flatMap(([n, b]) => new Array<string>(n).fill(b));

/** Walks, and keeps what was true at every frame of it. */
class Walk {
  readonly truth = new Map<number, All>();
  readonly live: Live;
  constructor(live: Live) {
    this.live = live;
    this.truth.set(live.machine.frame, all(live));
  }
  on(buttons: string[]): void {
    for (const b of buttons) {
      const [told, was] = [this.live.told.length, this.truth.get(this.live.machine.frame)!];
      this.live.press(1, b);
      const news = this.live.told.slice(told).some((t) => t.did !== "moment");
      // Nothing is shown in the first moments after a state is loaded: what was true still is.
      this.truth.set(this.live.machine.frame, news && this.live.look().on ? all(this.live) : was);
    }
  }
}

/** The steps told since, which may be on the map besides what belongs to the moment gone back to. */
const steps = (live: Live, from: number) => live.told.slice(from).filter((t) => t.did === "step").length;

/** Holds Rewind, lets go, and looks at every frame: the moment's own map, journal and goals, whole, and nothing else but steps taken since. */
function back(walk: Walk, frames: number, full: boolean, held: string, name: string) {
  const { live, truth } = walk;
  const told = live.told.length;
  const to = live.rewind(frames, full);
  const own = truth.get(to)!;
  assert.ok(own, `${name}: the moment is on this walk`);
  let shown = 0;
  let somewhere = 0;
  for (let i = 0; i < 12; i++) {
    live.press(2, held);
    if (whereIs(live.machine.ram)) somewhere++;
    if (!live.look().on) continue;
    shown++;
    const now = all(live);
    const more = steps(live, told);
    const count = (a: All) => a.cells.reduce((n, c) => n + (c.startsWith("land ") ? Number(c.slice(5)) : 1), 0);
    const below = (a: All) => a.cells.filter((c) => !c.startsWith("land "));
    assert.deepEqual(
      below(own).filter((c) => !now.cells.includes(c)),
      [],
      `${name} to ${to}: squares missing`,
    );
    assert.ok(count(now) >= count(own), `${name} to ${to}: ${count(now)} squares of ${count(own)}`);
    assert.ok(count(now) <= count(own) + more, `${name} to ${to}: ${count(now)} squares, ${count(own)} and ${more} since`);
    assert.deepEqual(now.journal.slice(0, own.journal.length), own.journal, `${name} to ${to}: the journal`);
    if (!more) assert.deepEqual([now.journal, now.goals], [own.journal, own.goals], `${name} to ${to}: the journal and goals`);
    assert.equal(now.partial, own.partial, `${name} to ${to}: whether some is missing`);
  }
  // On a stairway the party is nowhere for a while.
  assert.ok(shown > 3 || somewhere < 10, `${name} to ${to}: shown ${shown} times`);
}

/** Along a way, again and again: go back a little or a lot, standing or walking on, and then on along the way from where it was. */
function along(live: Live, way: string[], every: number, name: string) {
  const walk = new Walk(live);
  let tries = 0;
  for (let i = 0; i < way.length; ) {
    for (const end = Math.min(way.length, i + every); i < end; i++) walk.on([way[i]]);
    const here = live.save();
    // Rewound from a walk that is still in the history: a little at the first speed, or far at the full one.
    const full = tries % 3 === 2;
    back(walk, full ? 150 : 5 + ((tries * 11) % 60), full, ["", "Up", "Right"][tries % 3], `${name}, try ${tries}`);
    tries++;
    live.restore(here);
    // The history starts again here: some way is walked before the next.
    walk.truth.set(live.machine.frame, walk.truth.get(live.machine.frame) ?? all(live));
  }
  return tries;
}

test("Rewind above ground, walking and standing, brings back its own moment", { skip }, () => {
  const live = new Live({ rewind: true });
  live.play(toHall);
  live.press(30);
  assert.ok(along(live, [...flat(kingAndLaboratory.slice(0, 40)), ...flat([[30, ""]])], 67, "the castle") > 10);
});

test("Rewind in the cellar and over its stairs brings back its own moment", { skip }, () => {
  const live = new Live({ rewind: true });
  live.play(toHall);
  assert.ok(along(live, [...flat(toSilverRooms), ...flat(allSilverRooms.slice(0, 30))], 73, "the cellar") > 10);
});

test("Rewind in the valley brings back its own moment", { skip }, () => {
  const live = new Live({ rewind: true });
  live.play(toHall);
  live.play(kingAndLaboratory);
  live.play(toValley);
  assert.match(live.look().journal.at(-1)!.text, /valley/);
  assert.ok(
    along(
      live,
      flat([
        [150, "Up"],
        [60, ""],
        [150, "Right"],
        [150, "Down"],
        [90, "Left"],
      ]),
      61,
      "the valley",
    ) > 8,
  );
});

test("one rewind after another, without a state between, each brings back its own moment", { skip }, () => {
  const live = new Live({ rewind: true });
  live.play(toHall);
  live.press(30);
  const way = flat(toSilverRooms);
  let own = all(live);
  const saved: [Saved, All][] = [];
  for (let i = 0; i < 8; i++) {
    const walk = new Walk(live);
    walk.on(way.slice(i * 40, i * 40 + 60));
    back(walk, 21 + 4 * i, i % 2 === 1, i % 2 ? "Down" : "", `rewind ${i}`);
    own = all(live);
    // And once more, for a state saved in the very moment it was let go.
    const now = live.rewind(3 + 2 * i);
    assert.ok(now < live.machine.frame);
    const state = live.save();
    live.press(24);
    own = all(live);
    saved.push([state, own]);
  }
  assert.equal(own.partial, false);
  for (const [state, there] of saved.reverse()) {
    live.restore(state);
    live.press(24);
    assert.deepEqual(all(live), there, "a state saved as the rewind ended");
  }
});

test("the app closed on one way and another way walked from the same state: a rewind shows the second, whichever is which", {
  skip,
}, () => {
  const start = new Live();
  start.play(toHall);
  start.press(30);
  const state = start.save();
  const ways = {
    "to the cellar": [...flat(toSilverRooms), ...flat(allSilverRooms.slice(0, 40))],
    "to the king": flat(kingAndLaboratory).slice(0, 1400),
  };
  for (const [first, second] of [
    ["to the cellar", "to the king"],
    ["to the king", "to the cellar"],
  ] as const) {
    const one = new Live({ kept: JSON.parse(JSON.stringify(start.kept)) });
    one.press(5);
    one.restore(state);
    const length = 600;
    for (const b of ways[first].slice(0, length)) one.press(1, b);
    const closed = all(one);
    const kept = JSON.stringify(one.kept);
    let tries = 0;
    // Let go before, at and after the frame the first way was closed on.
    for (let stop = length - 90; stop < Math.min(ways[second].length, length + 420); stop += 73) {
      const two = new Live({ kept: JSON.parse(kept), rewind: true });
      two.press(5);
      two.restore(state);
      two.press(12);
      const walk = new Walk(two);
      walk.on(ways[second].slice(0, stop));
      assert.notDeepEqual(walk.truth.get(two.machine.frame)!.cells, closed.cells);
      back(walk, 40, tries % 2 === 1, "", `closed ${first}, then ${second}, ${stop} frames`);
      tries++;
    }
    assert.ok(tries >= 5, `${tries} tries`);
  }
});

test("after a rewind the game's own save, a saved state and a restart keep the map that was on screen", { skip }, () => {
  const live = new Live({ rewind: true });
  for (const part of [toHall, toSilverRooms, firstLook]) live.play(part);
  const walk = new Walk(live);
  // The words on screen away, and on through the castle: Rewind is let go in the middle of a step.
  walk.on([...flat([[4, "A"]]), ...flat([[60, ""]]), ...flat([[44, "Right"]])]);
  back(walk, 17, false, "", "before the save");
  live.press(60);
  const own = all(live);
  assert.ok(own.cells.length > 4, own.cells.join());
  const state = live.save();
  const kept = JSON.stringify(live.kept);
  // No words to put away this time.
  live.play(saveGame1.slice(3));
  assert.ok(live.told.some((t) => t.did === "saved"));
  live.power();
  live.play(titleLoadGame2.filter((_, i) => i !== 11 && i !== 12));
  assert.deepEqual(all(live), own, "the game's own save, after power off");
  const fresh = new Live({ kept: JSON.parse(kept) });
  fresh.press(5);
  fresh.restore(state);
  fresh.press(40);
  assert.deepEqual(all(fresh), own, "the saved state, after a restart");
});

// What is kept.

const event = (frame: number, kind: string, fields: Record<string, string>): HookEvent =>
  ({ frame, kind, fields, data: new Uint8Array(0) }) as HookEvent;

/** A session of play on made-up events, looked at as the page does. */
function session(book: MapBook, tag: string) {
  let frame = 0;
  const say = (did: string, fields: Record<string, string> = {}) => book.event(event(frame, EVENT, { did, place: "", ...fields }));
  book.event(event(1, "campaign", { id: tag }));
  return {
    say,
    frame: () => frame,
    step: (cell: number) => {
      frame += 16;
      const place = { place: "24", x: String(cell % 16), y: String(cell >> 4) };
      say("moment", { moment: `m${cell}`, ...place });
      say("step", { ...place, cell: String(cell), size: "16x16" });
      book.observe(new Uint8Array(0x10000), frame);
    },
    back: (to: number, cell: number) => {
      frame = to;
      book.event(event(to, "jump", {}));
      say("back", { at: String(to), moment: `m${cell}`, until: "0", place: "24", x: String(cell % 16), y: String(cell >> 4) });
      say("here");
    },
  };
}
const walked = (book: MapBook) => [...(book.record.line.places.get("24")?.walked ?? [])];
function shelf(files: Record<string, string> = {}) {
  const held = new Map(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v) as Uint8Array]));
  const wrote: [string, number][] = [];
  const store = {
    get: async (k: string) => held.get(k) ?? null,
    set: async (k: string, v: Uint8Array) => {
      held.set(k, v);
      wrote.push([k, v.length]);
    },
    keys: async () => [...held.keys()],
    unreadable: () => {},
  } as never;
  const text = (k: string) => (held.has(k) ? new TextDecoder().decode(held.get(k)) : undefined);
  return {
    wrote,
    text,
    open: async () => new MapBook(await panelSetup(store, null)),
    files: () => Object.fromEntries([...held.keys()].map((k) => [k, text(k)!])),
  };
}

test("closed in the middle of a walk, no more than the last second is lost, and the panel says so", async () => {
  const disk = shelf();
  const p = session(await disk.open(), "a");
  p.say("new");
  p.say("here");
  for (let i = 0; i < 200; i++) p.step(i);
  await null;
  const again = await disk.open();
  session(again, "a").back(p.frame(), 199);
  assert.ok(walked(again).length >= 196, `${walked(again).length} of 200`);
  assert.equal(again.record.partial, walked(again).length < 200);
  // The same frame, but too far off for the moments that may be lost.
  const other = await disk.open();
  session(other, "a").back(p.frame(), 120);
  assert.deepEqual(walked(other), []);
});

test("hours of play are kept small, and the whole of it is hardly ever written", async () => {
  const disk = shelf();
  const book = await disk.open();
  const p = session(book, "a");
  p.say("new");
  p.say("here");
  // A step every 16 frames without a rest.
  const hours = 2;
  for (let i = 0; i < hours * 60 * 200; i++) p.step((i * 7) % 256);
  await null;
  const whole = disk.wrote.filter(([k]) => k === "record.json");
  const latest = disk.wrote.filter(([k]) => k === "latest.json");
  const perHour = Math.max(...whole.map(([, n]) => n)) / hours;
  assert.ok(perHour < 120_000, `${perHour} bytes an hour`);
  assert.ok(whole.length <= p.frame() / 3600 + 2, `${whole.length} times whole`);
  assert.ok(Math.max(...latest.map(([, n]) => n)) < 20_000, "the other file stays small");
});

test("a very long game stays far below what the app takes, and only its oldest states are let go", () => {
  const r = new PlayRecord();
  const say = (frame: number, did: string, fields: Record<string, string> = {}) =>
    r.event(event(frame, EVENT, { did, place: "", ...fields }));
  let frame = 2;
  const cell = (n: number) => ({ place: "24", cell: String(n), size: "16x16" });
  // Forty sessions, 480,000 changes of moment.
  for (let i = 0; i < 40; i++) {
    r.event(event(1, "campaign", { id: `t${i}` }));
    frame = 100;
    if (i) say(frame, "loaded", { slot: "0", sum: `s${i - 1}` });
    else say(frame, "new");
    say(frame + 1, "step", cell(i));
    for (let k = 0; k < 12000; k++) say((frame += 16), "moment", { moment: `${i}/${k}` });
    say(frame + 1, "saved", { slot: "0", sum: `s${i}` });
  }
  assert.ok(JSON.stringify(r.save()).length < 3_500_000);
  const at = (tag: string, k: number, i: number) => {
    const q = new PlayRecord();
    q.load(JSON.parse(JSON.stringify(r.save())));
    q.event(event(1, "jump", {}));
    q.event(event(1, "campaign", { id: tag }));
    q.event(event(1, EVENT, { did: "back", at: String(100 + 16 * (k + 1)), until: "0", place: "", moment: `${i}/${k}` }));
    return [[...(q.line.places.get("24")?.walked ?? [])].length, q.partial];
  };
  assert.deepEqual(at("t39", 11000, 39), [40, false]);
  assert.deepEqual(at("t20", 5000, 20), [21, false]);
  assert.deepEqual(at("t0", 5, 0), [0, true], "the oldest: nothing, and it says so");
});

test("beside a file that cannot be read a new record is begun, kept and found again", async () => {
  const good = shelf();
  const p = session(await good.open(), "a");
  p.say("new");
  p.say("here");
  for (const cell of [1, 2, 3]) p.step(cell);
  p.say("saved", { slot: "0", sum: "x" });
  await null;
  const files = good.files();
  assert.deepEqual(Object.keys(files).sort(), ["latest.json", "record.json"]);
  const half = (s: string) => s.slice(0, s.length >> 1);
  for (const [name, spoilt] of Object.entries({
    "a later version": { "record.json": JSON.stringify({ version: 9 }) },
    "an earlier one": { "record.json": files["record.json"].replace('"version":3', '"version":1') },
    "half written": { ...files, "record.json": half(files["record.json"]) },
    "the second file half written": { ...files, "latest.json": half(files["latest.json"]) },
    "the second file of a later version": { ...files, "latest.json": JSON.stringify({ version: 9 }) },
  })) {
    const disk = shelf(spoilt as Record<string, string>);
    const book = await disk.open();
    const q = session(book, "b");
    // What the good half holds is still there.
    q.say("loaded", { slot: "0", sum: "x" });
    q.say("here");
    if (name.startsWith("the second")) assert.deepEqual(walked(book), [1, 2, 3], name);
    else assert.deepEqual([walked(book), book.record.partial], [[], true], name);
    q.step(9);
    assert.equal(book.observe(new Uint8Array(0x10000), 1e6).unread, true, name);
    q.say("saved", { slot: "1", sum: "y" });
    await null;
    for (const [file, text] of Object.entries(spoilt)) assert.equal(disk.text(file), text, `${name}: ${file} is left as it was`);
    const later = await disk.open();
    session(later, "c").say("loaded", { slot: "1", sum: "y" });
    assert.ok(walked(later).includes(9), `${name}: the new record is found`);
    assert.equal(later.observe(new Uint8Array(0x10000), 1).unread, false, `${name}: said once`);
  }
});

test("a second file that is not of this record is left out", () => {
  const r = new PlayRecord();
  const say = (frame: number, did: string, fields: Record<string, string> = {}) =>
    r.event(event(frame, EVENT, { did, place: "", ...fields }));
  r.event(event(1, "campaign", { id: "a" }));
  say(2, "new");
  say(20, "step", { place: "24", cell: "5", size: "16x16", moment: "a" });
  const whole = JSON.parse(JSON.stringify(r.save()));
  r.saved();
  say(40, "step", { place: "24", cell: "6", size: "16x16", moment: "b" });
  const latest = JSON.parse(JSON.stringify(r.latest()));
  const read = (l: unknown) => {
    const q = new PlayRecord();
    assert.equal(q.load(whole, l), true);
    return [...q.line.places.get("24")!.walked];
  };
  assert.deepEqual(read(latest), [5, 6]);
  for (const wrong of [
    { now: 99 },
    { tag: "b" },
    { from: 7 },
    { version: 4 },
    { entries: [9, latest.entries[1]] },
    { entries: [0, latest.entries[1]] },
  ])
    assert.deepEqual(read({ ...latest, ...wrong }), [5], JSON.stringify(wrong).slice(0, 60));
});
