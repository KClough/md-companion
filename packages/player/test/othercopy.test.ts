// A saved state remembers which copy of the game it was made on (othercopy.ts). One from another
// copy is loaded only after a question, never by itself, and its game never goes over the good
// autosaves; states from before the mark are never refused. With made-up cartridges, and with two
// copies of a game from the player's own ROM folders where they are there.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { candidateFiles, findGamesIn, readConfig } from "../../games/library.ts";
import { cartridgeImage } from "../../games/romfile.ts";
import type { GameModule, HouseRule } from "../../machine/src/game.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../machine/src/state.ts";
import { makeBackup, readBackup, restoreBackup } from "../../standalone/backup.ts";
import { answer, MemoryStore } from "../../standalone/routes.ts";
import { autoToContinue } from "../autosave.ts";
import { copyMark, fromOtherCopy, OTHER_COPY_TAG, stateOrigin } from "../othercopy.ts";
import { saveRecords } from "../records.ts";
import { createPlayRoutes } from "../routes.ts";
import { allStatesPage, autosavesPage } from "../savepages.ts";
import { saveStates } from "../saves.ts";
import { newAutosaveClock, newPlayerState, newSaveRecords } from "../state.ts";
import { StateUndo } from "../states.ts";
import { tweakPatches } from "../tweakpatch.ts";
import type { SavedGame } from "../types.ts";
import { saveGames } from "./savegames.ts";

(globalThis as { document?: unknown }).document ??= { hidden: false, addEventListener() {} };

/** A made-up cartridge that counts in its memory and waits: `shift` places its loop elsewhere, as another version's code would be. */
function cart(shift = 0): Uint8Array {
  const rom = new Uint8Array(0x20000);
  const long = (at: number, v: number) => new DataView(rom.buffer).setUint32(at, v);
  const start = 0x200 + shift;
  long(0, 0xfffe00);
  long(4, start);
  for (let v = 2; v < 64; v++) long(v * 4, start);
  rom.set(new TextEncoder().encode("SEGA GENESIS"), 0x100);
  // addq.l #1,$FF0000; bra.s back to it
  rom.set([0x52, 0xb9, 0x00, 0xff, 0x00, 0x00, 0x60, 0xf8], start);
  rom.set([1, 2, 3, 4], 0x1000);
  return rom;
}

const none = () => {};
interface SeatOptions {
  settings?: Record<string, string>;
  rules?: HouseRule[];
  game?: GameModule;
  /** The cartridge's own save too (records.ts, whose timers the test must hold). */
  battery?: boolean;
  /** Waited for before each write of a state slot: slow storage. */
  slow?: () => Promise<void>;
}
/** One player at one copy of a game, over a store of saves that several may share: the real saves, machine and routes. */
function seat(rom: Uint8Array, store: MemoryStore, o: SeatOptions = {}) {
  const state = newPlayerState();
  state.rom = rom;
  const power = () => {
    state.machine = new Genesis(rom, { battery: true, sixButton: o.game?.sixButton });
    state.feed = { tag: "run", settling: false } as typeof state.feed;
  };
  power();
  const settings: Record<string, string> = { slot: "0", autosave: "5", ...o.settings };
  const clock = newAutosaveClock();
  const said: string[] = [];
  const asked: { question: { title: string; body: string; yes: string; no: string }; yes: () => void }[] = [];
  const written: Promise<unknown>[] = [];
  const route = async (url: string, init?: RequestInit): Promise<Response> => {
    const at = new URL(url, "http://x");
    const body = init?.body ? new Uint8Array(await new Response(init.body).arrayBuffer()) : null;
    if (init?.method === "PUT" && at.pathname.startsWith("/save/state")) await o.slow?.();
    const a = await answer(store, "game", { method: init?.method ?? "GET", path: at.pathname, query: at.searchParams, body });
    return new Response((a?.body ?? null) as BodyInit | null, { status: a?.status ?? 404 });
  };
  const tweaks = tweakPatches({ game: o.game, state, settings, houseRules: o.rules ?? [], log: none, say: none });
  const send = (url: string, init: RequestInit) => {
    const done = route(url, init);
    written.push(done);
    return done;
  };
  const fetchBytes = async (url: string) => {
    const res = await route(url);
    return res.status === 204 ? null : new Uint8Array(await res.arrayBuffer());
  };
  const records = newSaveRecords();
  const kept = o.battery
    ? saveRecords({ state, records, unreadable: new Set(), fetchBytes, send, log: none, warnSave: none, warnRead: none, savedOk: none })
    : null;
  const saves = saveStates({
    records,
    putBackBattery: (bytes: Uint8Array<ArrayBuffer>) => kept?.putBackBattery(bytes),
    state,
    clock,
    settings,
    query: new URLSearchParams(),
    history: { clear: none },
    request: route,
    send,
    fetchBytes,
    remember: none,
    say: (text: string) => void said.push(text),
    log: none,
    warnSave: none,
    savedOk: none,
    saveFailedSaid: none,
    flushSaves: async () => {},
    present: null,
    chipFrame: () => false,
    atTitle: () => false,
    finishRewind: none,
    jumpingFrom: () => void (state.machine!.batteryDirty && kept?.saveBattery()), // as player.ts
    afterJump: none,
    tweakAt: tweaks.tweakAt,
    askInGame: (question: (typeof asked)[0]["question"], yes: () => void) => void asked.push({ question, yes }),
    menuOpen: () => false,
    menuPage: () => null,
    renderMenu: none,
  } as never);
  const run = (frames: number, buttons: (frame: number) => number = () => 0) => {
    for (let i = 0; i < frames; i++) {
      tweaks.syncHouseRules(state.machine!);
      state.machine!.setButtons(0, buttons(i));
      state.machine!.runFrame();
    }
  };
  /** Ten minutes of play as the clock sees it, then the timer's autosave; false when none was written. */
  const autosaved = async (): Promise<boolean> => {
    clock.playMs = 600_000;
    clock.frames = 36_000;
    clock.touched = true;
    const before = written.length;
    saves.autosave("timer");
    await Promise.all(written);
    await new Promise((done) => setTimeout(done, 5));
    return written.length > before;
  };
  const now = () => Buffer.from(encodeState(state.machine!.snapshot())).toString("base64");
  return { state, saves, said, asked, run, autosaved, now, power, settings, kept };
}

