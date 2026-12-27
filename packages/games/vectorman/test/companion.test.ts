// The second screen's facts against the game's own counts and routines, on day 1 as it starts by buttons.
import assert from "node:assert/strict";
import { test } from "node:test";
import { u16 } from "../../shared/bytes.ts";
import { guardian, sameGame, status, tally, treasure, watch, ways } from "../facts.ts";
import { artIsThere } from "../picture.ts";
import { power, press, rom, toDay } from "./play.ts";

test("Day 1: every photon and TV set is found, a taken photon goes, and the picture is whole", { skip: !rom }, () => {
  assert.ok(sameGame(rom!) && artIsThere(rom!));
  const m = power(60);
  toDay(m, 0, 60);
  let size = "";
  const pictures = watch(m, { push: (kind, fields) => void (kind === "art_map" && (size = `${fields.width}x${fields.height}`)) });
  for (let f = 0; f < 420; f++) {
    m.runFrame();
    pictures.afterFrame?.();
  }
  assert.equal(size, "8192x1536");
  const before = status(m.ram)!;
  const all = treasure(rom!, m.ram);
  assert.equal(all.sets.length, before.setsOf);
  assert.equal(all.photons.length, before.photonsOf);
  assert.deepEqual(new Set(ways(rom!, m.ram).map((w) => w.kind)), new Set(["drill", "bomb"]));
  assert.equal(guardian(m.ram), null);
  press(m, "Right", 90);
  const after = status(m.ram)!;
  assert.ok(after.photons > 0, "a photon was taken");
  assert.equal(treasure(rom!, m.ram).photons.length, before.photonsOf - after.photons);
  assert.equal(after.score, after.photons * 10);
  // What the end of the day would bring; nothing was shot at.
  assert.equal(tally(after).find((l) => l.name === "No shot fired")!.now, 50000);
  press(m, "B", 6);
  assert.equal(tally(status(m.ram)!).find((l) => l.name === "No shot fired")!.now, 0);
});

test("Day 7: the guardian's strength falls by one for a hit", { skip: !rom }, () => {
  const m = power(60);
  toDay(m, 6, 60);
  press(m, "", 200);
  const first = guardian(m.ram)!;
  assert.equal(first.left, first.full);
  // The game's own hit, as a shot gives it.
  const { r } = m.cpu;
  const [kept, pc] = [r.slice(), m.cpu.pc];
  const sp = ((r[15] & 0xffff) - 0x40) & 0xfffe;
  m.ram.fill(0, sp, sp + 4);
  r[0] = 1;
  r[12] = 0xffff0000 | u16(m.ram, 0xecac);
  r[15] = 0xffff0000 | sp;
  m.cpu.pc = 0x5e3b4;
  for (let i = 0; i < 20000 && m.cpu.pc !== 0; i++) m.cpu.step();
  r.set(kept);
  m.cpu.pc = pc;
  assert.equal(guardian(m.ram)!.left, first.full - 1);
});
