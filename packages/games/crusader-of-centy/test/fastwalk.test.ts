// The Walking speed Tweak: the patch and its sum on every copy, the new code by itself on a bare
// 68000 with a small memory of its own, and the running game from the private town state, by buttons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MAIN, localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { patchValid, writePatch } from "../../../machine/src/patch.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { M68k } from "../../../machine/src/m68k.ts";
import { FAST_WALKING, houseRules } from "../houserules.ts";
import { identify, region, ROM_SIZE } from "../builds.ts";
import { game } from "../module.ts";

const rule = houseRules[0]!;
const dir = join(MAIN, "genesis-roms", "Crusader of Centy");
const copies = (existsSync(dir) ? readdirSync(dir) : [])
  .filter((n) => /\.(gen|md|bin|smd)$/i.test(n))
  .map((n) => cartridgeImage(new Uint8Array(readFileSync(join(dir, n)))))
  .map((rom) => ({ rom, id: identify(rom) }))
  .filter((c) => c.id.support !== "not-this-game");
const wordSum = (rom: Uint8Array) => {
  let sum = 0;
  for (let i = 0x200; i < rom.length; i += 2) sum = (sum + rom[i]! * 256 + rom[i + 1]!) & 0xffff;
  return sum;
};

test("the game offers the Tweak, asks for the pad that has the buttons, and each version has its own patch", () => {
  assert.equal(game.houseRules, houseRules);
  assert.equal(rule.sixButton, true);
  assert.equal(new Set(FAST_WALKING.map((p) => p.edits[0]!.at)).size, 4);
  for (const p of FAST_WALKING) assert.ok(patchValid(p, ROM_SIZE));
  assert.equal(rule.patchFor!(new Uint8Array(ROM_SIZE)), null, "another ROM is refused");
});

test("every copy the app knows takes one patch, keeps its sum and comes back byte for byte", { skip: !copies.length }, () => {
  for (const { rom, id } of copies) {
    const patch = rule.patchFor!(rom);
    assert.ok(patch, id.crc32);
    const plain = rom.slice();
    const sum = wordSum(rom);
    writePatch(rom, patch, true);
    assert.equal(wordSum(rom), sum, id.crc32);
    assert.notDeepEqual(rom, plain);
    writePatch(rom, patch, false);
    assert.deepEqual(rom, plain);
    plain[patch.edits[0]!.at]! ^= 1;
    assert.equal(rule.patchFor!(plain), null, "one changed byte at the place is refused");
  }
});

/** A bare 68000 with a ROM and a blank 64 KiB of memory of its own: runs from `from` until it reaches `to`. */
function alone(rom: Uint8Array, ram: Uint8Array, from: number, to: number, d: number[] = []) {
  const cell = (a: number): [Uint8Array, number] => ((a &= 0xffffff) >= 0xff0000 ? [ram, a & 0xffff] : [rom, a]);
  const read8 = (a: number) => {
    const [m, i] = cell(a);
    return m[i]!;
  };
  const write8 = (a: number, v: number) => {
    const [m, i] = cell(a);
    assert.equal(m, ram, "a write to the ROM");
    m[i] = v & 0xff;
  };
  const cpu = new M68k({
    read8,
    write8,
    read16: (a) => (read8(a) << 8) | read8(a + 1),
    write16: (a, v) => {
      write8(a, v >> 8);
      write8(a + 1, v);
    },
  });
  cpu.r.set(d);
  cpu.r[15] = 0xfffd00 | 0;
  cpu.pc = from;
  for (let i = 0; i < 120 && cpu.pc !== to; i++) cpu.step();
  assert.equal(cpu.pc, to, "it came back");
  return cpu;
}
const put = (m: Uint8Array, a: number, v: number) => {
  m[a] = (v >> 8) & 0xff;
  m[a + 1] = v & 0xff;
};
const { at: SITE } = FAST_WALKING[0]!.edits[0]!;
const BACK = SITE + 36;

/** The new code with a small table of its own: the sine and cosine it leaves, for the speeds in d0 and d1 and the words given. */
function step(words: Record<number, number>, dx = -12, dy = 0): [number, number] {
  const rom = new Uint8Array(ROM_SIZE);
  for (const e of FAST_WALKING[0]!.edits) rom.set(e.put, e.at);
  put(rom, 0x33ee2, -256);
  put(rom, 0x33ee2 + 0x80, 181);
  const ram = new Uint8Array(0x10000);
  for (const [a, v] of Object.entries(words)) put(ram, Number(a), v);
  const cpu = alone(rom, ram, SITE, BACK, [dx, dy]);
  assert.deepEqual(
    [(cpu.r[7]! << 16) >> 16, u16(ram, 0xac5e), u16(ram, 0xac60)],
    [dx, dx & 0xffff, dy & 0xffff],
    "the speeds are left alone",
  );
  return [(cpu.r[5]! << 16) >> 16, (cpu.r[4]! << 16) >> 16];
}
const PLAIN = [-256, 181];
const FAST = [-436, 308];
/** X and the left button held. */
const WALK = { 0xf802: 0x0404 };

