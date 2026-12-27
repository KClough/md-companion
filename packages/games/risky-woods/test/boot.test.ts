import assert from "node:assert/strict";
import { test } from "node:test";
import { computeChecksum, readCartridge } from "../../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../../machine/src/game.ts";
import { advance, power, options, rom } from "./play.ts";
import { game } from "../module.ts";

test("Risky Woods boots through its own longword sum and takes the selected timing", { skip: !rom }, () => {
  assert.ok(rom);
  const cart = readCartridge(rom);
  assert.equal(game.identify(rom).support, "supported");
  assert.equal(cart.regions, "UE");
  const region = game.region?.(rom);
  assert.equal(versionRegister(resolveConsole(region, cart.regions, undefined)), 0xa0);
  assert.equal(resolveConsole(region, cart.regions, "60"), "overseas");
  assert.equal(resolveConsole(region, cart.regions, "50"), "europe");
  assert.equal(computeChecksum(rom), cart.checksum);
  for (const hz of [60, 50] as const) {
    const m = power(hz);
    assert.ok(m.sound);
    assert.equal(m.vdp.linesPerFrame, hz === 60 ? 262 : 313);
    let compared = false,
      passed = false;
    m.onExec(0xcdf4e, () => {
      assert.equal(m.cpu.r[8], 0xcdf34);
      assert.equal(m.cpu.r[0] >>> 0, 0x9bea84d9);
      compared = true;
    });
    m.onExec(0xcdf56, () => {
      passed = true;
    });
    advance(m, 305);
    assert.ok(compared && passed);
    assert.equal(m.vdp.reg[18], 0);
    const title = m.renderer!.pixels.slice();
    const state = m.snapshot();
    advance(m, 500, options);
    assert.notDeepEqual(m.renderer!.pixels, title);
    assert.equal(m.vdp.reg[18], 0);
    m.restore(state);
    advance(m, 1180);
    assert.equal(m.vdp.reg[18], 0x96);
    assert.equal(m.ram[0x14c5], 1);
    assert.ok(m.ram[0x11d0] > 0);
  }
});
