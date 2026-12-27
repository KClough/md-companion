// The ways out and the chests as the cartridge has them, and what the Map says before and after a tap.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath, MAIN } from "../../shared/localdata.ts";
import { keyLines } from "../mappanel.ts";
import { game } from "../module.ts";
import { observer } from "../panels.ts";
import { AREA_LIST, chestsLeft, holds, insides, left, roomCount, roomPlan } from "../scripts.ts";
import { friend } from "../status.ts";
import { setFlag } from "./madeup.ts";

const dir = join(MAIN, "genesis-roms", "Monster World IV");
const copies = existsSync(dir)
  ? readdirSync(dir)
      .filter((name) => /\.(gen|md|bin)$/i.test(name))
      .map((name) => new Uint8Array(readFileSync(join(dir, name))))
      .filter((rom) => game.identify(rom).support === "supported")
  : [];
const mini = copies.find((rom) => game.identify(rom).version?.includes("Genesis Mini"));
const village = localPath("states/monster-world-4/village-mini.state");
const key = (area: number, room: number) => area * 65536 + room;

test("every copy has the same ways out and chests", { skip: !mini }, () => {
  const all = (rom: Uint8Array) =>
    JSON.stringify(AREA_LIST.map((a) => Array.from({ length: roomCount(rom, a) }, (_, n) => roomPlan(rom, key(a, n)))));
  const first = all(mini!);
  for (const rom of copies) assert.ok(all(rom) === first, String(game.identify(rom).version));
  // A room that no way leads out of is a wizard's, a trial's end or a scene's.
  const closed = AREA_LIST.flatMap((a) => Array.from({ length: roomCount(mini!, a) }, (_, n) => key(a, n))).filter(
    (k) => !roomPlan(mini!, k).ways.length,
  );
  assert.deepEqual(closed, [key(5, 7), key(5, 8), key(12, 1), key(13, 0), key(13, 21), key(14, 23), key(15, 12), key(16, 0), key(17, 4)]);
});

test("a locked door is shut until its flag is set, and an open chest is no longer left", { skip: !mini }, () => {
  const ram = new Uint8Array(65536);
  const locked = roomPlan(mini!, key(13, 1)).ways.filter((w) => w.to === key(13, 5) && w.y === 480);
  assert.equal(locked.length, 1);
  assert.equal(holds(ram, locked[0]!.when), false);
  setFlag(ram, 0x14f);
  assert.equal(holds(ram, locked[0]!.when), true);

  const chest = left(roomPlan(mini!, key(0, 8)), ram);
  assert.deepEqual(
    chest.map((c) => insides(mini!, c)),
    ["5 Life Drops"],
  );
  setFlag(ram, 0x113);
  assert.deepEqual(left(roomPlan(mini!, key(0, 8)), ram), []);
  // A freed spirit shuts its dungeon: what was left there is not promised any more.
  assert.ok(chestsLeft(mini!, ram).some((a) => a.area === 15));
  setFlag(ram, 0x10b);
  assert.ok(!chestsLeft(mini!, ram).some((a) => a.area === 15 || a.area === 8));
});

test("Pepelogoo has to eat after the first two spirits, and is not there from his fourth size on", () => {
  const ram = new Uint8Array(65536);
  ram[0xde2a] = 0xff;
  assert.equal(friend(ram), null);
  ram[0xde2a] = 0;
  assert.deepEqual(friend(ram), { size: 1, hungry: false });
  setFlag(ram, 0x10b);
  assert.deepEqual(friend(ram), { size: 1, hungry: true });
  ram[0xde2a] = 1;
  assert.deepEqual(friend(ram), { size: 2, hungry: false });
  ram[0xde2a] = 3;
  assert.deepEqual(friend(ram), { size: 0, hungry: false });
});

test("the Map keeps unseen ways and chests to itself until a tap, and keeps the choice", {
  skip: !mini || !existsSync(village),
}, async () => {
  const records = new Map<string, Uint8Array>();
  const store: PanelStore = {
    get: async (k) => records.get(k) ?? null,
    set: async (k, v) => void records.set(k, v),
    keys: async () => [...records.keys()],
  };
  const ram = (decodeState(new Uint8Array(readFileSync(village))) as MachineState).ram;
  const first = await observer(store, () => 0, mini!);
  first.take(0, ram, []);
  first.take(1, ram, []);
  const said = (o: typeof first) => keyLines(o.views().map!).map((l) => l.text);
  assert.deepEqual(said(first), ["Clifftop"]);
  first.act?.({ map: "land" });
  assert.deepEqual(said(first), ["Clifftop", "Asha’s house", "Estafan Road · West"]);
  assert.equal(first.views().chests, undefined);

  const again = await observer(store, () => 0, mini!);
  again.take(2, ram, []);
  assert.equal(again.views().map?.land, true);
  again.act?.({ map: "land" });
  again.act?.({ map: "secrets" });
  assert.ok(said(again).includes("No chest left here"));
  assert.ok(said(again).some((t) => t.startsWith("Asha’s house, 2 chests")));
  assert.equal(again.views().chests?.find((a) => a.area === 0)?.drops, 5);
});
