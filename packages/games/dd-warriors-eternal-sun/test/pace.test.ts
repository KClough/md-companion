// Warriors of the Eternal Sun at the player's fast speeds: events reach the page a few frames at a time,
// while the panel is looked at only some 16 times a second, which is every 64 frames of play at 16x.
// The app closed at any moment then still keeps the map. By buttons from power-on; needs a ROM in the library.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { kingAndLaboratory, toHall } from "../bot/castle.ts";
import { MapBook } from "../companion.ts";
import { whereIs } from "../places.ts";
import { Live, found } from "./live.ts";
import type { Presses } from "./live.ts";

const skip = found ? false : "no ROM found";
const flat = (presses: Presses) => presses.flatMap(([n, b]) => new Array<string>(n).fill(b));

const lineOf = ({ record }: MapBook) => ({
  cells: [...record.line.places].flatMap(([k, p]) => [...p.walked].map((c) => `${k} ${c}`)).sort(),
  journal: record.line.events.map((e) => `${e.id} ${e.what}`).sort(),
  partial: record.partial,
});

/** The page as it is at a speed: what was kept, written only when the page has the events or looks. */
class Page {
  readonly live = new Live();
  readonly kept: Record<string, unknown> = {};
  readonly truth = new MapBook({ rom: null, kept: {}, keep() {} });
  private readonly book = new MapBook({
    rom: null,
    kept: {},
    keep: (name, value) => void (this.kept[name] = JSON.parse(JSON.stringify(value))),
  });
  private waiting: HookEvent[] = [];
  private readonly deliver: number;
  private readonly look: number;
  constructor(deliver: number, look: number) {
    [this.deliver, this.look] = [deliver, look];
    const { live } = this;
    live.logic = {
      observe: () => live.views,
      event: (ev) => {
        this.truth.event(ev);
        this.waiting.push(ev);
      },
    };
  }
  frame(button: string): void {
    const { machine } = this.live;
    this.live.press(1, button);
    if (machine.frame % this.deliver) return;
    for (const ev of this.waiting) this.book.event(ev);
    this.waiting = [];
    if (machine.frame % this.look === 0) this.book.observe(machine.ram, machine.frame);
  }
}

test("closed at any moment at 8x and 16x, the map and the journal stay, and the note is as rare as at normal speed", { skip }, () => {
  const count: Record<string, number> = {};
  for (const [speed, deliver, look] of [
    ["1x", 4, 4],
    ["8x", 8, 32],
    ["16x", 16, 64],
  ] as const) {
    const page = new Page(deliver, look);
    for (const b of flat(toHall)) page.frame(b);
    const way = flat(kingAndLaboratory).slice(0, 2600);
    let closed = 0;
    count[speed] = 0;
    way.forEach((b, i) => {
      page.frame(b);
      if (i % 37 !== 36 || !whereIs(page.live.machine.ram)) return;
      const own = lineOf(page.truth);
      const again = new Live({ kept: JSON.parse(JSON.stringify(page.kept)) });
      again.press(5);
      again.restore(page.live.save());
      again.press(24);
      const book = new MapBook({ rom: null, kept: JSON.parse(JSON.stringify(again.kept)), keep() {} });
      const now = lineOf(book);
      closed++;
      if (now.partial) count[speed]++;
      const lost = [...own.cells.filter((c) => !now.cells.includes(c)), ...own.journal.filter((e) => !now.journal.includes(e))];
      assert.ok(lost.length <= (now.partial ? 1 : 0), `${speed}, closed at ${page.live.machine.frame}: lost ${lost}`);
    });
    assert.ok(closed > 50, `${closed} closings`);
  }
  assert.ok(count["16x"] <= count["1x"] + 12 && count["8x"] <= count["1x"] + 8, JSON.stringify(count));
  console.log("note after a closing", JSON.stringify(count));
});