const bytesOf = async (store: MemoryStore, file: string) => (await store.get(`save/game/${file}.bin`))!.bytes;
/** The same state as the versions up to 0.70 wrote it: with no mark. */
const unmarked = (bytes: Uint8Array): Uint8Array => {
  const { copy, ...old } = decodeState(bytes) as SavedGame;
  assert.ok(copy, "a new state has a mark");
  return encodeState(old);
};

test("the mark: the same for one copy whatever its header or padding, another for other code", () => {
  const rom = cart();
  const same: [string, Uint8Array][] = [
    ["a second reading of the file", rom.slice()],
    ["a changed header", rom.map((b, i) => (i >= 0x100 && i < 0x200 ? 0x41 : b))],
    ["cut to its code", rom.slice(0, 0x1004)],
    ["filled up with FF", Uint8Array.from([...rom, ...new Uint8Array(0x8000).fill(0xff)])],
  ];
  for (const [what, file] of same) assert.equal(copyMark(file), copyMark(rom), what);
  for (const at of [0x20, 0x204, 0x1001]) {
    const other = rom.map((b, i) => (i === at ? b ^ 1 : b));
    assert.notEqual(copyMark(other), copyMark(rom), at.toString(16));
  }
});

test("an interleaved file is the same copy: the app plays the plain image inside it", () => {
  const rom = new Uint8Array(0x20000).map((_, i) => (i * 31) & 0xff);
  rom.set(new TextEncoder().encode("SEGA"), 0x100);
  const smd = new Uint8Array(0x200 + rom.length);
  smd.set([8, 3, 0, 0, 0, 0, 0, 0, 0xaa, 0xbb, 6]);
  for (let i = 0; i < rom.length; i++) smd[0x200 + (i & ~0x3fff) + (i & 1 ? 0 : 0x2000) + ((i & 0x3fff) >> 1)] = rom[i];
  assert.equal(copyMark(cartridgeImage(smd)), copyMark(rom));
});

