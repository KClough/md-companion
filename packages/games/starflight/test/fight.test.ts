// The gun in use against the ship ahead (fight.ts) and the Fight panel's card of it: the sums on an
// invented gun rack; then, with local game files (skipped without them), a saved fight. Where weapons,
// a race or hit points are written into memory the test says so: a made-up case, the shots are the game's.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { portFacts } from "../choice.ts";
import type { Weapon } from "../choice.ts";
import { combatHtml } from "../companion/html/ship.ts";
import { fightHtml } from "../companion/screen/ship.ts";
import { decodeGameState } from "../core/ram/decode.ts";
import { aimOf, readAim } from "../fight.ts";
import type { FightNow } from "../fight.ts";
import { game } from "../module.ts";
import { ownRom00, ownRomFile } from "./ownfiles.ts";

const gun = (name: string, high: number, reload: number, more: Partial<Weapon> = {}): Weapon => ({
  name,
  buy: 0,
  sell: 0,
  low: high,
  high,
  fuel: 2,
  reload,
  charge: 0,
  far: 1,
  ...more,
});
/** Invented guns: the first two do nothing to race 5. */
const GUNS = [
  gun("Popgun", 2, 10, { spared: { race: 5, hit: 0 } }),
  gun("Bees", 10, 6, { far: 0.5, spared: { race: 5, hit: 0 } }),
  gun("Torch", 20, 10, { far: 0 }),
  gun("Burner", 28, 14, { low: 2, charge: 55, spared: { race: 5, hit: 24 } }),
  gun("Lancet", 12, 14),
];
const NOW: FightNow = { gun: 1, on: true, broken: false, owned: 0b1, race: 7, fuel: 5300, heading: 0 };
const ship = (hitPoints: number, x: number, y: number) => ({ hitPoints, destroyed: hitPoints < 0, from: { x, y } });

test("the ship ahead, the hits it still stands and the seconds of fire they take", () => {
  // The nose points up: the second ship is ahead of it, the first nearer but behind.
  const a = aimOf(GUNS, NOW, [ship(5, 0, 30), ship(9, 4, -60)])!;
  assert.deepEqual([a.ship, a.gun, a.more, a.unit], [1, "Popgun", 5, "more hits"]);
  assert.equal(a.says, "About a second of fire");
  assert.deepEqual([a.damage, a.fuel], ["12 damage a second", "0.2 fuel a shot"]);
  // At exactly 0 a ship still flies: the hit after that ends it.
  assert.equal(aimOf(GUNS, NOW, [ship(10, 0, -50)])!.more, 6);
  assert.deepEqual([aimOf(GUNS, NOW, [ship(1, 0, -50)])!.more, aimOf(GUNS, NOW, [ship(1, 0, -50)])!.unit], [1, "more hit"]);
  // Turned round, the other one is ahead.
  assert.equal(aimOf(GUNS, { ...NOW, heading: 180 }, [ship(5, 0, 30), ship(9, 4, -60)])!.ship, 0);
  // Wreckage does not count, and with nobody left there is nothing to say.
  assert.equal(aimOf(GUNS, NOW, [ship(-3, 0, -50), ship(9, 0, 50)])!.ship, 1);
  assert.equal(aimOf(GUNS, NOW, [ship(-3, 0, -50)]), null);
});

