// Every round of each release, from the game's own round select: a longer check. Run directly with Node from the
// project root. Imported by the tests, which look at a few rounds.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { BACK, FRONT, word } from "../map.ts";
import { east, inPlay, nextRound, pair, power, roundSelect, unlike, wander, west } from "./play.ts";

/** Rounds in which a big enemy is drawn on the front plane, or the scene is built on the planes themselves. */
const ON_THE_PLANE = new Set([8, 11, 14, 19]);

/** The theatre: its audience moves on the far plane. */
const THEATRE = 11;
/**
 * Snow falls here. For its first frame a new flake can have a place past the chip's nine bits. The console shows it
 * inside the picture all the same, the bigger picture a frame later: one flake, of twelve pixels at most.
 */
const THE_SLOPE = 12;

/** Something other than one colour is on the console's picture. */
const lit = (pixels: Uint32Array): boolean => pixels.some((c) => c !== pixels[0]);

/** Starts a round and walks about in it with the view on and off side by side. */
export function checkRound(path: string, select: MachineState, round: number, frames: number) {
  const p = pair(path, undefined, 480, 270);
  p.rules.panelsAtEdges = false;
  p.both(select);
  const from = p.plain.frame;
  const { ram, vdp } = p.wide;
  let started = 0;
  let shown = 0;
  let cells = 0;
  let pieces = 0;
  let beside = 0;
  let off = 0;
  let flakes = 0;
  for (let i = 0; i < 1500 && started < frames; i++) {
    const x = word(ram, FRONT + 0x20);
    const y = word(ram, FRONT + 0x24);
    const far = word(ram, BACK + 0x24);
    const was = [x, y];
    flakes += p.step(started ? wander(i) : p.plain.frame < from + 5 ? "Start" : "", round === THE_SLOPE ? 12 : 0);
    if (!inPlay(p.plain)) {
      if (started) break;
      continue;
    }
    started++;
    assert.equal(p.renderer.outWidth, 480, `round ${round}: the size at ${i}`);
    assert.equal(p.renderer.outHeight, 270);
    beside += p.rules.extraCount;
    // The chip's sprite list against the one worked out: every piece, every field.
    const table = (vdp.reg[5] & 0x7e) << 9;
    let same = 0;
    let count = 0;
    for (; count < 80 && p.rules.spriteSet[count]; count++) {
      const at = table + count * 8;
      const e = p.rules.spriteEntry.subarray(count * 4, count * 4 + 4);
      const nine = (e[0] + 128) & 511 || 1;
      const listed = word(vdp.vram, at + 6) & 511;
      if (
        (word(vdp.vram, at) & 1023) === ((e[1] + 128) & 1023) &&
        (vdp.vram[at + 2] & 15) === e[2] &&
        word(vdp.vram, at + 4) === (e[3] & 0xffff) &&
        (listed === nine || listed === ((e[0] + 128) & 511))
      )
        same++;
    }
    // A frame the game had no time for shows the list before.
    if (same === count) pieces += count;
    else off++;
    // Round 6-2 begins by loading another room while the screen is black.
    if (!lit(p.plain.renderer!.pixels)) continue;
    shown++;
    const [front, back] = unlike(p.wide, was[0], was[1], far);
    if (round !== THEATRE) assert.equal(back, 0, `round ${round}: the far layer at ${i}`);
    // A column or a row on its way to the chip.
    if (!ON_THE_PLANE.has(round)) assert.ok(front <= 64 * 4, `round ${round}: ${front} cells of the front layer at ${i}`);
    if (front === 0) cells++;
  }
  assert.ok(flakes < started, `round ${round}: ${flakes} pixels of snow`);
  assert.ok(started > 60, `round ${round} was entered`);
  assert.ok(pieces > started * 6 && off <= started * 0.05, `round ${round}: the sprite list, ${off} of ${started} frames off`);
  if (!ON_THE_PLANE.has(round))
    assert.ok(shown > 60 && cells > shown * 0.9, `round ${round}: ${cells} of ${shown} frames alike in every cell`);
  return { round, frames: started, shown, alike: cells, pieces, beside, off, flakes };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const only = process.argv[2];
  for (const [name, path] of [
    ["west", west],
    ["east", east],
  ] as const) {
    if (!path || (only && only !== name)) continue;
    const m = power(path);
    roundSelect(m);
    for (let round = 0; round < 21; round++) {
      if (round) nextRound(m);
      if (process.argv[3] && !process.argv[3].split(",").includes(String(round))) continue;
      console.log(name, JSON.stringify(checkRound(path, m.snapshot(), round, Number(process.argv[4] ?? 600))));
    }
  }
}
