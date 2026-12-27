import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { type HouseRule, versionRegister } from "../../../machine/src/game.ts";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, type RomPatch } from "../../../machine/src/patch.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { Pilot } from "../bot/pilot.ts";
import { HOUSE_RULES, releaseOf } from "../houserules.ts";
import { FULL_HEALTH, health, hero, itemSlots } from "../memory.ts";
import { game } from "../module.ts";
import { SITES } from "../sites.ts";
import { copies, power } from "./copies.ts";

const sha = (bytes: Uint8Array) => createHash("sha1").update(bytes).digest("hex");

/** The presses that pass the title and the opening; the first panel is in play well before they end. */
/** The patch of every setting of a Tweak but Normal, as made for this ROM. */
function settings(rule: HouseRule, rom: Uint8Array): RomPatch[] {
  const made = [rule.patchFor?.(rom), ...(rule.more ?? []).map((m) => m.patchFor?.(rom))];
  return made.map((patch) => {
    assert.ok(patch, `${rule.id}: every setting has a patch for the ROM in hand`);
    return patch;
  });
}

function picture(machine: Genesis): Uint8Array {
  assert.ok(machine.renderer, "the machine draws");
  return new Uint8Array(machine.renderer.pixels.buffer);
}

function opening(machine: Genesis, frames = 1900): void {
  for (let f = 0; f < frames; f++) {
    machine.setButtons(0, f >= 300 && f % 160 >= 150 ? buttonMask("Start") : 0);
    machine.runFrame();
  }
}

test("the module is Comix Zone with a six-button pad and two Tweaks, all off unless chosen", () => {
  assert.equal(game.id, "comix-zone");
  assert.equal(game.title, "Comix Zone");
  assert.equal(game.sixButton, true);
  assert.deepEqual(
    HOUSE_RULES.map((r) => [r.id, r.normal, r.changed, ...(r.more ?? []).map((m) => m.label)]),
    [
      ["object-damage", "Normal", "Half", "None"],
      ["continues", "Normal", "More"],
    ],
  );
  assert.equal(game.houseRules, HOUSE_RULES);
  const blank = new Uint8Array(0x200000);
  assert.equal(game.identify(blank).support, "not-this-game");
  for (const rule of HOUSE_RULES) {
    for (const patch of settings(rule, blank)) {
      assert.equal(patchValid(patch, blank.length), true);
      assert.equal(patchFits(blank, patch), false, `${patch.id} refuses a ROM that is not a checked release`);
    }
  }
});

test("each release is recognised, needs its own console and holds the same routines", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  const consoles = { us: undefined, europe: "europe", japan: "japan" } as const;
  const us = found.find((c) => c.name === "us");
  for (const copy of found) {
    const identity = game.identify(copy.rom);
    assert.equal(identity.support, "supported", copy.name);
    assert.equal(identity.checksumValid, true, copy.name);
    assert.equal(game.region?.(copy.rom), consoles[copy.name], `${copy.name} console`);
    assert.equal(releaseOf(copy.rom)?.name, copy.name);
    // The header names both pads.
    assert.equal(String.fromCharCode(copy.rom[0x190], copy.rom[0x191]), "J6", copy.name);
    if (!us) continue;
    const mine = SITES[copy.name] as unknown as Record<string, { at: number; after: number }>;
    const theirs = SITES.us as unknown as Record<string, { at: number; after: number }>;
    for (const what of Object.keys(mine)) {
      for (const end of ["at", "after"] as const) {
        const a = [...copy.rom.subarray(mine[what][end], mine[what][end] + 4)];
        const b: number[] = [...us.rom.subarray(theirs[what][end], theirs[what][end] + 4)];
        assert.deepEqual(a, b, `${copy.name} ${what}.${end} holds the US copy's instruction`);
      }
    }
  }
});

test("each release plays on its own console only, as on the console itself", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const home = power(copy);
    opening(home);
    assert.ok(hero(home.ram), `${copy.name}: the first panel is reached on its own console`);
    assert.equal(health(home.ram), FULL_HEALTH, `${copy.name}: health is full`);
    // 50 Hz for Europe, 60 Hz for the others: the version register says which console this is.
    assert.equal(versionRegister(game.region?.(copy.rom)), { us: 0xa0, europe: 0xe0, japan: 0x20 }[copy.name]);
    for (const region of ["overseas", "europe", "japan"] as const) {
      if (versionRegister(region) === versionRegister(game.region?.(copy.rom))) continue;
      const other = power(copy, { region });
      opening(other);
      assert.equal(hero(other.ram), null, `${copy.name} on a ${region} console stops at the game's own lock screen`);
    }
  }
});

test("a Tweak put on and taken off again leaves the original game, frame for frame", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const plain = power(copy, { render: true });
    const touched = power(copy, { render: true });
    for (const rule of HOUSE_RULES) {
      for (const patch of settings(rule, copy.rom)) {
        assert.equal(touched.applyPatch(patch), "done", `${copy.name} ${patch.id} goes on`);
        assert.equal(touched.removePatch(patch.id), "done", `${copy.name} ${patch.id} comes off`);
      }
    }
    assert.equal(sha(touched.rom), sha(copy.rom), `${copy.name}: the ROM is as it came`);
    for (let f = 0; f < 2300; f++) {
      const buttons =
        f >= 300 && f < 1900 && f % 160 >= 150 ? buttonMask("Start") : f >= 2000 ? buttonMask(f % 80 < 40 ? "Left" : "Right+A") : 0;
      for (const m of [plain, touched]) {
        m.setButtons(0, buttons);
        m.runFrame();
      }
      if (f % 50 === 0 || f > 2200) {
        assert.equal(sha(touched.ram), sha(plain.ram), `${copy.name}: work RAM at frame ${f}`);
        assert.equal(sha(picture(touched)), sha(picture(plain)), `${copy.name}: picture at frame ${f}`);
      }
    }
  }
});

test("a saved state restores the game exactly, in the same machine and in a new one", (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  for (const copy of found) {
    const machine = power(copy);
    const pilot = new Pilot(machine);
    assert.ok(pilot.reachFirstPanel(), copy.name);
    assert.equal(pilot.pickUpAll(), 3, `${copy.name}: three items picked up`);
    const kept = encodeState(machine.snapshot());
    const slots = itemSlots(machine.ram).join();
    const play = (m: Genesis) => {
      const hashes: string[] = [];
      for (let f = 0; f < 400; f++) {
        m.setButtons(0, buttonMask(f < 200 ? "Right" : f % 20 < 4 ? "A" : "Left"));
        m.runFrame();
        if (f % 40 === 39) hashes.push(sha(m.ram));
      }
      return hashes;
    };
    const first = play(machine);
    machine.restore(decodeState(kept) as ReturnType<Genesis["snapshot"]>);
    assert.equal(itemSlots(machine.ram).join(), slots, `${copy.name}: the items are back`);
    assert.deepEqual(play(machine), first, `${copy.name}: the same presses give the same game after a restore`);
    const fresh = power(copy);
    fresh.restore(decodeState(kept) as ReturnType<Genesis["snapshot"]>);
    assert.deepEqual(play(fresh), first, `${copy.name}: and in a machine that was just switched on`);
  }
});