test("a gun that does nothing to them, or does not reach, says so, and names the better one aboard by the presses of B", () => {
  const bees = { ...NOW, gun: 2, owned: 0b10011 };
  const none = aimOf(GUNS, { ...bees, race: 5 }, [ship(40, 0, -50)])!;
  assert.deepEqual([none.more, none.ink, none.says, none.damage, none.fuel], [0, "bad", "This gun does nothing to them", "", ""]);
  assert.equal(none.better, "Press B for the Lancet");
  // From the first gun the good one is two presses away, past the other that does nothing.
  assert.equal(aimOf(GUNS, { ...bees, gun: 1, race: 5 }, [ship(40, 0, -50)])!.better, "Press B twice for the Lancet");
  // Nothing aboard helps: nothing is promised.
  assert.equal(aimOf(GUNS, { ...bees, owned: 0b11, race: 5 }, [ship(40, 0, -50)])!.better, "");
  const torch = aimOf(GUNS, { ...NOW, gun: 3, owned: 0b101 }, [ship(40, 0, -50)])!;
  assert.deepEqual(
    [torch.more, torch.says, torch.damage],
    [3, "Too far: this gun needs to be close", "0 damage a second here, 120 close up"],
  );
  assert.equal(torch.better, "Press B for the Popgun");
  assert.equal(aimOf(GUNS, { ...NOW, gun: 3, owned: 0b101 }, [ship(40, 0, -30)])!.says, "Under a second of fire");
  // The slow one by where the ship is.
  assert.equal(aimOf(GUNS, bees, [ship(400, 0, -60)])!.damage, "50 damage a second here, 100 close up");
  assert.equal(aimOf(GUNS, bees, [ship(400, 0, -60)])!.says, "About 8 seconds of fire");
  assert.equal(aimOf(GUNS, bees, [ship(400, 0, -30)])!.says, "About 4 seconds of fire");
  // One that charges against those it only hurts half charged.
  const burner = { ...NOW, gun: 4, owned: 0b1000 };
  assert.deepEqual(
    [aimOf(GUNS, burner, [ship(100, 0, -50)])!.more, aimOf(GUNS, burner, [ship(100, 0, -50)])!.unit],
    [4, "more full shots"],
  );
  const part = aimOf(GUNS, { ...burner, race: 5 }, [ship(100, 0, -50)])!;
  assert.deepEqual([part.more, part.unit, part.says], [5, "more hits", "Only part-charged shots hurt them"]);
});

test("a gun that cannot fire says why before anything else", () => {
  const at = [ship(40, 0, -50)];
  assert.equal(aimOf(GUNS, { ...NOW, broken: true }, at)!.says, "Weapons have failed: repair them");
  assert.equal(aimOf(GUNS, { ...NOW, fuel: 0 }, at)!.says, "No fuel left to fire with");
  const off = aimOf(GUNS, { ...NOW, on: false, gun: 0 }, at)!;
  assert.deepEqual([off.gun, off.more, off.says], ["Weapons off", 0, "The Navigator turns them on: Weapons"]);
  assert.equal(aimOf(GUNS, { ...NOW, on: false, gun: 0, owned: 0 }, at)!.gun, "No weapons aboard");
});

test("a fight the fuel cannot win: that comes first, and no gun is named that cannot win it either", () => {
  // 301 hits at 0.2 fuel, with 6.6 aboard.
  const low = { ...NOW, fuel: 66 };
  const a = aimOf(GUNS, low, [ship(600, 0, -50)])!;
  assert.deepEqual([a.more, a.says, a.better, a.warn], [301, "", "", "Fuel for only 33 shots: not enough to win"]);
  // Enough for the ship ahead, but not for the two of them.
  assert.equal(aimOf(GUNS, low, [ship(40, 0, -50)])!.warn, "");
  assert.match(aimOf(GUNS, low, [ship(40, 0, -50), ship(40, 0, 50)])!.warn, /not enough to win/);
  // The stronger gun ends it in 9 shots: worth turning to.
  assert.equal(aimOf(GUNS, { ...low, owned: 0b10001 }, [ship(100, 0, -50)])!.better, "Press B for the Lancet");
  const h = fightHtml(scene(a));
  const at = ["Popgun", "Fuel for only 33 shots", "The same fuel flies the ship home", ">301<"].map((x) => h.indexOf(x));
  assert.ok(
    at.every((n, i) => n >= 0 && (!i || n > at[i - 1])),
    at.join(),
  );
});

// ---- the panel