test("the new code makes the running partner's step only while X, Y or Z and a direction are held on plain ground", () => {
  assert.deepEqual(step(WALK), FAST);
  for (const extra of [1, 2, 4]) assert.deepEqual(step({ 0xf802: 0x0400 | extra }), FAST);
  assert.deepEqual(step({ 0xf802: 0x0400 }), PLAIN, "no extra button");
  assert.deepEqual(step({ 0xf802: 0x0408 }), PLAIN, "Mode is not one of them");
  assert.deepEqual(step({ 0xf802: 0xf004 }), PLAIN, "no direction");
  // Every state that is not plain walking, each alone, in either byte and in either word of a long.
  const words = {
    "floor and control": 0xb0a4,
    stance: 0xac06,
    "in the air": 0xac74,
    "no steering": 0xac98,
    "over or under": 0xac9c,
    "sword out": 0xb0be,
    charging: 0xb0c4,
    "attack at work": 0xb5f8,
    "facing held": 0xb0e4,
    "running partner": 0xb0ea,
    "slow ground": 0xb0ec,
    "knocked about": 0xb0f4,
    "on an object": 0xb0f8,
    "moving box": 0xb128,
  };
  const longs = { control: 0xb0a4, "carried across": 0xac2a, "carried down": 0xac2e, "slide across": 0xac3a, "slide down": 0xac3e };
  const all = [
    ...Object.entries(words),
    ...Object.entries(longs),
    ...Object.entries(longs).map(([n, a]): [string, number] => [n + ", low word", a + 2]),
  ];
  for (const [name, a] of all) for (const v of [1, 0x100, 0x8000]) assert.deepEqual(step({ ...WALK, [a]: v }), PLAIN, name);
  for (const [dx, dy] of [
    [12, 0],
    [0, 12],
    [12, -12],
    [1, 1],
  ] as const)
    assert.deepEqual(step(WALK, dx, dy), FAST);
  for (const v of [13, -13, 24, 36])
    for (const [dx, dy] of [
      [v, 0],
      [0, v],
    ] as const)
      assert.deepEqual(step(WALK, dx, dy), PLAIN, "a running partner is never sped up");
});

test("with no extra button held the step leaves the same registers, flags and memory in the same cycles as the game's own", {
  skip: !copies.length,
}, () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 0x7fffffff) % n;
  for (const { rom, id } of copies.filter((c) => c.id.support === "supported")) {
    const patch = rule.patchFor!(rom)!;
    const patched = rom.slice();
    writePatch(patched, patch, true);
    const site = patch.edits[0]!.at;
    for (let i = 0; i < 60; i++) {
      const ram = new Uint8Array(0x10000).map(() => random(256));
      ram[0xf803] = 0;
      put(ram, 0xac4c, random(32) * 8);
      // The slide: none, small, or past its limit, either way.
      for (const a of [0xac3a, 0xac3e]) put(ram, a, [0, 1, -2, 9, -10][random(5)]!);
      for (const a of [0xac3c, 0xac40]) put(ram, a, random(2) * 0x1234);
      const d = Array.from({ length: 8 }, () => random(0x7fffffff) - 0x3fffffff);
      d[0] = random(60) - 30;
      const was = ram.slice();
      const old = alone(rom, was, site, site + 36, d);
      const now = alone(patched, ram, site, site + 36, d);
      const seen = (c: M68k) => [c.r.join(), c.n, c.z, c.v, c.c, c.x, c.cycles].join(" ");
      assert.equal(seen(now), seen(old), id.crc32);
      ram.fill(0, 0xfcf0, 0xfd00); // the return address of the call the new code does without
      was.fill(0, 0xfcf0, 0xfd00);
      assert.deepEqual(ram, was);
    }
  }
});

for (const { rom, id } of copies.filter((c) => c.id.support === "supported" && /^(US|Europe)$/.test(c.id.version ?? ""))) {
  const path = localPath("states/crusader-of-centy/town-" + id.crc32 + ".state");
  test(id.version + ": held walks faster, let go is normal on the next frame, not held is the original", {
    skip: !existsSync(path),
  }, () => {
    const make = (on: boolean) => {
      const m = new Genesis(rom, { version: versionRegister(region(rom)), sound: true, battery: true, sixButton: rule.sixButton });
      m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
      if (on) assert.equal(m.applyPatch(rule.patchFor!(rom)!), "done");
      return m;
    };
    const x = (m: Genesis) => u16(m.ram, 0xac12);
    const [plain, ready, held] = [make(false), make(true), make(true)];
    const all = [plain, ready, held];
    const run = (buttons: string, n: number, extra = "") => {
      for (let i = 0; i < n; i++)
        for (const m of all) {
          m.setButtons(0, buttonMask(m === held ? buttons + extra : buttons));
          m.runFrame();
        }
    };
    /** The game's memory without the pad words and the stack bytes already used and done with. */
    const memory = (m: Genesis) => {
      const ram = m.ram.slice();
      ram.fill(0, 0xfd00, Math.min(...all.map((q) => q.cpu.r[15]! & 0xffff)));
      return ram.fill(0, 0xf802, 0xf80c);
    };
    const from = x(plain);
    run("Left", 60, " X");
    assert.equal(from - x(plain), 120);
    assert.equal(from - x(held), 204);
    assert.deepEqual(memory(ready), memory(plain));
    const before = x(held);
    const plainBefore = x(plain);
    run("Left", 16);
    assert.equal(before - x(held), plainBefore - x(plain));
    // Standing still, the button does nothing to a swing or the menu.
    const [still, stillHeld] = [make(true), make(true)];
    for (const [buttons, n] of [
      ["A", 4],
      ["", 20],
      ["Start", 2],
      ["", 60],
    ] as const)
      for (let i = 0; i < n; i++) {
        still.setButtons(0, buttonMask(buttons));
        stillHeld.setButtons(0, buttonMask(buttons + " X"));
        still.runFrame();
        stillHeld.runFrame();
      }
    assert.deepEqual([x(stillHeld), u16(stillHeld.ram, 0xac00)], [x(still), u16(still.ram, 0xac00)]);
    assert.equal(u16(still.ram, 0xac00), 0, "the menu opened");
  });
}
