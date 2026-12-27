// The page with no server: an archive that holds several ROMs (the best taken, or the player asked)
// and taking a game out of the list (its saves kept). Invented ROMs (packages/archive/test/fakeroms.ts)
// in memory; the one test with a real ROM (Jungle Strike, from the ROM folders in local/config.json)
// is skipped when it is absent. Nothing is written anywhere but a MemoryStore.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { aboutInfo } from "../../player/menu.ts";
import { checkGames, moveChoices } from "../gamecheck.ts";
import { MemoryStore } from "../routes.ts";
import type { KeyStore } from "../routes.ts";
import { answerCopy, answerPick, keepPicked, removeGame, storedGames, tagFor } from "../library.ts";
import type { StoredGame } from "../library.ts";
import { makeZip } from "../../archive/test/makezip.ts";
import { fakeRom, fixtureFiles, JUNGLE, SEVEN } from "../../archive/test/fakeroms.ts";
import { plainId } from "../../games/copies.ts";
import { catalogued } from "../../games/catalogue/catalogue.ts";
import { ALL_GAMES } from "../../games/index.ts";
import { sha1Hex } from "../../machine/src/hash.ts";
import { readConfig } from "../../games/library.ts";

const files = fixtureFiles();
const seven = (name: string) => new Uint8Array(Buffer.from(SEVEN[name], "base64"));
const rolo = () => fakeRom("ROLO", 5, 0x80000, "GM T-50526 -00");
const td = new TextDecoder();

/** The check that runs behind the list, to its end. */
const checked = (store: KeyStore, version: string) => checkGames(store, { version, told: () => {} }).finished;

test("an archive of several versions: the recognised copy, last inside, is taken, said in one line", async () => {
  for (const [name, bytes] of [
    ["Jungle Strike.7z", seven("jungle")],
    ["Jungle Strike.zip", makeZip(files.jungle)],
  ] as const) {
    const store = new MemoryStore();
    const lines = await keepPicked(store, [{ name, bytes }]);
    assert.equal(lines.length, 1);
    assert.equal(
      lines[0].text,
      `${name}: Jungle Strike. Jungle Strike (UE).gen: a recognised copy; 2 other versions in the archive were not added`,
    );
    assert.equal(lines[0].told, true);
    const games = await storedGames(store);
    assert.deepEqual(
      games.map((g) => g.id),
      ["jungle-strike"],
    );
    assert.equal(tagFor(games[0]), "Widescreen + Tweaks");
    assert.equal(games[0].copies![0].file, "Jungle Strike (UE).gen");
  }
});

test("the poor copy kept before (a plain ROM of the same archive) is replaced in the list by the better one; nothing of it is deleted", async () => {
  const store = new MemoryStore();
  const alt = files.jungle[0].data;
  await keepPicked(store, [{ name: "Jungle (1 alt).gen", bytes: alt }]);
  const poor = plainId(alt);
  await store.set(`save/${poor}/state1.bin`, new Uint8Array([1, 2]));
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.title),
    ["SEGA GAME"],
  );
  const lines = await keepPicked(store, [{ name: "Jungle Strike.7z", bytes: seven("jungle") }]);
  assert.match(lines[0].text, /; it replaces SEGA GAME in your list \(saves kept\)$/);
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.id),
    ["jungle-strike"],
  );
  assert.ok(await store.get(`save/${poor}/state1.bin`), "the replaced copy's save is kept");
  // Nothing is deleted without the player's Remove: the poorer copy and its record are kept, out of the list.
  assert.ok(await store.get(`rom/${poor}`), "the replaced copy's ROM is kept");
  assert.ok(await store.get(`replaced/game/${poor}`), "and its record, out of the list");
});

test("two different games in one archive: the list, recommended first; both can be added", async () => {
  const store = new MemoryStore();
  const zip = makeZip([
    { name: "Rolo.gen", data: rolo() },
    { name: "Jungle.gen", data: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
  ]);
  const lines = await keepPicked(store, [{ name: "two.zip", bytes: zip }]);
  assert.equal(lines.length, 1);
  const q = lines[0].pick!;
  assert.equal(lines[0].text, "two.zip holds different games: choose which to add");
  assert.deepEqual(
    q.options.map((o) => [o.title, o.recommended, o.what]),
    [
      ["Rolo to the Rescue", true, "Widescreen + Tweaks"],
      ["Jungle Strike", false, "Widescreen + Tweaks"],
    ],
  );
  assert.deepEqual(await storedGames(store), [], "nothing is kept before the player answers");
  const said = await answerPick(store, q, [0, 1]);
  assert.deepEqual(
    said.map((l) => l.text),
    ["Rolo.gen (from two.zip): Rolo to the Rescue", "Jungle.gen (from two.zip): Jungle Strike"],
  );
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), ["jungle-strike", "rolo-to-the-rescue"]);
});

