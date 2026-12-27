// Warriors of the Eternal Sun: what happens in the player's own game, noticed as it runs and sent to
// the companion as events (record.ts keeps them). It only looks at the machine.
//
// A new game, a save, a load, a conversation and a thing picked up are known by the game's own
// routine for each. Steps are taken from the party's place, and only while the game lets it walk.
//
// Every saved state carries the playthrough's tag. Here each run of play without a jump in time gets a tag
// of its own, which also counts what has happened in it: so a state says for certain which run it
// came from and how far that run had come (record.ts). Where the page does not offer that, the moment of
// play has to do.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { FACES, FOUND, WALKING, beside, cellOf, placeKey, sideOf, stairsBy, waysOut, whereIs } from "./places.ts";
import type { Where } from "./places.ts";
import { DUNGEON_X, DUNGEON_Y, PARTY, RECORD_BYTES, partyNews, partyView } from "./panels.ts";
import type { Follow } from "./panels.ts";

/** The one kind of event sent; `fields.did` says what happened. */
export const EVENT = "eternal_sun";

/** The part of work RAM a save holds, whole. */
export const SAVED = { at: 0x8c82, length: 0x702 };
/** ROM places: a new party begins; a save is written (d2 its slot); a load asks for its slot (a0); the load is in. */
const NEW_GAME = 0x17158;
/** The vertical interrupt, once a frame: until then nothing of the party has changed since the frame before. */
const INTERRUPT = 0x9e6;
const SAVE_DONE = 0x9a6a;
const LOAD_FROM = 0x9b10;
const LOAD_DONE = 0x9b16;
/** Somebody in the castle or the valley begins to speak (d6 four times their number), and a thing is picked up (d1 its type). */
const SPEAKS = 0xd350;
const PICKED_UP = 0x212ae;
/** Where slot 0 begins in the save memory, as the game counts it; the console's own bytes begin two earlier. */
const FIRST_SLOT = 11;

/** Frames the party must be seen in one place, standing or walking on, before its place counts, after a load, a new game or a stairway. */
const SETTLE = 10;
/** Frames the party must stay as it is before a gain, a level or a fall counts. */
const STEADY = 45;
/** $FF from the frame somebody begins to speak until they have done. */
const SPEAKING = 0x8f44;
/** Frames with nobody in the party after which the game is over: a lost party ends with the console starting again. */
const GONE = 60;

