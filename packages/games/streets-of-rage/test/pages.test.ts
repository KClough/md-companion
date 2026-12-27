import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { foesOf, padButtons, read, SHEET } from "../facts.ts";
import { follower } from "../pages.ts";

const copy = findGames()
  .filter((g) => g.known.game.id === "streets-of-rage")
  .flatMap((g) => g.copies ?? [])
  .find((c) => c.identity.support === "supported");

test("Round 1: a foe's strength is followed, a blow takes what the page says, the police clear the street", (t) => {
  if (!copy) return t.skip("no verified Streets of Rage ROM found");
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(copy.path))));
  const run = (n: number, b = "") => {
    m.setButtons(0, b ? buttonMask(b) : 0);
    for (let i = 0; i < n; i++) m.runFrame();
    m.setButtons(0, 0);
  };
  run(360);
  for (let k = 0; k < 14 && !(u16(m.ram, 0xff00) === 0x16 && m.vdp.reg[18] === 4); k++) {
    run(5, "Start");
    run(90);
  }
  run(540);
  run(660, "Right");
  run(120);
  const street = follower(read);
  const first = street(m.ram)!;
  assert.equal(read(m.ram)!.fighter, 1);
  const [foe] = first.foes;
  assert.ok(foe && foe.left === foe.full && !foe.guardian);
  assert.deepEqual(padButtons(m.ram), { special: "A", attack: "B", jump: "C" });

  // The foe put in front of the fighter; with the second control setting the A button is the blow.
  const at = 0xb900 + foe.slot * 0x80;
  const x = u16(m.ram, 0xb810) + 30;
  m.ram.set([x >> 8, x & 255], at + 0x10);
  m.ram.set(m.ram.subarray(0xb814, 0xb816), at + 0x14);
  m.ram[0xffc9] = 1;
  assert.equal(padButtons(m.ram).attack, "A");
  let least = foe.left;
  const watch = (n: number, b = "") => {
    m.setButtons(0, b ? buttonMask(b) : 0);
    for (let i = 0; i < n; i++) {
      m.runFrame();
      least = Math.min(least, foesOf(m.ram).find((f) => f.slot === foe.slot)?.left ?? least);
    }
    m.setButtons(0, 0);
  };
  watch(3, "A");
  watch(7);
  watch(3, "A");
  watch(30);
  assert.ok(foe.left - least >= Number(SHEET.moves[0].harm[1]), "a blow took strength");
  assert.equal((foe.left - least) % Number(SHEET.moves[0].harm[1]), 0);
  assert.equal(street(m.ram)!.foes.find((f) => f.slot === foe.slot)?.full, foe.full);

  // The police: C under the second setting.
  run(5, "C");
  run(600);
  assert.deepEqual(
    foesOf(m.ram).filter((f) => f.slot === foe.slot),
    [],
  );
});
