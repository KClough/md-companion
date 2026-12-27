import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { reader } from "../facts.ts";
import { status } from "../status.ts";

const copy = findGames()
  .filter((g) => g.known.game.id === "streets-of-rage-3")
  .flatMap((g) => g.copies ?? [])
  .find((c) => c.identity.support === "supported" && cartridgeImage(new Uint8Array(readFileSync(c.path)))[0x1f0] === 0x55);

test("US, Stage 1: foes by name with their strength; Z does what B and C do", (t) => {
  if (!copy) return t.skip("no verified US Streets of Rage 3 ROM found");
  const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
  const m = new Genesis(rom, { sixButton: true });
  const run = (n: number, b = "") => {
    m.setButtons(0, b ? buttonMask(b.split(" ")) : 0);
    for (let i = 0; i < n; i++) m.runFrame();
    m.setButtons(0, 0);
  };
  run(360);
  for (let k = 0; k < 24 && !(u16(m.ram, 0xdf00) === 2 && u16(m.ram, 0xfb00) === 0xe); k++) {
    run(6, "Start");
    run(60);
  }
  run(540);
  const start = m.snapshot();
  const harm = (b: string): number[] => {
    m.restore(start);
    const seen = new Set<number>();
    m.setButtons(0, buttonMask(b.split(" ")));
    for (let i = 0; i < 70; i++) {
      if (i === 4) m.setButtons(0, 0);
      m.runFrame();
      if (m.ram[0xdf34] & 63) seen.add(m.ram[0xdf34] & 63);
    }
    return [...seen].sort();
  };
  assert.deepEqual(harm("Z"), harm("B C"));
  assert.deepEqual(harm("B"), [2]);
  m.restore(start);
  for (let i = 0; i < 12; i++) {
    run(40, "Right");
    run(14);
  }
  const read = reader(rom, (ram) => status(ram) !== null)!;
  const now = read(m.ram)!;
  assert.equal(now.fighter, 0);
  assert.ok(now.foes.length > 0);
  for (const f of now.foes) assert.ok(f.name && f.full! >= f.left && !f.guardian, JSON.stringify(f));
});