test("nothing recognised, several ROMs: the list, each with the plain player's note", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [{ name: "three.7z", bytes: seven("three") }]);
  assert.equal(lines[0].text, "three.7z holds ROMs no game here recognises: choose which to add");
  assert.deepEqual(
    lines[0].pick!.options.map((o) => [o.title, o.what]),
    [
      ["INVENTED A", "Plays without widescreen or Tweaks"],
      ["INVENTED B", "Plays without widescreen or Tweaks"],
      ["INVENTED C", "Plays without widescreen or Tweaks"],
    ],
  );
  await answerPick(store, lines[0].pick!, [1]);
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.title),
    ["INVENTED B"],
  );
});

test("one ROM in an archive, and a plain file: as before (no told line, straight to the list)", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [
    { name: "one.7z", bytes: seven("one") },
    { name: "x.gen", bytes: files.three[0].data },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.text, !!l.added, !!l.told, !!l.pick]),
    [
      ["one.7z: INVENTED ONLY", true, false, false],
      ["x.gen: INVENTED A", true, false, false],
    ],
  );
});

test("a ROM folder read with no question (the PC program): the best of each game of an archive", async () => {
  const store = new MemoryStore();
  const zip = makeZip([...files.jungle, { name: "Rolo.gen", data: rolo() }]);
  const lines = await keepPicked(store, [{ name: "mix.zip", bytes: zip }], { several: "all" });
  assert.ok(lines.every((l) => !l.pick));
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), ["jungle-strike", "rolo-to-the-rescue"]);
  // A game the player removed stays out while the folder is read again at a start.
  const again = new MemoryStore();
  await keepPicked(again, [{ name: "mix.zip", bytes: zip }], { several: "all", skip: new Set(["rolo-to-the-rescue"]) });
  assert.deepEqual(
    (await storedGames(again)).map((g) => g.id),
    ["jungle-strike"],
  );
});

test("remove one of three: the list and the storage after; its saves stay; added again it continues", async () => {
  const store = new MemoryStore();
  const [a, b, c] = files.ten.slice(0, 3).map((f) => f.data);
  await keepPicked(store, [
    { name: "a.gen", bytes: a },
    { name: "b.gen", bytes: b },
    { name: "c.gen", bytes: c },
  ]);
  const id = plainId(b);
  await store.set(`save/${id}/state3.bin`, new Uint8Array([9]));
  await store.set(`save/${id}/battery.bin`, new Uint8Array([8]));
  await storedGames(store); // writes the list's one marker (meta/refreshed) before the keys are compared
  const before = await store.keys("");
  assert.equal(await removeGame(store, id), 2, "its record and its ROM");
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), [plainId(a), plainId(c)].sort());
  assert.deepEqual(
    before.filter((k) => !(k === `game/${id}` || k === `rom/${id}`)),
    await store.keys(""),
  );
  assert.ok(await store.get(`save/${id}/state3.bin`));
  // Added again: the same game, and its save is there.
  await keepPicked(store, [{ name: "b.gen", bytes: b }]);
  assert.equal((await storedGames(store)).length, 3);
  assert.deepEqual((await store.get(`save/${id}/state3.bin`))!.bytes, new Uint8Array([9]));
  // With "Also remove its saves and states" ticked, they go too (only that game's).
  await removeGame(store, id, { saves: true });
  assert.deepEqual(await store.keys(`save/${id}/`), []);
  assert.equal((await storedGames(store)).length, 2);
});