test("one copy: every load is still one press, and nothing in the lists is marked", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store, { settings: { exitsave: "on" } });
  a.run(5);
  await a.saves.saveState("0");
  assert.ok(await a.autosaved());
  await a.saves.saveExitState();
  // Another day, the same copy from a file with another header.
  const file = cart().map((v, i) => (i >= 0x120 && i < 0x180 ? 0x20 : v));
  const b = seat(file, store, { settings: { exitload: "on" } });
  assert.equal(await b.saves.loadExitOnStart(), "loaded");
  assert.equal(await b.saves.quickLoad(), true);
  assert.equal(await b.saves.loadAuto(0), true);
  assert.equal(await b.saves.loadExitState(), "loaded");
  assert.equal(b.asked.length, 0);
  assert.deepEqual(b.said, ["Loaded the Exit state", "Loaded slot 0", "Loaded the autosave", "Loaded the Exit state"]);
  await b.saves.refreshSlots();
  assert.ok(![...b.saves.slots(), ...b.saves.autos(), b.saves.exitInfo()].some((s) => s.other));
  assert.ok(await b.autosaved(), "autosave goes on");
});

test("another copy's state: every way of loading asks first, and a no leaves the game as it was", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store, { settings: { exitsave: "on" } });
  a.run(5);
  await a.saves.saveState("0");
  assert.ok(await a.autosaved());
  await a.saves.saveExitState();
  const b = seat(cart(0x40), store);
  b.run(3);
  const before = b.now();
  assert.equal(await b.saves.quickLoad(), false); // F8 and the controller's
  assert.equal(await b.saves.loadState("0"), false); // the menu and the panels
  assert.equal(await b.saves.loadAuto(0), false);
  assert.equal(await b.saves.loadExitState(), "asked");
  assert.equal(b.asked.length, 4);
  assert.match(b.asked[0].question.body, /another version of the game/);
  assert.equal(b.asked[0].question.no, "Don't load");
  assert.equal(b.now(), before, "nothing was loaded");
  assert.equal(b.saves.undo.canUndoLoad, false);
  assert.deepEqual(b.said, []);
});

test("Load anyway loads it; the good autosaves and Exit state stay until the player saves, undoes or starts again", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  const b = seat(cart(0x40), store, { settings: { exitsave: "on", slot: "3" } });
  b.run(3);
  for (let i = 0; i < 3; i++) assert.ok(await b.autosaved());
  await b.saves.saveExitState();
  const kept = async () => {
    const files = [];
    for (const f of ["auto0", "auto1", "auto2", "exit"]) files.push(Buffer.from(await bytesOf(store, f)).toString("base64"));
    return files;
  };
  const good = await kept();
  const play = b.now();
  const load = async () => {
    await b.saves.loadState("0");
    b.asked.at(-1)!.yes();
    assert.equal(b.said.at(-1), "Loaded slot 0. Autosave is off until you save a state.");
  };
  await load();
  assert.equal(b.settings.slot, "0");
  assert.notEqual(b.now(), play);
  assert.equal(await b.autosaved(), false);
  assert.equal(b.saves.willSaveExit(), false, "so Change game says that progress will be lost");
  await b.saves.saveExitState();
  assert.deepEqual(await kept(), good);
  // Undo takes the player back, with no question, and autosave goes on.
  assert.equal(await b.saves.undoLoadState(), true);
  assert.equal(b.now(), play);
  assert.equal(b.asked.length, 1);
  assert.ok(await b.autosaved());
  // Undo of a later load goes back to the other copy's game, still with no autosave.
  await load();
  assert.equal(await b.saves.loadAuto(0), true);
  assert.ok(await b.autosaved(), "a state of this copy: autosave goes on");
  await b.saves.undoLoadState();
  assert.equal(await b.autosaved(), false);
  // A power cycle is a game of this copy again; so is one the player saves.
  b.power();
  assert.ok(await b.autosaved());
  await load();
  await b.saves.saveState("5");
  assert.ok(await b.autosaved());
  assert.equal(await b.saves.loadState("5"), true, "what was saved here is this copy's own");
});

test("a save still being written when Load anyway is answered does not turn autosave on again", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  let go: () => void = none;
  let slow: Promise<void> | null = null;
  const b = seat(cart(0x40), store, { slow: async () => slow ?? undefined });
  b.run(3);
  const loadDuringSave = async () => {
    slow = new Promise((done) => (go = done));
    const saving = b.saves.saveState("3");
    await b.saves.loadState("0");
    b.asked.at(-1)!.yes();
    go();
    assert.equal(await saving, true);
    slow = null;
  };
  await loadDuringSave();
  assert.equal(await b.autosaved(), false);
  // The same while another version's game is played already.
  await loadDuringSave();
  assert.equal(await b.autosaved(), false);
  await b.saves.saveState("4");
  assert.ok(await b.autosaved(), "a save made in that game turns it on");
});