const systems = [100, 100, 100, 100, 100, 90];
const foe = { ...ship(9, 0, -50), type: "Scout ship", weapon: "Lance", full: 70, facing: null, picture: null };
const scene = (aim: unknown) =>
  ({
    v: {
      state: {
        location: { class: "hyperspace" },
        ship: { fuel: 5.3 },
        crew: [],
        combat: {
          look: 14,
          shields: 80,
          shieldsRaised: true,
          armor: 60,
          damage: 8,
          systems,
          enemies: [foe],
          enemyShieldsRaised: true,
          enemyWeaponsArmed: true,
          aim,
        },
      },
      campaign: { journal: [] },
      status: { jumps: 0 },
    },
    size: { width: 400, height: 300, mm: 3 },
    dpr: 1,
    art: null,
  }) as never;

test("the panel: the gun and the hits left come first, our shields, armor and fuel stand together; no gun card when nobody is left", () => {
  const h = fightHtml(scene(aimOf(GUNS, NOW, [foe])));
  const order = ["Popgun", ">5<", "more hits", "About a second of fire", "Them", "Scout ship"].map((x) => h.indexOf(x));
  assert.ok(
    order.every((n, i) => n >= 0 && (!i || n > order[i - 1])),
    order.join(),
  );
  // Ours stand together under the radar.
  assert.match(h, /data-view="radar".*>80<.*Shields.*>60<.*Armor.*>5\.3<.*Fuel.*data-key="gun"/);
  assert.doesNotMatch(fightHtml(scene(null)), /data-key="gun"/);
  // The page beside the game on a PC says the same.
  assert.match(combatHtml((scene(aimOf(GUNS, NOW, [foe])) as { v: never }).v), /Popgun: 5 more hits\. About a second of fire\./);
  assert.doesNotMatch(combatHtml((scene(null) as { v: never }).v), /more hits/);
});

// ---- the running game

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const rom00 = ownRom00();
const saved = (name: string) => localPath(`states/starflight/${name}.state`);
const need = !rom ? "needs a ROM in the library" : existsSync(saved("fight_shields_hit")) ? false : "needs the saved fight";

test("both revisions keep the race that four guns do nothing to beside each gun's damage", {
  skip: rom && rom00 ? false : "needs both ROMs",
}, () => {
  for (const r of [rom!, rom00!])
    assert.deepEqual(
      portFacts(r)!.weapons.map((w) => w.spared ?? null),
      [{ race: 2, hit: 0 }, { race: 2, hit: 0 }, { race: 2, hit: 0 }, { race: 2, hit: 24 }, { race: 2, hit: 0 }, null, null, null],
    );
});

class Fight {
  m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  start = decodeState(new Uint8Array(readFileSync(saved("fight_shields_hit")))) as MachineState;
  constructor() {
    this.m.restore(this.start);
  }
  w(a: number): number {
    return (this.m.ram[a] << 8) | this.m.ram[a + 1];
  }
  put(a: number, v: number): void {
    this.m.ram.set([(v >> 8) & 255, v & 255], a);
  }
  run(button: Parameters<typeof buttonMask>[0] | null): void {
    this.m.setButtons(0, button ? buttonMask(button) : 0);
    this.m.runFrame();
  }
  get aim() {
    return readAim(rom!, this.m.ram, decodeGameState(this.m.ram, rom!).combat);
  }
  get left(): number {
    return (this.w(0xb4a8) << 16) >> 16;
  }
  /** Made up: guns fitted by hand (one bit each), the enemy's hit points, and the race. */
  makeUp(guns: number, use: number, hitPoints: number, race = 7): void {
    this.m.restore(this.start);
    this.m.ram[0x999b] = guns;
    const word = (0x20000000 | (guns << 15) | (this.w(0x9a1e) & 0x7c00)) >>> 0;
    this.put(0x9a1c, word >>> 16);
    this.put(0x9a1e, word & 0xffff);
    this.put(0xb47e, use);
    this.put(0xb482, portFacts(rom!)!.weapons[use - 1].reload);
    this.put(0x9572, 9000);
    this.put(0xb7c6, 9000);
    this.put(0xb4a8, hitPoints);
    this.put(0x9ca4, race);
  }
  /** Fire held with the enemy kept in the line of fire, until it is gone or the frames are over. */
  fire(frames: number, seen: (hit: number) => void = () => {}): void {
    const charge = portFacts(rom!)!.weapons[this.w(0xb47e) - 1].charge;
    for (let n = 0, was = this.left; n < frames && was >= 0; n++) {
      this.put(0x85c6, 40);
      this.put(0xb48c, this.w(0x85b8) + 24 * 64);
      this.put(0xb48e, this.w(0x85ba) + 4 * 64);
      this.run(!charge || n % 50 < 46 ? "A" : null);
      if (this.left !== was) seen(was - this.left);
      was = this.left;
    }
  }
}

