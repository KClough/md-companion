import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEnd, readStage, word } from "../map.ts";
import { inspectEdges } from "./edges.ts";
import { pair } from "./pair.ts";
import { advance, play, rom } from "./play.ts";

// Made up, to look at the view only: the first stage is swapped for each of the others as it starts. Not a way through the game.
test("The opening of all twelve stages is wide, with the console's picture and memory untouched", { skip: !rom }, () => {
  const { plain, wide, renderer, step } = pair(60);
  let number = 0;
  for (const m of [plain, wide]) {
    m.onExec(0xba4bc, () => {
      m.ram[0x14c5] = number;
    });
  }
  advance(plain, 520);
  const start = plain.snapshot();
  const stats = inspectEdges(wide);
  for (number = 1; number <= 12; number++) {
    plain.restore(start);
    advance(plain, 870);
    wide.restore(plain.snapshot());
    let drawn = 0;
    const before = stats.frames;
    while (plain.frame < 1150) {
      step((i) => (i < 1000 ? play(i) : "Right"));
      if (renderer.mapDrawn) drawn++;
      else assert.equal(drawn, 0, `stage ${number}: sides gone at ${plain.frame}`);
    }
    const stage = readStage(plain.ram, { number: 0, width: 0, blocks: 0, tiles: 0, words: false })!;
    assert.equal(stage.number, number);
    assert.equal(word(plain.ram, 0x14c4), number);
    assert.equal(mapEnd(stage), number < 9 ? 640 : 124);
    assert.ok(drawn > 190, `stage ${number}: wide for ${drawn}`);
    assert.equal(stats.frames - before, drawn);
  }
});