test("Undo after Load anyway puts the game's own save back in its file too, as it was before the load", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const store = new MemoryStore();
  const withSave = (shift = 0) => {
    const rom = cart(shift);
    rom.set([0x52, 0x41, 0xf8, 0x20, 0x00, 0x20, 0x00, 0x01, 0x00, 0x20, 0x3f, 0xff], 0x1b0);
    return rom;
  };
  /** Made up: the game writes this in its own save, and the app keeps it. */
  const write = async (s: ReturnType<typeof seat>, value: number) => {
    s.state.machine!.battery!.fill(value);
    s.state.machine!.batteryDirty = true;
    await s.kept!.saveBattery();
  };
  const file = async () => (await bytesOf(store, "battery"))[0];
  const a = seat(withSave(), store, { battery: true });
  a.run(3);
  await write(a, 1);
  await a.saves.saveState("0");
  const b = seat(withSave(0x40), store, { battery: true });
  b.run(3);
  await write(b, 5);
  await b.saves.saveState("7");
  await write(b, 6);
  const undone = async (between: () => Promise<unknown>) => {
    await b.saves.loadState("0");
    b.asked.at(-1)!.yes();
    await between();
    assert.equal(await b.saves.undoLoadState(), true);
    await b.kept!.flushSaves();
    return [b.state.machine!.battery![0], await file()];
  };
  assert.deepEqual(await undone(async () => {}), [6, 6], "nothing written in between");
  assert.deepEqual(await undone(() => write(b, 9)), [6, 6], "written to the file");
  const unwritten = async () => {
    b.state.machine!.battery!.fill(9);
    b.state.machine!.batteryDirty = true;
  };
  assert.deepEqual(await undone(unwritten), [6, 6], "written on the way out");
  // After an older state of this copy the file is newer than the game's memory: the file comes back, not the memory.
  assert.equal(await b.saves.loadState("7"), true);
  assert.deepEqual(await undone(() => write(b, 9)), [5, 6]);
  assert.deepEqual(await undone(async () => {}), [5, 6]);
  // A game the player kept with a save state keeps its own save as well, as any load does.
  const keptGame = async () => {
    await write(b, 9);
    await b.saves.saveState("4");
  };
  assert.deepEqual(await undone(keptGame), [5, 9]);
  // After Reset game the player plays this copy again: what it saves then is newer, and stays.
  const startedAgain = async () => {
    b.power();
    b.run(3);
    await write(b, 7);
  };
  assert.equal((await undone(startedAgain))[1], 7);
});

test("while autosave waits, the Autosave page says so in place of how often", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  const b = seat(cart(0x40), store);
  const page = (autosave = "5") => {
    const settings = { ...b.settings, autosave };
    const view = { settings, extraSettings: [], slots: [], autos: [], undo: new StateUndo(), autosaveOk: true };
    const { body, items } = autosavesPage("autos", { ...view, autosavePaused: b.saves.autosavePaused() } as never);
    return `${body?.includes("Paused: you loaded a save from another version.") ? "paused" : ""} ${items.map((i) => i.id).join()}`;
  };
  assert.equal(page(), " autosave");
  await b.saves.loadState("0");
  assert.equal(page(), " autosave", "only asked");
  b.asked[0].yes();
  assert.equal(page(), "paused ");
  assert.equal(page("0"), " autosave", "with autosave off there is nothing to wait for");
  await b.saves.saveState("4");
  assert.equal(page(), " autosave");
});

test("at start another copy's Exit state is not loaded: it says so, and the file stays", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store, { settings: { exitsave: "on" } });
  a.run(5);
  await a.saves.saveExitState();
  const file = await bytesOf(store, "exit");
  const b = seat(cart(0x40), store, { settings: { exitsave: "on", exitload: "on" } });
  const before = b.now();
  assert.equal(await b.saves.loadExitOnStart(), "none");
  assert.equal(b.now(), before);
  assert.equal(b.asked.length, 0);
  assert.match(b.said.join(), /Exit state is from another version of the game.*not loaded.*All states/);
  assert.deepEqual(await bytesOf(store, "exit"), file);
  // Back at the first copy it loads as ever.
  assert.equal(await seat(cart(), store, { settings: { exitload: "on" } }).saves.loadExitOnStart(), "loaded");
});

