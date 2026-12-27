import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { LAYERS, word } from "../map.ts";
import { FarPieces, RESTING } from "../sprites.ts";
import { power, rom, toDay, walk } from "./play.ts";

interface Piece {
  x: number;
  y: number;
  /** Its size, flips, colours and pixels. */
  look: string;
}

/** The pieces beside the picture, by their place on the level and the very pixels of their tiles. */
function pieces(m: Genesis, far: FarPieces): Piece[] {
  const layer = word(m.ram, 0xbe5e);
  assert.ok(LAYERS.includes(layer));
  const cameraX = word(m.ram, layer + 0x2a);
  const cameraY = word(m.ram, layer + 0x2e);
  const out: Piece[] = [];
  for (let i = 0; i < far.count; i++) {
    const [x, y, size, attr] = far.entries.subarray(i * 4, i * 4 + 4);
    const tiles = (((size >> 2) & 3) + 1) * ((size & 3) + 1);
    const bank = size & 0x100 ? far.tiles : m.vdp.vram;
    const from = (attr & 2047) * 32;
    const ink = Buffer.from(bank.subarray(from, from + tiles * 32)).toString("base64");
    out.push({ x: x + cameraX, y: y + cameraY, look: [size & 15, (attr >> 11) & 31, ink].join() });
  }
  return out;
}

test("A thing that waits stands there before the game starts it, and is the same once it has", { skip: !rom }, () => {
  let same = 0;
  let total = 0;
  const kinds = new Set<number>();
  for (const day of [2, 3, 4, 7, 8, 11]) {
    const m = power(60);
    toDay(m, day, 60);
    const far = new FarPieces(m);
    far.left = far.right = 120;
    let started: number[] = [];
    // The game's own loop, about to call the routine that makes entry D0 of a list.
    m.onExec(0x6bed2, (g) => started.push(g.cpu.r[0]));
    let before: Piece[] = [];
    for (let f = 0; f < 700; f++) {
      m.setButtons(0, buttonMask(f < 60 ? "" : walk(f)));
      far.step();
      const now = pieces(m, far);
      const list = started;
      started = [];
      m.runFrame();
      if (m.ram[0xe87d] < 3) break;
      if (started.length === 0 && list.length === 0) before = now;
      if (list.length === 0) continue;
      far.step();
      const after = pieces(m, far);
      for (const at of list) {
        const kind = word(rom!, at + 8) * 65536 + word(rom!, at + 10);
        if (!RESTING.has(kind)) continue;
        const [x0, y0, x1, y1] = [0, 2, 4, 6].map((o) => word(rom!, at + o));
        const old = before.filter((p) => p.x > x0 - 24 && p.x < x1 + 8 && p.y > y0 - 24 && p.y < y1 + 8);
        if (old.length < 2) continue;
        total++;
        kinds.add(kind);
        // The camera words may be a frame ahead of the list, and a screen leans towards the player as it wakes.
        const still = old.filter((p) => after.some((q) => q.look === p.look && Math.abs(q.x - p.x) < 9 && Math.abs(q.y - p.y) < 9));
        if (still.length * 2 >= old.length) same++;
      }
      before = now;
    }
  }
  assert.ok(total >= 6, "things met: " + total);
  assert.ok(kinds.size >= 3, "kinds met: " + [...kinds].map((k) => k.toString(16)));
  assert.ok(same >= total - 1, same + " of " + total + " stayed as they were");
});

test("No piece beside the picture is one the game shows itself", { skip: !rom }, () => {
  for (const day of [1, 8, 15]) {
    const m = power(60);
    toDay(m, day, 60);
    const far = new FarPieces(m);
    far.left = far.right = 120;
    let met = 0;
    for (let f = 0; f < 400; f++) {
      m.setButtons(0, buttonMask(f < 60 ? "" : walk(f)));
      far.step();
      m.runFrame();
      const { vram } = m.vdp;
      const own = new Set<string>();
      for (let n = 0, i = 0; n < 80; n++) {
        const at = 0x4800 + i * 8;
        own.add([word(vram, at + 6) - 128, word(vram, at) - 128, vram[at + 2] & 15, word(vram, at + 4)].join());
        i = vram[at + 3] & 127;
        if (i === 0) break;
      }
      for (let i = 0; i < far.count; i++) {
        const [x, y, size, attr] = far.entries.subarray(i * 4, i * 4 + 4);
        met++;
        assert.ok(x <= -32 || x >= 320, "beside the picture");
        assert.ok(size & 0x100 || !own.has([x, y, size & 15, attr & 0xffff].join()), "twice at frame " + m.frame);
      }
    }
    assert.ok(met > 100, "pieces met on day " + (day + 1) + ": " + met);
  }
});
