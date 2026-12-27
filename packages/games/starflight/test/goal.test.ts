// The buying goal (goal.ts): one part marked in the shop, then one line of what is missing, what the ore
// aboard brings towards it and which known ore would pay the rest. Invented prices and planets; then, with a
// ROM in the library (skipped without it), the yard's own shops by button presses.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PageShelf } from "../../../companion-kit/src/pagelog.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { compareClass, compareKit, comparePod, compareSale, compareWeapon } from "../choice.ts";
import type { PortFacts, PortNow } from "../choice.ts";
import { choiceHtml as deskChoice } from "../companion/html/ship.ts";
import { choiceHtml } from "../companion/screen/choice.ts";
import { deriveRoute } from "../core/session/planner.ts";
import { goalOf, sayGoal } from "../goal.ts";
import type { Goal, KnownOre } from "../goal.ts";
import { game } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { StarflightSession } from "../session.ts";
import { ownRomFile } from "./ownfiles.ts";

const ladder = (first: number) => [1, 2, 3, 4, 5].map((n) => ({ buy: first * n, sell: first * n - 100 }));
const gun = { low: 2, high: 2, fuel: 1, reload: 10, charge: 0, far: 1 };
const F = {
  engines: ladder(1000),
  shields: ladder(2000),
  armor: ladder(3000),
  weapons: [
    { name: "Popgun", buy: 1000, sell: 500, ...gun },
    { name: "Big Gun", buy: 9000, sell: 4000, ...gun },
  ],
  kit: [{ name: "Radar", price: 700 }],
  repair: [],
  races: [],
  items: [],
  shieldsMend: true,
} as PortFacts;
const NOW = {
  mu: 1000,
  fuel: 200,
  used: 200,
  pods: 2,
  engines: 1,
  shields: 0,
  armor: 0,
  weapons: 1,
  kit: 0,
  systems: [100, 100, 100, 100, 100, 100],
  items: [],
  fuelPrice: 1000,
} as unknown as PortNow;
const NO = { engines: 0, shields: 0, armor: 0 };

test("what can be marked: a part to buy that is not aboard yet; never a sale", () => {
  assert.equal(compareClass(F, NOW, "engines", 3, NO).goal, "engines:3");
  assert.equal(compareClass(F, NOW, "engines", 1, NO).goal, undefined);
  assert.equal(compareWeapon(F, NOW, 1).goal, "weapons:1");
  assert.equal(comparePod(NOW).goal, "pods:3");
  assert.equal(comparePod({ ...NOW, pods: 16 }).goal, undefined);
  assert.equal(compareKit(F, NOW, 0, false).goal, "kit:0");
  assert.equal(compareKit(F, NOW, 0, true).goal, undefined);
  assert.equal(compareSale(F, NOW, "engines")!.goal, undefined);
});

test("the goal as the ship stands: its price after the old part, and done once it is aboard", () => {
  assert.deepEqual(goalOf(F, NOW, "engines:3"), {
    id: "engines:3",
    name: "Engines class 3",
    cost: 2100,
    mu: 1000,
    room: 800,
    sells: true,
    done: false,
  });
  assert.equal(goalOf(F, { ...NOW, engines: 3 }, "engines:3")!.done, true);
  assert.equal(goalOf(F, { ...NOW, engines: 4 }, "engines:3")!.done, true);
  assert.equal(goalOf(F, { ...NOW, engines: 0 }, "engines:3")!.cost, 3000);
  assert.deepEqual([goalOf(F, NOW, "weapons:1")!.name, goalOf(F, NOW, "weapons:1")!.cost], ["Big Gun", 9000]);
  assert.equal(goalOf(F, { ...NOW, weapons: 3 }, "weapons:1")!.done, true);
  assert.deepEqual([goalOf(F, NOW, "pods:3")!.name, goalOf(F, NOW, "pods:3")!.cost], ["Cargo pod", 500]);
  assert.equal(goalOf(F, { ...NOW, kit: 1 }, "kit:0")!.done, true);
  for (const wrong of ["engines:9", "weapons:7", "kit:3", "boats:1", "engines"]) assert.equal(goalOf(F, NOW, wrong), null);
});

const G: Goal = { id: "weapons:1", name: "Big Gun", cost: 9000, mu: 1000, room: 800, sells: false, done: false };
const ore = (name: string, price: number, where: string, away: number | null): KnownOre => ({ name, price, where, away });

test("the line: what is missing, what the ore aboard brings, and the nearest known ore that pays the rest in the room there is", () => {
  assert.equal(sayGoal({ ...G, mu: 9000 }, 500, []), "Big Gun: you can pay for it now.");
  assert.equal(sayGoal(G, 0, []), "Big Gun: 8,000 MU short.");
  assert.equal(sayGoal(G, 8000, []), "Big Gun: 8,000 MU short. The ore aboard brings 8,000: enough.");
  const known = [ore("Gold", 400, "10,20 planet 2", 30), ore("Tin", 200, "11,20 planet 1", 5), ore("Iron", 50, "9,9 planet 1", 1)];
  // 5,000 to go: 12.5 of the gold, 25.0 of the tin, 100.0 of the iron, which the hold has no room for.
  assert.equal(
    sayGoal(G, 3000, known),
    "Big Gun: 8,000 MU short. The ore aboard brings 3,000. 25.0 cubic metres of Tin would pay the rest: 11,20 planet 1, 5 map squares away.",
  );
  assert.equal(
    sayGoal({ ...G, room: 200 }, 3000, known),
    "Big Gun: 8,000 MU short. The ore aboard brings 3,000. 12.5 cubic metres of Gold would pay the rest: 10,20 planet 2, 30 map squares away.",
  );
  // No single load pays it: what a full one of the dearest brings.
  assert.equal(
    sayGoal({ ...G, room: 100 }, 0, known),
    "Big Gun: 8,000 MU short. The 10.0 cubic metres of room left, full of Gold, bring 4,000: 10,20 planet 2, 30 map squares away.",
  );
  assert.equal(sayGoal({ ...G, room: 0 }, 100, known), "Big Gun: 8,000 MU short. The ore aboard brings 100. The hold is full.");
});