test("remove a game with two copies: the whole entry, every copy's ROM", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [
    { name: "j.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
    { name: "j2.gen", bytes: fakeRom("JUNGLE STRIKE", 0x24, JUNGLE.size, JUNGLE.serial) },
  ]);
  const { answerCopy } = await import("../library.ts");
  await answerCopy(store, lines[1].ask!, "both");
  const rec = JSON.parse(td.decode((await store.get("game/jungle-strike"))!.bytes));
  assert.equal(rec.copies.length, 2);
  await removeGame(store, "jungle-strike");
  assert.deepEqual(await store.keys("rom/"), []);
  assert.deepEqual(await store.keys("game/"), []);
});

test("ten ROMs in one archive: every one looked at once; the cost", async () => {
  // Nine altered copies (2 MB each, the plain player) and the recognised one last.
  const roms = Array.from({ length: 9 }, (_, i) => ({ name: `JS (alt ${i}).gen`, data: fakeRom("SEGA GAME", 0x30 + i, JUNGLE.size) }));
  roms.push({ name: "JS (UE).gen", data: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) });
  const zip = makeZip(roms);
  const store = new MemoryStore();
  const t0 = performance.now();
  const lines = await keepPicked(store, [{ name: "ten.zip", bytes: zip }]);
  const ms = performance.now() - t0;
  assert.match(lines[0].text, /JS \(UE\)\.gen: a recognised copy; 9 other versions in the archive were not added$/);
  console.log(`ten 2 MB ROMs in a zip: 10 unpacked and recognised in ${Math.round(ms)} ms`);
});

/** The real Jungle Strike ROM from the ROM folders, or null. */
function realJungle(): Uint8Array | null {
  for (const folder of readConfig().romFolders ?? []) {
    const file = join(folder, "Jungle Strike (UE) [!].gen");
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
  }
  return null;
}

test("the real-world case with a real ROM: the verified copy last among altered ones, in a 7z-like zip", {
  skip: realJungle() ? false : "no Jungle Strike ROM in the ROM folders",
}, async () => {
  const real = realJungle()!;
  const alt = (n: number) => {
    const b = real.slice();
    b[0x10000 + n] ^= 0xff;
    return b;
  };
  const zip = makeZip([
    { name: "Jungle Strike (beta).gen", data: alt(1) },
    { name: "Jungle Strike (J).gen", data: alt(2) },
    { name: "Jungle Strike (UE) [!].gen", data: real },
  ]);
  const store = new MemoryStore();
  const lines = await keepPicked(store, [{ name: "Jungle Strike.zip", bytes: zip }]);
  assert.match(lines[0].text, /Jungle Strike \(UE\) \[!\]\.gen: the verified copy; 2 other versions in the archive were not added/);
  const games = await storedGames(store);
  assert.deepEqual(
    games.map((g) => g.id),
    ["jungle-strike"],
  );
  assert.equal(tagFor(games[0]), "Widescreen + Tweaks");
});

test("a damaged game record does not stop the game being added again: it is kept anew", async () => {
  const store = new MemoryStore();
  const file = { name: "x.gen", bytes: files.three[0].data };
  const [first] = await keepPicked(store, [file]);
  assert.equal(first.added, true);
  const key = (await store.keys("game/"))[0];
  await store.set(key, new TextEncoder().encode("{not json"));
  const [again] = await keepPicked(store, [file]);
  assert.equal(again.added, true);
  assert.equal((await storedGames(store)).length, 1);
});

