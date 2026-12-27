// Buck Rogers: Countdown to Doomsday: what happens in the player's own game, noticed frame by
// frame and sent to the companion as events (record.ts keeps them). It only reads the machine.
//
// Everything is judged while the game itself runs (facts.ts `inGame`): behind the title the game
// unpacks each saved game into the same memory to check it, and nothing of that may be taken for
// play. A save or a restore is known by its traffic with the save memory. The save is named by the
// number of its slot, as the game's own menu shows it then, and the game's own check sums of the saved
// state, which it leaves in work RAM both times. The sums alone would not do: a team that walks round
// and comes back to the same spot saves the same bytes again.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import {
  AREA,
  BY_SQUARES,
  COLUMN,
  CREDITS,
  FIGHT_RESULT,
  LAST_AREA,
  MAP,
  ROW,
  SAVE_SLOT,
  SAVE_SUMS,
  SAVE_SUMS_LENGTH,
  SCREEN,
  Screen,
  foes,
  inGame,
  onSquare,
  partRects,
  settled,
  sidesOf,
  team,
  teamKey,
  underWay,
  waiting,
} from "./facts.ts";
import type { Rect } from "./facts.ts";
import { u32 } from "../shared/bytes.ts";
import { MARKS, crossing, markSet, placeOf } from "./story.ts";

/** The one kind of event sent; `fields.did` says what happened. */
export const EVENT = "buck_rogers";

/** Bytes written in one go from which it is a save, and read (none written) from which it is a restore. */
const SAVE_WRITES = 100;
const LOAD_READS = 100;
/** Quiet frames that end the traffic. */
const QUIET = 2;
/** Frames the screen after a fight must stand before a fight that left foes standing is judged by its result. */
const JUDGED_AFTER = 20;

export const SIDE_LETTER = { open: "o", wall: "w", door: "d" } as const;
export const partKey = (rects: readonly Rect[]): string => rects.map((r) => r.map((v) => v.toString(16)).join("")).join("-");

/** The place and the square's sides, as the events carry them. */
export function squareFields(ram: Uint8Array): Record<string, string> | null {
  const rects = partRects(ram);
  const place = placeOf(ram, ram[MAP], partKey(rects));
  if (!place) return null;
  const x = ram[COLUMN];
  const y = ram[ROW];
  if (x > 15 || y > 15) return null;
  return {
    key: place.key,
    title: place.title,
    x: String(x),
    y: String(y),
    sides: sidesOf(ram, x, y, rects)
      .map((s) => SIDE_LETTER[s])
      .join(""),
  };
}

/** The area, as the events carry it; `open` where there is no floor plan, `fresh` where the plan is another one on every visit. */
function areaFields(ram: Uint8Array): Record<string, string> | null {
  const place = placeOf(ram, ram[MAP], partKey(partRects(ram)));
  return (
    place && {
      area: ram[AREA].toString(16),
      title: place.title,
      ...(place.fresh ? { fresh: ram[MAP].toString(16) } : {}),
      ...(place.plan ? {} : { open: "1" }),
    }
  );
}

/** The parts of work RAM that stay as they are while nothing happens, and change with everything that does: what a save holds, the team and its foes, and two buffers that keep a trace of the last steps. */
const STILL: readonly [number, number][] = [
  [0x96f4, 0xa0f8],
  [0xba68, 0xca20],
  [0x14a0, 0x14d4],
  [0x2cfc, 0x2d64],
];
/** And, only while the game waits for a step: what the last calls left on the stack, and a count of the walk. They tell apart ways that came to the same square. */
const TRACE: readonly [number, number][] = [
  [0xb0ac, 0xb0b0],
  [0xfe98, 0xff44],
];