test("the lists mark only another copy's states, and Continue from autosave takes this copy's newest", async () => {
  const store = new MemoryStore();
  let clock = 1000;
  store.now = () => (clock += 1000);
  const a = seat(cart(), store, { settings: { exitsave: "on" } });
  const b = seat(cart(0x40), store);
  a.run(5);
  b.run(5);
  await b.saves.saveState("1");
  assert.ok(await b.autosaved());
  await a.saves.saveState("0");
  assert.ok(await a.autosaved());
  await a.saves.saveExitState();
  await b.saves.refreshSlots();
  const { saves } = b;
  const newest = saves.autos().map((x) => `${x.auto}${x.other ? " other" : ""}`);
  assert.deepEqual(newest, ["1 other", "0"]);
  assert.equal(autoToContinue(saves.autos())!.auto, 0);
  const view = {
    settings: { slot: "1" },
    extraSettings: [],
    slots: saves.slots(),
    slotWhen: (n: number) => (saves.slots()[n].savedAt === null ? null : "Today"),
    autos: saves.autos(),
    exitInfo: saves.exitInfo(),
    undo: new StateUndo(),
    autosaveOk: true,
    place: {},
  } as never;
  const tags = (page: { items: { id: string; tag?: string }[] }) =>
    page.items.filter((i) => i.tag?.includes(OTHER_COPY_TAG)).map((i) => i.id);
  assert.deepEqual(tags(allStatesPage("states", view)), ["slot0", "exitstate"]);
  assert.deepEqual(tags(autosavesPage("autos", view)), ["auto1"]);
});

test("a state from before the mark: told by its last instruction, never refused, loaded as before where nothing tells", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  const old = unmarked(await bytesOf(store, "state0"));
  await store.set("save/game/state0.bin", old);
  // The oldest files hold the machine alone.
  await store.set("save/game/state1.bin", encodeState((decodeState(old) as SavedGame).machine));
  for (const slot of ["0", "1"]) {
    assert.equal(await seat(cart(), store).saves.loadState(slot), true, "its own copy");
    const b = seat(cart(0x40), store);
    assert.equal(await b.saves.loadState(slot), false);
    b.asked[0].yes();
    assert.match(b.said.at(-1)!, /^Loaded slot/, "another copy asks, and still loads");
  }
  // The code at that address is the same in both copies: it cannot be told, and loads.
  const like = cart().map((v, i) => (i === 0x1001 ? 9 : v));
  const c = seat(like, store);
  assert.equal(await c.saves.loadState("0"), true);
  assert.equal(c.asked.length, 0);
  // An instruction in the console's memory, or none in the file, tells nothing either.
  const no = () => false;
  assert.equal(fromOtherCopy(`@${0xff0000}:20081`, like, no), false);
  assert.equal(fromOtherCopy(stateOrigin(encodeState({ machine: { ram: new Uint8Array(4) } })), like, no), false);
  assert.equal(stateOrigin(new Uint8Array([1, 2, 3])), "");
});

test("a state of a game with a Tweak on is of the same copy, with the Tweak on or off, marked or not", async () => {
  const put = [0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71];
  const rule = {
    id: "more",
    label: "More",
    normal: "Off",
    changed: "On",
    hint: "",
    patch: { id: "more", edits: [{ at: 0x1000, expect: [1, 2, 3, 4], put: put.slice(0, 4) }] },
  } as unknown as HouseRule;
  const store = new MemoryStore();
  const a = seat(cart(), store, { settings: { "house.more": "on" }, rules: [rule] });
  a.run(5);
  assert.equal(a.state.machine!.rom[0x1000], 0x4e, "the Tweak is on");
  await a.saves.saveState("0");
  const saved = decodeState(await bytesOf(store, "state0")) as SavedGame;
  assert.equal(saved.copy, copyMark(cart()));
  // Made up: an older state saved while the Tweak's own instruction ran.
  const { copy: _, ...old } = saved;
  Object.assign((old.machine as unknown as { cpu: object }).cpu, { opcodePc: 0x1000, opcode: 0x4e71 });
  await store.set("save/game/state1.bin", encodeState(old));
  for (const value of ["on", "off"])
    for (const slot of ["0", "1"]) {
      const b = seat(cart(), store, { settings: { "house.more": value }, rules: [rule] });
      b.run(2);
      assert.equal(await b.saves.loadState(slot), true, `slot ${slot}, Tweak ${value}`);
      assert.equal(b.asked.length, 0);
    }
});