test("a copy kept under older rules is listed with today's note and extras, and the record is rewritten", async () => {
  const store = new MemoryStore();
  await keepPicked(store, [{ name: "Jungle.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) }]);
  const [key] = await store.keys("game/");
  const fresh = JSON.parse(td.decode((await store.get(key))!.bytes));
  const old = structuredClone(fresh);
  old.note = old.copies[0].note = "no widescreen or Tweaks";
  old.copies[0].extras = false;
  await store.set(key, new TextEncoder().encode(JSON.stringify(old)));

  await checked(store, "1.0");
  const [game] = await storedGames(store);
  fresh.copies[0].by = "1.0";
  assert.deepEqual(game, fresh);
  assert.deepEqual(JSON.parse(td.decode((await store.get(key))!.bytes)), fresh, "written back");
});

test("a list opens without a ROM read, after an update too; the check behind it reads only what it must", async () => {
  const reads: string[] = [];
  const changed = fakeRom("CHANGED COPY", 3, 0x200000, "GM T-144026 -00");
  const store: KeyStore = new MemoryStore();
  const get = store.get.bind(store);
  store.get = async (key) => (key.startsWith("rom/") && reads.push(key), get(key));
  store.has = async (key) => (await get(key)) !== null;
  await keepPicked(store, [
    { name: "Jungle.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
    { name: "Nobody.gen", bytes: fakeRom("NOBODY KNOWS", 1, 0x20000) },
    { name: "Changed.gen", bytes: changed },
  ]);
  reads.length = 0;
  assert.equal((await storedGames(store)).length, 3);
  await checked(store, aboutInfo().version);
  assert.deepEqual(reads, [], "just added: this version has looked at them");
  await checked(store, "1.1");
  assert.deepEqual(reads, [`rom/${plainId(changed)}`], "a changed copy of a game here needs its code read; the others do not");
  await checked(store, "1.1");
  assert.equal(reads.length, 1);
});

test("a game kept as nobody's, known now by its verified file only, becomes that game with its saves and playing time", async () => {
  const rom = fakeRom("ALL IN CAPITALS", 9, 0x40000);
  const old = plainId(rom);
  const store: KeyStore = new MemoryStore();
  await keepPicked(store, [{ name: "Known.gen", bytes: rom }]);
  // As an older version left it: what it kept of the file has no SHA-1, or there is nothing kept.
  const record = JSON.parse(td.decode((await store.get(`game/${old}`))!.bytes)) as StoredGame;
  assert.equal(record.plain, true);
  delete record.copies![0].facts!.sha1;
  record.copies![0].by = "1.0";
  await store.set(`game/${old}`, new TextEncoder().encode(JSON.stringify(record)));
  await store.set(`save/${old}/battery.bin`, new Uint8Array([1, 2, 3]), 77);
  await store.set(`companion/${old}/log`, new Uint8Array([4]), 78);
  const page = new Map([
    ["psc.timePlayed", JSON.stringify({ [old]: 1234, other: 5 })],
    ["psc.lastGame", old],
    [`sfp.${old}.zoom`, "4"],
    [`sfp.${old}.view`, "original"],
    ["sfp.known-by-file.view", "fill"],
  ]);
  const storage = {
    get length() {
      return page.size;
    },
    key: (i: number) => [...page.keys()][i] ?? null,
    getItem: (k: string) => page.get(k) ?? null,
    setItem: (k: string, v: string) => void page.set(k, v),
  };
  const known = catalogued({
    id: "known-by-file",
    title: "Known by File",
    codes: [],
    size: rom.length,
    files: { [sha1Hex(rom)]: "US (dump)" },
    save: "ram",
    runs: "runs",
  });
  ALL_GAMES.push({ game: known, path: "", exported: "" });
  try {
    // Another save of that name is not written over: the game stays as it was.
    await store.set("save/known-by-file/battery.bin", new Uint8Array([9]), 5);
    await checked(store, "1.5");
    assert.equal((await storedGames(store))[0].id, old);
    assert.deepEqual([...(await store.get("save/known-by-file/battery.bin"))!.bytes], [9]);
    await store.delete("save/known-by-file/battery.bin");

    const heard: string[] = [];
    await checkGames(store, {
      version: "2.0",
      choices: (from, to) => moveChoices(from, to, storage),
      told: (game, was) => heard.push(`${was} ${game.id}`),
    }).finished;
    assert.deepEqual(heard, [`${old} known-by-file`]);
    const [game, ...more] = await storedGames(store);
    assert.equal(more.length, 0);
    assert.deepEqual(
      [game.id, game.title, game.plain, game.copies![0].version, game.copies![0].extras],
      ["known-by-file", "Known by File", undefined, "US (dump)", true],
    );
    assert.deepEqual((await store.get(game.copies![0].rom))!.bytes, rom, "the same ROM, where it was");
    for (const id of [old, "known-by-file"]) {
      const save = (await store.get(`save/${id}/battery.bin`))!;
      assert.deepEqual([[...save.bytes], save.savedAt], [[1, 2, 3], 77]);
      assert.equal((await store.get(`companion/${id}/log`))!.savedAt, 78);
    }
    assert.deepEqual(JSON.parse(page.get("psc.timePlayed")!), { [old]: 1234, other: 5, "known-by-file": 1234 });
    assert.equal(page.get("psc.lastGame"), "known-by-file");
    assert.equal(page.get("sfp.known-by-file.zoom"), "4");
    assert.equal(page.get("sfp.known-by-file.view"), "fill", "what was chosen there already stays");
    // Picked again it is the same game; taken out, its ROM goes with it.
    const [line] = await keepPicked(store, [{ name: "Known.gen", bytes: rom }]);
    assert.match(line.text, /already kept/);
    await removeGame(store, "known-by-file");
    assert.deepEqual(await store.keys("rom/"), []);
  } finally {
    ALL_GAMES.pop();
  }
});

test("the check after an update changes nothing but what the rules say of a copy, cut short and gone on with too", async () => {
  const store: KeyStore = new MemoryStore();
  const name = (i: number) => `INVENTED ${String.fromCharCode(65 + i)}`;
  await keepPicked(store, [
    ...Array.from({ length: 6 }, (_, i) => ({ name: `${i}.gen`, bytes: fakeRom(name(i), i, 0x20000) })),
    { name: "Jungle.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
  ]);
  const said = (await keepPicked(store, [{ name: "Other.gen", bytes: fakeRom("JUNGLE STRIKE", 0x24, JUNGLE.size, JUNGLE.serial) }]))[0];
  await answerCopy(store, said.ask!, "both");
  // As an older version left them: no word of who looked, nothing kept to recognise them by.
  for (const key of await store.keys("game/")) {
    const game = JSON.parse(td.decode((await store.get(key))!.bytes)) as StoredGame;
    for (const c of game.copies!) {
      delete c.by;
      delete c.facts;
      c.note = "an old note";
    }
    await store.set(key, new TextEncoder().encode(JSON.stringify({ ...game, note: "an old note" })));
    await store.set(`save/${game.id}/battery.bin`, new Uint8Array([1, 2, 3]), 77);
    await store.set(`companion/${game.id}/log`, new Uint8Array([4]), 78);
  }
  await store.set("meta/rom-sources", new Uint8Array([5]), 79);
  const all = async () => {
    const out: Record<string, unknown> = {};
    for (const key of await store.keys("")) {
      const e = (await store.get(key))!;
      if (!key.startsWith("game/")) out[key] = [td.decode(e.bytes), e.savedAt];
      else {
        const { note: _, copies, ...rest } = JSON.parse(td.decode(e.bytes)) as StoredGame;
        out[key] = [rest, copies!.map(({ version: _v, note: _n, extras: _e, rank: _r, by: _b, facts: _f, ...c }) => c)];
      }
    }
    return out;
  };
  const before = await all();
  // Closed in the middle, the way a started game closes it.
  let seen = 0;
  const first = checkGames(store, { version: "2.0", told: () => ++seen === 3 && first.stop() });
  await first.finished;
  const by = async () => (await storedGames(store)).filter((g) => g.copies!.every((c) => c.by === "2.0")).length;
  assert.equal(await by(), 3, "what was done is kept");
  assert.deepEqual(await all(), before);
  // A game taken out while its file is being read does not come back.
  const [gone] = (await storedGames(store)).filter((g) => g.copies!.some((c) => c.by !== "2.0"));
  let reads = 0;
  const get = store.get.bind(store);
  store.get = async (key) => {
    if (key.startsWith("rom/") && reads++ === 0) {
      await second.pause();
      await removeGame(store, gone.id);
      second.resume();
      reads = 1;
    }
    return get(key);
  };
  const second = checkGames(store, { version: "2.0", told: () => {} });
  await second.finished;
  store.get = get;
  assert.equal(reads, 4, "only the four games left were opened");
  assert.equal(
    (await storedGames(store)).some((g) => g.id === gone.id),
    false,
  );
  const after = await all();
  for (const key of [`game/${gone.id}`, ...gone.copies!.map((c) => c.rom)]) delete before[key];
  assert.deepEqual(after, before, "saves, records, ids, titles, the order of the copies: all as they were");
  assert.ok((await storedGames(store)).every((g) => g.note !== "an old note" && g.copies!.every((c) => c.facts)));
  // Given the records the list has just read, it reads again only one that another version left.
  const read = await storedGames(store);
  read[0].copies![0].by = "1.0";
  const again: string[] = [];
  store.get = async (key) => {
    again.push(key);
    return get(key);
  };
  await checkGames(store, { version: "2.0", read, told: () => {} }).finished;
  store.get = get;
  assert.deepEqual(again, [`game/${read[0].id}`]);
});