function hash(ram: Uint8Array, parts: readonly [number, number][]): string {
  const words = new Uint32Array(ram.byteOffset % 4 ? ram.slice().buffer : ram.buffer, ram.byteOffset % 4 ? 0 : ram.byteOffset, 0x4000);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (const [from, to] of parts)
    for (let i = from >> 2; i < to >> 2; i++) {
      a = Math.imul(a ^ words[i], 0x01000193);
      a ^= a >>> 15;
      b = Math.imul(b + words[i], 0x5bd1e995) ^ (b >>> 13);
    }
  return ((a ^ b) >>> 0).toString(36);
}

/** Which moment of play the machine is at, on any screen: one word for what happened up to now and, after a dot, how the team came to stand where it waits. */
export const momentOf = (ram: Uint8Array): string => hash(ram, STILL) + (waiting(ram) ? `.${hash(ram, TRACE)}` : "");

/** The parts of `STILL` that no roll of the dice changes: all but how many foes are met, and who stands in the fight and how. */
const GROUND: readonly [number, number][] = [
  [0x96f4, 0x9e70],
  [0x9e74, 0xa0f8],
  [0xba68, 0xc118],
  [0x14a0, 0x14d4],
  [0x2cfc, 0x2d64],
];
/** What a fight, or the meeting that leads to it, stands on: the same however its dice fall. */
export const groundOf = (ram: Uint8Array): string => hash(ram, GROUND);

/** The team's place and progress as one number: two moments of play with the same one hold the same story. */
export function stateOf(ram: Uint8Array): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v & 0xffff), 0x01000193);
    h = Math.imul(h ^ (v >>> 16), 0x01000193);
  };
  mix(ram[AREA]);
  mix(ram[MAP]);
  mix(ram[ROW] * 16 + ram[COLUMN]);
  mix(u32(ram, CREDITS));
  for (const m of MARKS) mix(markSet(ram, m) ? 1 : 0);
  mix(teamKey(ram));
  return h >>> 0;
}

/**
 * All that is so in a frame and that a panel tells of, but for what the team owns: the area, the floor plan, the
 * square, the story's scenes, who is in the team, and how a fight stands. While it stays the same, nothing
 * has happened that the record would lack; record.ts `wentOn` compares its parts.
 */
export function shownIn(ram: Uint8Array): string {
  const place = placeOf(ram, ram[MAP], partKey(partRects(ram)))?.key ?? "";
  const people = team(ram).map((m) => `${m.name}:${m.level}:${m.condition === "dead" ? 1 : 0}`);
  const over = ram[SCREEN] === Screen.afterFight;
  const won = over && ram[FIGHT_RESULT] === 0 && foes(ram).length === 0;
  const doing =
    ram[SCREEN] === Screen.fight
      ? `fight:${foes(ram, true).join(", ")}`
      : won && foes(ram, true).length
        ? `won:${foes(ram, true).join(", ")}`
        : over
          ? "over"
          : "";
  const [last, next] = [ram[LAST_AREA].toString(16), ram[AREA].toString(16)];
  return [
    // On the way from one area to the next, both.
    last === next ? last : `${last}>${next}`,
    place,
    `${ram[COLUMN]},${ram[ROW]}`,
    MARKS.filter((m) => markSet(ram, m))
      .map((m) => m.id)
      .join(),
    people.join(),
    doing,
  ].join("|");
}

