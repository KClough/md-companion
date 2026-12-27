// This file holds spoilers: it starts from the written route's saved moments.
//
// The optional hints: off until the player turns them on, remembered, a nudge and then the
// answer, closed again in a new frame, and offered only where the frame is more than a fight.
// That each answer works is the written route itself: its steps do what the answers say.
// The two answers of the cage's table and the lever under it are pressed out here.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PanelStore, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import { Pilot } from "../bot/pilot.ts";
import { follow, ON_FROM_CAGE, UPPER_WAY } from "../bot/route.ts";
import { HINTS_KEY, observer } from "../companion/observer.ts";
import { pageLayout, pagePanels } from "../companion/pagepanels.ts";
import { hero, itemSlots, things } from "../memory.ts";
import { copies, power } from "./copies.ts";
import { journey } from "./journey.ts";
import { Part, standIn } from "./standin.ts";

const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const SIZE = { width: 1280, height: 857, mm: 8.13 };

function memoryStore(): { store: PanelStore; held: Map<string, Uint8Array> } {
  const held = new Map<string, Uint8Array>();
  return {
    held,
    store: {
      get: async (key) => held.get(key) ?? null,
      set: async (key, bytes) => void held.set(key, bytes),
      keys: async (prefix) => [...held.keys()].filter((key) => key.startsWith(prefix)).sort(),
    },
  };
}