function hash(bytes: Uint8Array | Int32Array): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (const v of bytes) {
    a = Math.imul(a ^ v, 0x01000193);
    b = Math.imul(b + v, 0x5bd1e995) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/** What a slot of the save memory holds. */
export const slotBytes = (battery: Uint8Array, slot: number): Uint8Array =>
  battery.subarray(FIRST_SLOT + 2 + slot * SAVED.length).subarray(0, SAVED.length);
/** Where a new party stands. The game fills every slot at the first power-on with one that stands there, so loading such a slot misses no beginning. */
const START = 0x0a600f60;

/** One word for a moment of play: the party's square, its people, the story's marks, whether somebody speaks and what the floor has been seen of. Empty with nobody in the party. */
export function momentOf(ram: Uint8Array, at = whereIs(ram)): string {
  if (!at && !partyView(ram).length) return "";
  const seen = at?.kind === "floor" ? 2 * at.w * at.h : 0;
  const m = new Uint8Array(4 * RECORD_BYTES + 0x20 + ((seen + 11) & ~3));
  m.set(ram.subarray(PARTY, PARTY + 4 * RECORD_BYTES));
  // Not their exact places above ground, as the square says enough, nor the numbers their walking pictures go by.
  for (let i = 0; i < 4; i++) {
    m.fill(0, i * RECORD_BYTES + 0x20, i * RECORD_BYTES + 0x26);
    m[i * RECORD_BYTES + 0x74] = 0;
  }
  // The marks of what is done, without the ones that change while nothing happens.
  m.set(ram.subarray(0x8f52, 0x8f72), 4 * RECORD_BYTES);
  m.set(ram.subarray(FOUND, FOUND + seen), 4 * RECORD_BYTES + 0x20);
  m[m.length - 6] = ram[SPEAKING];
  if (at)
    m.set([1, at.kind === "land" ? 255 : at.floor, at.kind === "land" ? 0 : at.facing, cellOf(at) >> 8, cellOf(at) & 255], m.length - 5);
  return hash(new Int32Array(m.buffer)).slice(0, 11);
}

/**
 * A run of play as its tag tells it: a name no other run has; then how many squares the party has come onto
 * in it, and how many lines for the journal and marks for the map only the frame itself could tell. Last the frame the tag was made and a word for the moment then: an older version of the app
 * plays on under the same tag, and a state from there is not where the tag says.
 */
export interface Run {
  run: string;
  squares: number;
  lines: number;
  frame: number;
  word: string;
}
export const runOf = (tag: string | undefined): Run | null => {
  const m = /^(run[0-9a-z]{12})-([0-9a-z]+)-([0-9a-z]+)-([0-9a-z]+)-([0-9a-f]*)$/.exec(tag ?? "");
  const [squares, lines, frame] = (m ?? []).slice(2, 5).map((v) => Number.parseInt(v, 36));
  return m && { run: m[1], squares, lines, frame, word: m[5] };
};
/** A run's tag is made again after so many frames without a change. */
const SIGN_EVERY = 60;
const wordOf = (moment: string) => moment.slice(0, 5);
/** What a loaded state cannot tell again of what was before it. */
const ONLY_THEN = new Set(["heard", "took"]);
const newRun = () =>
  `run${[0, 1]
    .map(() =>
      Math.floor(Math.random() * 36 ** 6)
        .toString(36)
        .padStart(6, "0"),
    )
    .join("")}`;

/** What finds a moment of play again: its frame, its word and the party's square. */
function instant({ ram, rom }: Genesis, frame: number, known?: string): Record<string, string> {
  const at = whereIs(ram);
  return { at: String(frame), moment: known ?? momentOf(ram, at), ...squareOf(rom, at) };
}
/** The party's square, and above ground the floors whose stairs come out there. */
function squareOf(rom: Uint8Array | undefined, at: Where | null): Record<string, string> {
  if (!at) return { place: "" };
  const stairs = rom && at.kind === "land" ? stairsBy(rom, at.x, at.y).join() : "";
  return { place: placeKey(at), x: String(at.x), y: String(at.y), ...(stairs ? { stairs } : {}) };
}

/** Whether the party could have gone from one place to the other in one frame of walking. */
const near = (a: Where, b: Where): boolean =>
  placeKey(a) === placeKey(b) &&
  (a.kind === "land" && b.kind === "land"
    ? Math.abs(a.px - b.px) + Math.abs(a.py - b.py) <= 32
    : Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= 1);

export function ddWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  /** Where the party was last seen to stand. */
  let at: Where | null = null;
  /** What a frame has to tell, sent when all of it is seen: its last piece says so, for whoever keeps it. */
  let news: Record<string, string>[] = [];
  const send = (did: string, fields: Record<string, string> = {}) => void news.push({ did, place: at ? placeKey(at) : "", ...fields });

  // Noticed inside a frame, told after it.
  let begins = false;
  let saved = -1;
  let loading = -1;
  let loaded = -1;
  const heard: number[] = [];
  const picked: { type: number; cell: string }[] = [];
  machine.onExec(NEW_GAME, () => (begins = true));
  machine.onExec(SAVE_DONE, (m) => (saved = m.cpu.r[2] & 0xffff));
  machine.onExec(LOAD_FROM, (m) => (loading = ((m.cpu.r[8] & 0xffff) - FIRST_SLOT) / SAVED.length));
  machine.onExec(LOAD_DONE, () => (loaded = loading));
  machine.onExec(SPEAKS, (m) => void heard.push((m.cpu.r[6] & 0xffff) >> 2));
  machine.onExec(
    PICKED_UP,
    (m) =>
      void picked.push({
        type: m.cpu.r[1] & 0xffff,
        cell: u16(m.ram, 0xc6ca) === FACES ? `${u16(m.ram, DUNGEON_X) >> 3},${u16(m.ram, DUNGEON_Y) >> 3}` : "",
      }),
  );

  /** A game is under way: begun or loaded here, or found running in a saved state. */
  let playing = false;
  /** The moment has been told once, so that what comes after it is news. */
  let known = false;
  /** A save is always made above ground: after a load the floor in memory is still the old game's. */
  let landFirst = false;
  let steady = 0;
  let gone = 0;
  let spot: Where | null = null;
  let found: Uint16Array | null = null;
  let people: Follow[] = [];
  let experience = 0;
  let shown = "";
  let told = "";
  let quiet = 0;
  let land = -1;
  let moment = "";
  /** The last frame seen, to say how far play had come when a state is loaded. */
  let last = -1;
  /** A saved state was put in or the player rewound: where it is and what it left, not told yet; then what the frame shown by a rewind changed. */
  let back: Record<string, string>[] = [];
  /**
   * The moment the frame on screen began from, until `afterFrame` has seen that frame. Rewinding shows
   * frames that are never seen, and each runs a little on from the moment gone back to, with no button held.
   */
  let drawn: Record<string, string> | null = null;
  let rewound = false;
  machine.onExec(INTERRUPT, () => (drawn = instant(machine, machine.frame, machine.frame === last ? moment : undefined)));
  /** The party on hand came with that state, whole: what happens to it is news before it has walked. */
  let whole = false;
  let talking = 0;
  /** The run of play under way; `fresh` until its first frame has been seen, and where the party was last. */
  let run: Run = { run: "", squares: 0, lines: 0, frame: 0, word: "" };
  let fresh = true;
  let square = "";
  let signed = "";
  const sign = () => {
    const counts = [run.run, run.squares, run.lines, wordOf(moment)].join();
    if (counts === signed && machine.frame - run.frame < SIGN_EVERY) return;
    signed = counts;
    run.frame = machine.frame;
    run.word = wordOf(moment);
    feed.adopt?.([run.run, ...[run.squares, run.lines, run.frame].map((n) => n.toString(36)), run.word].join("-"));
  };
  const renew = () => {
    run = { run: newRun(), squares: 0, lines: 0, frame: -SIGN_EVERY, word: "" };
    fresh = false;
  };

  const forget = () => {
    square = "";
    begins = false;
    saved = loading = loaded = -1;
    heard.length = picked.length = 0;
    known = false;
    landFirst = false;
    at = null;
    steady = 0;
    spot = null;
    found = null;
    land = -1;
    shown = told = "";
    moment = "";
    back = [];
    whole = false;
    talking = 0;
  };

  const total = (ram: Uint8Array) => partyView(ram).reduce((n, m) => n + m.experience, 0);
  const whoIs = (ram: Uint8Array): Follow[] => partyView(ram).map((m) => ({ name: m.name, level: m.level, down: m.hp === 0 }));

  /** The party's levels, falls and experience: told once they have stood still, as the game shuffles its four records when somebody falls. */
  const party = (ram: Uint8Array) => {
    const members = partyView(ram);
    const now = members
      .map((m) => `${m.name}:${m.level}:${m.hp === 0}:${m.experience}`)
      .sort()
      .join();
    if (now !== shown) {
      shown = now;
      quiet = 0;
      return;
    }
    if (++quiet !== STEADY || !members.length) return;
    const before = people;
    people = whoIs(ram);
    const sum = total(ram);
    if (sum > experience) send("gained", { experience: String(sum - experience) });
    experience = sum;
    const { level, fell } = partyNews(before, people);
    for (const [who, to] of level) send("level", { who, level: String(to) });
    for (const who of fell) send("fell", { who });
    // The party as it is, for the record to compare: a state may be from between a gain and the telling of it.
    if (now !== told) send("people", { people: now });
    told = now;
  };

  /** What the game has marked as found since the last look. */
  const look = (ram: Uint8Array, here: Where) => {
    if (here.kind !== "floor") return;
    const n = here.w * here.h;
    found ??= new Uint16Array(n);
    const now = Uint16Array.from({ length: n }, (_, i) => u16(ram, FOUND + 2 * i));
    if (now.some((v) => v > 24 || (v & 15) > 8)) return;
    let cells = "";
    for (let i = 0; i < n; i++) {
      const v = now[i];
      if (v === found[i]) continue;
      found[i] = v;
      if (v) cells += `${cells ? "," : ""}${i}:${v}`;
    }
    if (cells) send("found", { place: placeKey(here), cells });
  };

  /** The squares beside the party that lead off its floor, by direction. */
  let exits: (number | undefined)[] = [];
  /** The stairs taken from the last place, as "place:cell". */
  const leftBy = (): string => {
    if (!at) return "";
    if (at.kind === "land") return `land:${cellOf(at)}`;
    const way = exits[at.facing] ?? exits[(at.facing + 2) & 3];
    return way === undefined ? "" : `${placeKey(at)}:${way}`;
  };

  const step = (ram: Uint8Array, here: Where) => {
    const key = placeKey(here);
    const cell = cellOf(here);
    const from = at && placeKey(at) === key ? at : null;
    const left = from ? "" : leftBy();
    exits = [];
    const fields: Record<string, string> = { place: key, cell: String(cell), ...(left ? { left } : {}) };
    if (here.kind === "floor") {
      fields.size = `${here.w}x${here.h}`;
      const last = from && from.kind === "floor" ? cellOf(from) : -1;
      const ways = waysOut(ram, here.w);
      exits = [0, 1, 2, 3].map((d) => {
        const to = beside(here.w, here.h, cell, d);
        return ways.includes(to) && sideOf(ram, here.w, here.h, cell, d) !== "w" ? to : undefined;
      });
      if (last < 0) {
        // The party came in by the way out beside it.
        const way = exits.find((c) => c !== undefined);
        if (way !== undefined) fields.way = String(way);
      } else {
        const d = [0, 1, 2, 3].find((q) => beside(here.w, here.h, last, q) === cell);
        if (d !== undefined && sideOf(ram, here.w, here.h, last, d) === "h") fields.hidden = `${last}:${d}`;
      }
    } else fields.land = String(here.land);
    send("step", fields);
  };

  return {
    afterFrame() {
      seeFrame();
      run.lines += news.filter((t) => ONLY_THEN.has(t.did) || t.hidden || t.left).length;
      sign();
      const last = news.at(-1);
      for (const told of news) feed.push(EVENT, told === last ? { ...told, last: "1" } : told);
      news = [];
    },
    reset() {
      forget();
      fresh = true;
      // A saved state or a rewind may have come from any moment: the next one with a party in it is play.
      playing = true;
      const now = instant(machine, machine.frame);
      // After a rewind one frame more has run than was gone back to.
      const from = drawn && Number(drawn.at) === machine.frame - 1 ? drawn : now;
      rewound = from !== now;
      drawn = null;
      moment = now.moment;
      if (!moment || !from.moment) return;
      whole = true;
      people = whoIs(machine.ram);
      experience = total(machine.ram);
      back = [{ ...from, until: String(last) }, ...(from.moment === moment ? [] : [now])];
    },
  };

  function seeFrame(): void {
    const ram = machine.ram;
    last = machine.frame;
    drawn = null;
    // The tag a loaded state brought is known only now: it says where the state is from.
    const came = feed.tag;
    let begun = fresh;
    if (fresh) {
      renew();
      // A new console, as after Reset game: the page may still show the game before.
      if (!back.length) send("ended");
    }
    if (back.length && feed.adopt && came) {
      const [from] = back;
      from.tag = came;
      // The word of a rewind's moment is taken in the frame after it, which now and then is a little too late.
      const own = runOf(came);
      if (own && (Number(from.at) - own.frame > SIGN_EVERY || (!rewound && own.word !== wordOf(from.moment)))) from.elsewhere = "1";
    }
    for (const told of back) send(told === back[0] ? "back" : "moment", told);
    back = [];
    if (begins) {
      forget();
      playing = true;
      gone = 0;
      renew();
      begun = true;
      send("new");
    }
    if (loaded >= 0) {
      const slot = loaded;
      forget();
      playing = true;
      landFirst = true;
      renew();
      begun = true;
      const bytes = slotBytes(machine.battery ?? new Uint8Array(0), slot);
      send("loaded", { slot: String(slot), sum: hash(bytes), ...(u32(bytes, PARTY + 0x20 - SAVED.at) === START ? { start: "1" } : {}) });
    }
    if (!playing) {
      heard.length = picked.length = 0;
      saved = -1;
      return;
    }
    gone = !(known || whole) || partyView(ram).length ? 0 : gone + 1;
    if (gone === GONE) {
      forget();
      playing = false;
      send("ended");
      return;
    }
    const seen = whereIs(ram);
    const here = seen && (seen.kind === "land" || !landFirst) ? seen : null;
    // Told at every change, in menus and fights too: a state may be saved at any frame.
    const m = momentOf(ram, seen);
    if (m && m !== moment) {
      const now = seen ? `${placeKey(seen)} ${cellOf(seen)}` : square;
      if (!begun && square && now !== square) run.squares++;
      square = now;
      send("moment", { moment: m, ...squareOf(machine.rom, seen) });
    }
    moment = m;
    if (saved >= 0) {
      send("saved", { slot: String(saved), sum: hash(slotBytes(machine.battery ?? new Uint8Array(0), saved)) });
      saved = -1;
    }
    if (!here || ram[WALKING] !== 0xff) {
      if (known || whole) happenings(ram);
      // Gone back to a talk or a menu: the map need not wait for its end.
      if (whole && !known && here && ++talking === SETTLE) send("here");
      heard.length = picked.length = 0;
      return;
    }
    // One step moves the party a little way; anything else is a new place that has to hold for a moment first.
    if (!known || !at || placeKey(at) !== placeKey(here) || (here.kind === "land" && !near(at, here))) {
      steady = spot && near(spot, here) ? steady + 1 : 0;
      spot = here;
      if (steady < SETTLE) {
        if (whole) happenings(ram);
        return;
      }
      steady = 0;
    }
    if (!known) {
      known = true;
      landFirst = false;
      if (!whole) {
        people = whoIs(ram);
        experience = total(ram);
      }
      send("here");
    }
    const moved = !at || placeKey(at) !== placeKey(here) || cellOf(at) !== cellOf(here);
    if (at && placeKey(at) !== placeKey(here)) found = null;
    if (moved) step(ram, here);
    at = here;
    if (here.kind === "land" && here.land !== land) {
      land = here.land;
      send("land", { land: String(land) });
    }
    if (moved || machine.frame % 8 === 0) look(ram, here);
    happenings(ram);
  }

  function happenings(ram: Uint8Array) {
    party(ram);
    for (const who of heard) send("heard", { who: String(who) });
    const here = at ?? whereIs(ram);
    for (const { type, cell } of picked) send("took", { place: here ? placeKey(here) : "", type: String(type), cell });
    heard.length = picked.length = 0;
  }
}