test("the mark is the playthrough's own: one at a time, dropped by a tap", () => {
  const at = { frame: 0 } as never as object;
  const of = (...e: object[]) => deriveRoute(e.map((x) => ({ ...at, ...x })) as never).buy;
  assert.equal(of(), undefined);
  assert.equal(of({ type: "goal_set", buy: "engines:3" }), "engines:3");
  assert.equal(of({ type: "goal_set", buy: "engines:3" }, { type: "goal_set", buy: "pods:3" }), "pods:3");
  assert.equal(of({ type: "goal_set", buy: "engines:3" }, { type: "goal_dropped" }), undefined);
});

test("the page: a button marks what is on show, and the same place drops it; nothing where nothing can be bought", () => {
  const choice = {
    room: "yard" as const,
    id: "class:engines",
    options: [1, 2, 3].map((n) => compareClass(F, NOW, "engines", n, NO)),
    pick: 2,
  };
  assert.match(choiceHtml(choice), /data-do="buyGoal" data-buy="engines:3"[^>]*><span class="word">Set goal</);
  assert.match(choiceHtml(choice, "engines:3"), /data-do="buyGoal" data-buy=""[^>]*><span class="word">Drop goal</);
  assert.match(choiceHtml(choice, "engines:2"), /Set goal/);
  assert.doesNotMatch(choiceHtml({ ...choice, pick: 0 }), /goal</);
  const v = { state: { choice }, campaign: { plan: { buy: "engines:3" } } } as never;
  assert.match(deskChoice(v), /data-buy=""[^>]*>Drop goal</);
});

// ---- the running game

const file = ownRomFile();
const start = localPath("runtime/dev/starflight_corridor_ship_built.state");

test("in the yard by button presses: a weapon marked in the shop shows at once, a tap drops it; bought it ends, but not when the purchase is cancelled or time goes back", {
  skip: !file ? "needs a ROM in the library" : existsSync(start) ? false : "needs a saved position",
}, async () => {
  const rom = cartridgeImage(file!),
    m = new Genesis(rom, { cartridge: readCartridge(rom, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(start))) as MachineState);
  const map = new Map<string, Uint8Array>();
  const shelf = await PageShelf.load(
    {
      get: async (k) => map.get(k) ?? null,
      set: async (k, b) => void map.set(k, b),
      keys: async (p) => [...map.keys()].filter((k) => k.startsWith(p)),
    },
    { later: null },
  );
  const session = new StarflightSession(file!, shelf);
  const run = (pad: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, pad);
      m.runFrame();
      if (i % 4 === 3) session.snapshot(m.frame, m.ram);
    }
  };
  const press = (b: Parameters<typeof buttonMask>[0]) => {
    run(buttonMask(b), 4);
    run(0, 40);
  };
  run(0, 40);
  const pilot = new Pilot(true);
  pilot.ask({ on: "pilot", do: "door", id: "shipyard" });
  for (let f = 0; f < 900; f++) run(pilot.pad(m.ram, { buttons: 0, any: false }), 1);
  run(0, 60);
  press("A");
  for (let n = 0; n < 4; n++) press("Down");
  press("A");
  const offer = () => session.view().state!.choice!.options[session.view().state!.choice!.pick];
  const gunName = offer().title,
    id = offer().goal!;
  assert.equal(session.view().goal ?? null, null);
  assert.deepEqual(session.act({ on: "plan", body: { do: "buy", id: "boats:1" } }), { error: "no such part" });
  assert.deepEqual(session.act({ on: "plan", body: { do: "buy", id } }), { ok: true });
  // At once, without another frame: on one screen the game stands still while the panel is open.
  const g = session.view().goal!;
  assert.equal(g.name, gunName);
  assert.equal(g.mu, session.view().state!.ship!.balance);
  assert.equal(`${(g.mu - g.cost).toLocaleString("en-US")} left`, offer().purse);
  assert.match(sayGoal(g, 0, []), /you can pay for it now/);
  assert.deepEqual(session.act({ on: "plan", body: { do: "buy", id: "" } }), { ok: true });
  assert.equal(session.view().goal ?? null, null);
  // Marked again and bought: gone from sight, but C (Cancel) gives the money back and the goal with it.
  session.act({ on: "plan", body: { do: "buy", id } });
  press("Up");
  assert.ok(session.view().goal);
  while (offer().title !== gunName) press("Down");
  press("A");
  assert.ok(session.view().state!.ship!.weapons.includes(gunName));
  assert.equal(session.view().goal ?? null, null);
  press("C");
  assert.ok(!session.view().state!.ship!.weapons.includes(gunName));
  assert.equal(session.view().goal?.name, gunName);
  // Bought for good: the list is closed with it aboard, and the mark has ended.
  const before = m.snapshot();
  const aboard = () => session.view().state!.ship!.weapons.includes(gunName);
  for (let n = 0; n < 20 && !aboard(); n++) press(session.view().state!.choice && offer().title !== gunName ? "Down" : "A");
  assert.ok(aboard());
  press("B");
  press("B");
  assert.equal(session.campaign().plan!.buy, undefined);
  // Back in time to before that: it stands again.
  m.restore(before);
  session.hook({ frame: m.frame, kind: "jump", fields: {}, data: new Uint8Array(0) });
  run(0, 40);
  assert.equal(session.view().goal?.name, gunName);
});