test("hints: off at first, a nudge and then the answer, shut again in a new frame, and remembered", async (t) => {
  const found = copies();
  if (found.length === 0) return t.skip("no Comix Zone ROM here");
  standIn(t);
  for (const copy of found) {
    const { states } = journey(copy);
    const machine = power(copy);
    const at = (step: string): Uint8Array => {
      const state = states.get(step);
      assert.ok(state, `${copy.name}: the route reached the end of step ${step}, so its answer works`);
      machine.restore(decodeState(state) as ReturnType<Genesis["snapshot"]>);
      return machine.ram;
    };
    const { store, held } = memoryStore();
    const companion = observer(copy.rom, store, 1);
    await settle();
    assert.ok(companion.act);
    const see = (step: string) => {
      companion.take(machine.frame, at(step), []);
      return companion.views().hints;
    };
    // Off: frames are told apart, but no word is given away, whatever is pressed.
    assert.deepEqual(
      see("2"),
      { on: false, offered: false, opened: 0, nudge: "", answer: "" },
      `${copy.name}: the first frame has no hint`,
    );
    assert.deepEqual(
      see("3"),
      { on: false, offered: false, opened: 0, nudge: "", answer: "" },
      `${copy.name}: a frame that is only a fight has none`,
    );
    assert.deepEqual(see("4"), { on: false, offered: true, opened: 0, nudge: "", answer: "" }, `${copy.name}: the burning drum`);
    companion.act({ hint: "more" });
    assert.equal(companion.views().hints.opened, 0, `${copy.name}: nothing opens while the switch is off`);
    assert.equal(held.has(HINTS_KEY), false);
    // On: one press the nudge, a second the answer, a third shuts it.
    companion.act({ hints: true });
    assert.deepEqual([...(held.get(HINTS_KEY) ?? [])], [1], `${copy.name}: the switch is kept`);
    assert.deepEqual(companion.views().hints, { on: true, offered: true, opened: 0, nudge: "", answer: "" });
    companion.act({ hint: "more" });
    assert.deepEqual(companion.views().hints, {
      on: true,
      offered: true,
      opened: 1,
      nudge: "Don't jump it. The flame will burn you.",
      answer: "",
    });
    companion.act({ hint: "more" });
    assert.equal(companion.views().hints.answer, "Stand to its left. Press right and attack together to barge it away.");
    // The drum is gone: the next thing in the same frame has its own hint, shut.
    assert.deepEqual(see("5"), { on: true, offered: true, opened: 0, nudge: "", answer: "" }, `${copy.name}: the manhole, shut`);
    companion.act({ hint: "more" });
    companion.act({ hint: "more" });
    assert.deepEqual(
      [companion.views().hints.nudge, companion.views().hints.answer],
      ["The cover comes off.", "Crouch and hit it until it breaks. Then stand on the hole and press down."],
    );
    companion.act({ hint: "more" });
    assert.equal(companion.views().hints.opened, 0, `${copy.name}: a third press shuts it`);
    // A new frame starts shut; the cage has a hint while it stands and none once it is broken.
    companion.act({ hint: "more" });
    assert.deepEqual(see("8"), { on: true, offered: true, opened: 0, nudge: "", answer: "" }, `${copy.name}: the cage, shut`);
    companion.act({ hint: "more" });
    assert.equal(companion.views().hints.nudge, "The cage breaks.");
    // The cage is broken: the table it stood on is the next thing, shut.
    assert.deepEqual(see("9"), { on: true, offered: true, opened: 0, nudge: "", answer: "" }, `${copy.name}: the table`);
    companion.act({ hint: "more" });
    companion.act({ hint: "more" });
    assert.deepEqual(
      [companion.views().hints.nudge, companion.views().hints.answer],
      ["The table is the way down.", "Jump onto it. Press down again and again until it drops through the floor."],
    );
    // And the answer works, by button presses from where the route ends: with three full slots, and
    // with one free, when the first press takes the rat off the table instead.
    for (const free of [false, true]) {
      at("9");
      const press = (buttons: string, frames: number) => {
        for (let f = 0; f < frames; f++) {
          machine.setButtons(0, buttons ? buttonMask(buttons) : 0);
          machine.runFrame();
        }
      };
      if (free) {
        press("X", 6);
        press("", 120);
      }
      press("Left+B", 14);
      press("Left", 30);
      press("", 20);
      const feet = () => hero(machine.ram)?.y ?? 0;
      assert.ok(feet() < 340, `${copy.name}: on the table at ${feet()}`);
      let presses = 0;
      while (feet() < 500 && presses < 8) {
        press("Down", 12);
        press("", 70);
        presses++;
      }
      assert.ok(feet() > 500 && presses <= 6, `${copy.name}: through the floor after ${presses} presses, feet at ${feet()}`);
      assert.equal(
        itemSlots(machine.ram)[0],
        free ? 0x000b : 0x3004,
        `${copy.name}: ${free ? "the rat is in the free slot" : "the slots are as they were"}`,
      );
      // The room below: a lever on the left wall opens the hatch in the floor.
      const lever = () => things(machine.ram).find((thing) => thing.kind === 0x4000);
      const across = () => hero(machine.ram)?.x ?? 0;
      // The room's things come in a moment after the fall.
      for (let f = 0; f < 300 && !lever(); f++) press("", 1);
      const pull = lever();
      assert.ok(pull, `${copy.name}: the lever`);
      if (free) {
        // The rat is carried: the hint is offered, shut, and the hero pulls the lever as its answer says.
        assert.equal(pull.move, 0, `${copy.name}: the lever, not yet pulled`);
        companion.take(machine.frame, machine.ram, []);
        assert.equal(companion.views().card.items[0].name, "Rat");
        assert.deepEqual(
          companion.views().hints,
          { on: true, offered: true, opened: 0, nudge: "", answer: "" },
          `${copy.name}: the hatch, shut`,
        );
        companion.act?.({ hint: "more" });
        companion.act?.({ hint: "more" });
        assert.deepEqual(
          [companion.views().hints.nudge, companion.views().hints.answer],
          ["The lever opens the hatch.", "Stand under the lever, jump and attack to pull it. Then step onto the hatch."],
        );
        for (let f = 0; f < 200 && across() > pull.x; f++) press("Left", 1);
        press("", 10);
        press("B", 4);
        press("", 6);
        press("A", 6);
        press("", 90);
      } else {
        // The rat is loose: he pulls it himself while the hero stands still, and no hint is left to give.
        for (let f = 0; f < 400 && lever()?.move !== 1; f++) press("", 1);
        companion.take(machine.frame, machine.ram, []);
        assert.equal(companion.views().hints.offered, false, `${copy.name}: the rat has pulled the lever`);
      }
      assert.equal(lever()?.move, 1, `${copy.name}: the lever is pulled, ${free ? "by a jumping hit" : "by the rat"}`);
      assert.ok(feet() < 600, `${copy.name}: still on the wooden floor`);
      const hatch = things(machine.ram).find((thing) => thing.kind === 0x100b);
      assert.ok(hatch, `${copy.name}: the hatch`);
      for (let f = 0; f < 200 && across() < hatch.x && feet() < 600; f++) press("Right", 1);
      press("", 90);
      assert.ok(feet() > 700, `${copy.name}: down through the open hatch, feet at ${feet()}`);
      companion.take(machine.frame, machine.ram, []);
      assert.equal(companion.views().hints.offered, false, `${copy.name}: no hint in the bottom room while its drums stand`);
    }
    // The page's lower way on, as the route writes it: each answer below is one of its steps,
    // done here by the pilot's presses from the end of step 9.
    at("9");
    const kept = new Map<string, Uint8Array>();
    const went = follow(machine, ON_FROM_CAGE, {
      pilot: new Pilot(machine),
      onStep: (result) => void kept.set(result.step, encodeState(machine.snapshot())),
    });
    assert.deepEqual(
      went.map((result) => `${result.step} ${result.ok}`),
      ON_FROM_CAGE.map((step) => `${step.step} true`),
      `${copy.name}: ${went.map((result) => `${result.step}: ${result.note}`).join("; ")}`,
    );
    const words = (step: string, wait = 0): string => {
      const state = kept.get(step);
      assert.ok(state);
      machine.restore(decodeState(state) as ReturnType<Genesis["snapshot"]>);
      // The creature comes out of the door a moment after the drums break.
      for (let f = 0; f < wait && !things(machine.ram).some((thing) => thing.kind === 0x0005); f++) {
        machine.setButtons(0, 0);
        machine.runFrame();
      }
      companion.take(machine.frame, machine.ram, []);
      if (!companion.views().hints.offered) return "";
      assert.equal(companion.views().hints.opened, 0, `${copy.name}: after step ${step} the hint starts shut`);
      companion.act?.({ hint: "more" });
      companion.act?.({ hint: "more" });
      const { nudge, answer } = companion.views().hints;
      companion.act?.({ hint: "more" });
      return `${nudge} / ${answer}`;
    };
    assert.equal(
      words("13", 600),
      "Punches won't reach it. / Stand a step back from the door. Press up and attack together until it drops.",
    );
    assert.equal(words("14"), "", `${copy.name}: the door is free`);
    assert.equal(words("15"), "", `${copy.name}: the fifth frame is only a fight`);
    assert.equal(words("17"), "The crate can be pushed. / Walk into it until it stands under the switch. Jump onto it and attack.");
    assert.equal(words("18"), "", `${copy.name}: the hatch is open`);
    assert.equal(
      words("19"),
      "Don't jump them. The flames will burn you. / Stand to the left of each. Press right and attack together to barge it away.",
    );
    assert.equal(words("20"), "The grate breaks. / Stand on its left and punch until it's gone.");
    assert.equal(words("21"), "", `${copy.name}: the grate is gone`);
    assert.equal(words("22"), "", `${copy.name}: the page's last frame has no hint (its pit is not worked out)`);
    // The upper way of the split, from the end of step 3, the same way.
    at("3");
    const up = follow(machine, UPPER_WAY, {
      pilot: new Pilot(machine),
      onStep: (result) => void kept.set(result.step, encodeState(machine.snapshot())),
    });
    assert.deepEqual(
      up.map((result) => `${result.step} ${result.ok}`),
      UPPER_WAY.map((step) => `${step.step} true`),
      `${copy.name}: ${up.map((result) => `${result.step}: ${result.note}`).join("; ")}`,
    );
    assert.equal(words("U1"), "", `${copy.name}: the eighth frame's drums are plain`);
    assert.equal(words("U3"), "The cage breaks. / Stand on its right and punch until it's gone.");
    assert.equal(words("U4"), "The cover comes off. / Crouch and hit it until it breaks. Then stand on the hole and press down.");
    assert.equal(words("U5"), "With full slots, down only swaps items. / Use up an item. Then press down twice on the hole.");
    assert.equal(words("U6"), "", `${copy.name}: the tenth frame is only a fight`);
    assert.equal(words("U8"), "", `${copy.name}: the fifth frame, where the two ways meet`);
    see("9");

    // The panel: a switch that says what it is, and the Hint button only where there is a hint.
    const asked: unknown[] = [];
    const tools: PanelTools = { store, act: (action) => asked.push(action), redraw: () => {}, show: () => {} };
    const root = new Part("div");
    const draw = () => pagePanels.panels[0].draw(root as unknown as HTMLElement, companion.views(), SIZE, tools);
    const box = (part: Part) => ["left", "top", "width", "height"].map((side) => Number.parseInt(part.style[side], 10));
    see("8");
    draw();
    const toggle = root.querySelector(".sw");
    const hint = root.querySelector(".hint");
    assert.ok(toggle && hint);
    assert.deepEqual([toggle.textContent, toggle.hidden, hint.hidden, hint.textContent], ["Hints | On", false, false, "Hint"], copy.name);
    const layout = pageLayout(SIZE, true);
    assert.ok(layout.toggle && layout.hint);
    assert.deepEqual(box(hint), [
      Math.round(layout.hint.x),
      Math.round(layout.hint.y),
      Math.floor(layout.hint.w),
      Math.floor(layout.hint.h),
    ]);
    for (const part of [toggle, hint, ...root.all(".slot")]) {
      const [left, top, width, height] = box(part);
      assert.ok(
        left >= layout.sheet.x + layout.sheet.w && left + width <= SIZE.width && top + height <= SIZE.height && height >= 97,
        `${copy.name}: ${box(part)} whole and big enough to tap`,
      );
    }
    hint.click();
    toggle.click();
    assert.deepEqual(asked, [{ hint: "more" }, { hints: false }]);
    companion.act({ hint: "more" });
    companion.act({ hint: "more" });
    draw();
    assert.equal(hint.textContent, "The cage breaks. | Stand on its right and punch until it's gone.", copy.name);
    assert.ok(Number.parseFloat(hint.style.fontSize) >= 3.7 * SIZE.mm, `${copy.name}: the hint's letters ${hint.style.fontSize}`);
    assert.equal(root.all(".ln").filter((line) => !line.hidden).length, 0, "the hint has the lines' room");
    // Switched off: the button goes, the words of the page come back, and it stays off next time.
    companion.act({ hints: false });
    draw();
    assert.deepEqual([toggle.textContent, hint.hidden], ["Hints | Off", true], copy.name);
    assert.ok(root.all(".ln").filter((line) => !line.hidden).length >= 3);
    toggle.click();
    assert.deepEqual(asked.at(-1), { hints: true });
    assert.deepEqual([...(held.get(HINTS_KEY) ?? [])], [0]);
    companion.act({ hints: true });
    const again = observer(copy.rom, store, 2);
    await settle();
    again.take(machine.frame, at("4"), []);
    assert.deepEqual(
      again.views().hints,
      { on: true, offered: true, opened: 0, nudge: "", answer: "" },
      `${copy.name}: remembered, and shut`,
    );
  }
});