test("the PC server's lists say the same of each state as the app's own", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  const state = await bytesOf(store, "state0");
  const dir = mkdtempSync(join(tmpdir(), "md-copy-"));
  const routes = createPlayRoutes(null, dir, saveGames);
  const server = createServer(async (req, res) => void (await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1"))));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    writeFileSync(join(dir, "state0.bin"), state);
    writeFileSync(join(dir, "state1.bin"), new Uint8Array([1, 2, 3]));
    writeFileSync(join(dir, "auto0.bin"), unmarked(state));
    writeFileSync(join(dir, "exit.bin"), state);
    const read = async (path: string) => (await fetch(base + path)).json();
    const slots = (await read("/save/slots")) as { from?: string }[];
    assert.deepEqual([slots[0].from, "from" in slots[1], "from" in slots[2]], [copyMark(cart()), false, false]);
    assert.match(((await read("/save/autos")) as { from: string }[])[0].from, /^@\d+:\d+$/);
    assert.equal(((await read("/save/exitinfo")) as { from: string }).from, copyMark(cart()));
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("exported saves keep the mark, and states without one go in and out unchanged", async () => {
  const store = new MemoryStore();
  const a = seat(cart(), store);
  a.run(5);
  await a.saves.saveState("0");
  await store.set("save/game/state1.bin", unmarked(await bytesOf(store, "state0")));
  const other = new MemoryStore();
  const { failed } = await restoreBackup(other, readBackup(JSON.stringify(await makeBackup(store, {}))), none);
  assert.deepEqual(failed, []);
  for (const f of ["state0", "state1"]) assert.deepEqual(await bytesOf(other, f), await bytesOf(store, f));
});

/** Two copies of a game from the player's own ROM folders, by what the app says their versions are; null without both. */
function realCopies(name: RegExp, id: string, versions: [RegExp, RegExp]): { game: GameModule; roms: Uint8Array[] } | null {
  const found = findGamesIn(candidateFiles(readConfig()).filter((f) => name.test(basename(f)))).find((g) => g.known.game.id === id);
  const paths = versions.map((v) => found?.copies?.find((c) => v.test(c.version))?.path);
  if (!found || !paths[0] || !paths[1]) return null;
  return { game: found.known.game, roms: paths.map((p) => cartridgeImage(new Uint8Array(readFileSync(p!)))) };
}

/** `told`: whether the state without a mark, made by the first copy and by the second, can be told in the other. */
async function realPair({ game, roms }: { game: GameModule; roms: Uint8Array[] }, told: [boolean, boolean]): Promise<void> {
  const rules = game.houseRules;
  for (const mine of [0, 1]) {
    const theirs = 1 - mine;
    const store = new MemoryStore();
    const a = seat(roms[mine], store, { game });
    a.run(900, (i) => (i % 200 < 6 ? 0x80 : 0));
    await a.saves.saveState("0");
    await store.set("save/game/state1.bin", unmarked(await bytesOf(store, "state0")));
    const own = seat(roms[mine].slice(), store, { game, rules });
    assert.equal(await own.saves.loadState("0"), true);
    assert.equal(await own.saves.loadState("1"), true);
    assert.equal(own.asked.length, 0);
    const other = seat(roms[theirs], store, { game, rules });
    assert.equal(await other.saves.loadState("0"), false);
    assert.equal(other.asked.length, 1);
    assert.equal(await other.saves.loadState("1"), !told[mine], `from ${mine ? "the second" : "the first"} copy`);
    await other.saves.refreshSlots();
    const marked = other.saves.slots().flatMap((s) => (s.other ? [s.slot] : []));
    assert.deepEqual(marked, told[mine] ? [0, 1] : [0]);
  }
}

test("Beyond Oasis, US and French: each asks for the other's states and loads its own", async (t) => {
  const real = realCopies(/oasis|beyondoa/i, "beyond-oasis", [/^US/, /^France/]);
  if (!real) return t.skip("the two copies are not in the ROM folders");
  // The US copy's opening waits in a place that is the same in both: such an old state loads as before.
  await realPair(real, [false, true]);
});

test("Wonder Boy in Monster World, US and Japanese: each asks for the other's states and loads its own", async (t) => {
  const real = realCopies(/monster ?world/i, "wonder-boy-in-monster-world", [/^US/, /^Japan/]);
  if (!real) return t.skip("the two copies are not in the ROM folders");
  await realPair(real, [true, true]);
});