test("the saved fight as it stands: the gun, its reach and the hits left; nothing once the fight is over", { skip: need }, () => {
  const p = new Fight();
  assert.deepEqual([p.aim!.gun, p.aim!.more, p.aim!.fuel], ["Pulse Cannon", 35, "0.1 fuel a shot"]);
  p.put(0xad5c, 0); // made up: the encounter's own flag off
  assert.equal(p.aim, null);
});

test("a whole fight by button presses, nothing written: the count falls by one at every hit and ends at the last", { skip: need }, () => {
  const p = new Fight();
  let hits = 0,
    before = p.aim!;
  for (let n = 0; n < 1500; n++) {
    const state = decodeGameState(p.m.ram, rom!),
      { from } = state.combat!.enemies[before.ship];
    // Left and Right keep the nose on it, Fire is held while it is about there.
    const off = (((Math.atan2(from.x, -from.y) * 180) / Math.PI - state.location.headingDegrees! + 900) % 360) - 180;
    p.m.setButtons(0, (off > 8 ? buttonMask("Right") : off < -8 ? buttonMask("Left") : 0) | (Math.abs(off) < 25 ? buttonMask("A") : 0));
    p.m.runFrame();
    const now = p.aim;
    if (!now) break;
    if (now.more !== before.more) {
      hits++;
      assert.equal(now.more, before.more - 1);
    }
    before = now;
  }
  assert.equal(p.aim, null, "the ship is gone");
  assert.deepEqual([before.more, hits], [1, 34]);
});

test("made-up fights: each gun ends the ship with the hits the panel told, and B goes to the next gun aboard", { skip: need }, () => {
  const p = new Fight();
  for (const [i, x] of portFacts(rom!)!.weapons.entries()) {
    for (const points of [x.high * 3, x.high * 3 - 1]) {
      p.makeUp(1 << i, i + 1, points);
      const told = p.aim!.more;
      let hits = 0;
      p.fire(400, () => hits++);
      assert.ok(p.left < 0, x.name);
      // A full charge swings between two strengths, so that one may take a shot more.
      assert.ok(hits === told || (x.charge > 0 && hits === told + 1), `${x.name} with ${points}: ${hits} hits, told ${told}`);
    }
  }
  p.makeUp(0b10100001, 1, 70);
  const guns = [p.aim!.gun];
  for (let k = 0; k < 3; k++) {
    for (let n = 0; n < 30; n++) p.run(n < 4 ? "B" : null);
    guns.push(p.aim!.gun);
  }
  assert.deepEqual(guns, ["Pulse Cannon", "Lance", "Phaser", "Pulse Cannon"]);
});

test("made-up fights: the race that some guns do nothing to loses nothing to them, and a failed or empty gun fires nothing", {
  skip: need,
}, () => {
  const p = new Fight();
  for (const [i, x] of portFacts(rom!)!.weapons.entries()) {
    p.makeUp(1 << i, i + 1, 2000, 2);
    const none = p.aim!.says === "This gun does nothing to them",
      taken = new Set<number>();
    p.fire(200, (hit) => taken.add(hit));
    assert.equal(p.left === 2000, none, x.name);
    if (x.charge) assert.deepEqual([[...taken], p.left < 2000], [[24], true]);
  }
  for (const stop of [() => (p.m.ram[0xc50d] |= 32), () => p.put(0x9572, 0)]) {
    p.makeUp(2, 2, 2000);
    stop();
    assert.match(p.aim!.says, /have failed|No fuel/);
    p.fire(120);
    assert.equal(p.left, 2000);
  }
});