export function buckWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  const send = (did: string, fields: Record<string, string> = {}) => {
    // A state that was put in is told of as it was before a frame ran.
    feed.push(EVENT, { did, ...(underWay(machine.ram) ? { shown: shownIn(machine.ram) } : {}), ...fields });
  };

  // Save memory.
  let writes = machine.batteryWrites;
  let reads = machine.batteryReads;
  let wrote = 0;
  let read = 0;
  let quiet = 0;
  let slot = "";

  // Play. `playing` is false behind the title and menus; `known` is false until the state now has been looked at once.
  let playing = false;
  let known = false;
  let marks = new Set<string>();
  /** A state was put in from the midst of a scene: what the scene has marked by then may not have been told. */
  let midst = false;
  let members = new Map<string, { level: number; dead: boolean }>();
  let membersKey = -1;
  let area = 0;
  let square = "";
  let at: { key: string; x: number; y: number } | null = null;
  let fight: { foes: string[]; stood: number } | null = null;
  /** A game is under way that the companion knows of, so its moments are told. */
  let live = false;
  let moment = "";
  /** The last frame seen, to say how far play had come when a state is loaded. */
  let last = 0;
  /** A saved state was put in or the player rewound: which moment that is, not told yet. */
  let back: Record<string, string> | null = null;

  const forget = () => {
    writes = machine.batteryWrites;
    reads = machine.batteryReads;
    wrote = read = quiet = 0;
    playing = known = midst = false;
    live = false;
    moment = "";
    back = null;
    fight = null;
    at = null;
    square = "";
  };

  const saveMemory = () => {
    const w = machine.batteryWrites - writes;
    const r = machine.batteryReads - reads;
    writes = machine.batteryWrites;
    reads = machine.batteryReads;
    if (w || r) {
      const digit = machine.ram[SAVE_SLOT] - 0x30;
      slot = digit >= 1 && digit <= 4 ? String(digit) : "";
      wrote += w;
      read += r;
      quiet = 0;
      return;
    }
    if ((!wrote && !read) || ++quiet < QUIET) return;
    const sums = [...machine.ram.subarray(SAVE_SUMS, SAVE_SUMS + SAVE_SUMS_LENGTH)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const save = `${slot}:${sums}`;
    if (wrote >= SAVE_WRITES) send("saved", { save });
    else if (wrote === 0 && read >= LOAD_READS) {
      send("restored", { save });
      known = false;
      live = true;
    }
    wrote = read = quiet = 0;
  };

  const story = (ram: Uint8Array, quietly: boolean) => {
    const now = new Set<string>();
    for (const m of MARKS) {
      if (!markSet(ram, m)) continue;
      now.add(m.id);
      if (!quietly && !midst && !marks.has(m.id)) send("mark", { id: m.id });
    }
    marks = now;
    if (quietly || !midst) return;
    midst = false;
    send("marks", { marks: [...marks].join() });
  };

  const people = (ram: Uint8Array, quietly: boolean) => {
    const key = teamKey(ram);
    if (key === membersKey && !quietly) return;
    membersKey = key;
    const now = new Map(team(ram).map((m) => [m.name, { level: m.level, dead: m.condition === "dead" }]));
    if (now.size === 0) return;
    if (!quietly) {
      for (const [who, m] of now) {
        const before = members.get(who);
        if (!before) send("joined", { who });
        else {
          if (m.level > before.level) send("level", { who, level: String(m.level) });
          if (m.dead && !before.dead) send("died", { who });
        }
      }
      for (const who of members.keys()) if (!now.has(who)) send("left", { who });
    }
    members = now;
  };

  let state = -1;
  const step = (ram: Uint8Array) => {
    const here = squareFields(ram);
    if (!here) return;
    const x = Number(here.x);
    const y = Number(here.y);
    // The square's script may move the party about; only a square walked onto from the last one counts then.
    if (!waiting(ram) && !(at && at.key === here.key && Math.abs(at.x - x) + Math.abs(at.y - y) === 1)) return;
    const now = JSON.stringify(here);
    const then = state;
    state = stateOf(ram);
    if (now !== square) {
      square = now;
      at = { key: here.key, x, y };
      send("square", { ...here, state: String(state) });
    } else if (state !== then) send("state", { state: String(state) });
  };

  const play = (ram: Uint8Array) => {
    if (!inGame(ram)) {
      playing = false;
      fight = null;
      return;
    }
    if (!playing) {
      playing = true;
      // Out of a menu with no area opened yet: a new game begins.
      if (ram[LAST_AREA] === 0) {
        send("new");
        known = false;
      }
    }
    if (!known) {
      known = live = true;
      // Which moment of play this is, for a record that has to find it again (record.ts).
      state = stateOf(ram);
      send("here", { state: String(state) });
      news(ram);
      if (area) enter(ram, area, area);
      return;
    }

    const screen = ram[SCREEN];
    if (screen === Screen.fight) {
      const against = foes(ram);
      if (!fight) fight = { foes: against, stood: 0 };
      else if (fight.foes.length === 0) fight.foes = against;
      fight.stood = 0;
    } else if (fight && screen === Screen.afterFight) {
      // With nobody to fight, the game only hands out what was found. A lost team leaves its foes standing.
      const over = ++fight.stood === 1 && ram[FIGHT_RESULT] === 0 && foes(ram).length === 0;
      if (fight.foes.length && over) {
        send("won", { foes: fight.foes.join(", ") });
        fight.foes = [];
      } else if (fight.foes.length && fight.stood === JUDGED_AFTER && ram[FIGHT_RESULT] !== 0)
        send("away", { foes: fight.foes.join(", ") });
    } else if (fight && fight.stood > 0) fight = null;

    if (!settled(ram)) return;
    if (ram[AREA] !== area) {
      const from = area;
      area = ram[AREA];
      enter(ram, from, area);
    }
    story(ram, false);
    if (waiting(ram)) people(ram, false);
    if (waiting(ram) || onSquare(ram)) step(ram);
  };

  /** What is so now is no news: only what changes from here on is told. */
  const news = (ram: Uint8Array) => {
    story(ram, true);
    people(ram, true);
    area = ram[LAST_AREA];
    at = null;
    square = "";
  };

  return {
    afterFrame() {
      const ram = machine.ram;
      last = machine.frame;
      if (back) {
        send("back", back);
        back = null;
        // Where the team walks, its next free step names the place: in the midst of a scene the numbers for it may already be the next one's.
        // An area entered in this very frame is told as such below.
        if (!at && area === ram[AREA] && settled(ram)) enter(ram, area, area);
      }
      saveMemory();
      play(ram);
      // Told at every change and on every screen: a state may be saved in any frame.
      if (!live || !underWay(ram)) return;
      const now = momentOf(ram);
      if (now !== moment) send("moment", { moment: (moment = now), ground: groundOf(ram) });
    },
    reset() {
      const until = last;
      forget();
      const ram = machine.ram;
      last = machine.frame;
      if (!underWay(ram)) return;
      // Looked at before a frame runs: the memory is still the very one of that moment.
      state = stateOf(ram);
      moment = momentOf(ram);
      news(ram);
      // Before the frame runs: the team may take its next step in that very one.
      at = placeNow(ram);
      known = live = true;
      midst = !settled(ram);
      playing = inGame(ram);
      if (ram[SCREEN] === Screen.fight) fight = { foes: foes(ram, true), stood: 0 };
      back = {
        state: String(state),
        moment,
        ground: groundOf(ram),
        at: String(machine.frame),
        until: String(until),
        ...(settled(ram) ? { marks: [...marks].join() } : {}),
        ...(waiting(ram) ? { still: "1" } : {}),
        // In the opening of a new game.
        ...(ram[LAST_AREA] === 0 ? { fresh: "1" } : {}),
        // The square the team is on, or on its way onto; record.ts takes it only for a step from the last one.
        ...(at ? { here: JSON.stringify(squareFields(ram)) } : {}),
        ...(settled(ram) ? { place: JSON.stringify(areaFields(ram)) } : {}),
        shown: shownIn(ram),
      };
    },
  };

  /** Where the team is, when the game's own numbers for it belong together. */
  function placeNow(ram: Uint8Array): typeof at {
    const here = settled(ram) && ram[BY_SQUARES] !== 0 ? squareFields(ram) : null;
    return here && { key: here.key, x: Number(here.x), y: Number(here.y) };
  }

  function enter(ram: Uint8Array, from: number, to: number) {
    const fields = areaFields(ram);
    if (!fields) return;
    const { fresh, ...rest } = fields;
    const say = from === to ? null : crossing(from, to);
    send("area", { ...rest, area: to.toString(16), ...(fresh && from !== to ? { fresh } : {}), ...(say ? { say } : {}) });
    at = null;
    square = "";
  }
}
