// The status bar right across the lower edge of the wide picture: where every column of the
// console's own bar goes, at every width, and then in the running game. The first part needs no
// ROM; the second is skipped without one. Spoilers: a room is named and reached through the
// game's own room selector.

import { test } from "node:test";
import assert from "node:assert/strict";
import { wideRenderer, type WideRenderer } from "../../../wideview/render.ts";
import { BAR_LINES, PIECES, StatusBar } from "../bar.ts";
import { wideView } from "../wideview.ts";
import { inRoom, releases, run } from "./twin.ts";

const GROUND = 7;
/** A colour of its own for each pixel of the console's bar and the empty lines under it. */
const mark = (x: number, y: number) => 1000 + y * 320 + x;
const column = (colour: number) => (colour - 1000) % 320;
const line = (colour: number) => Math.floor((colour - 1000) / 320);

/** A picture as the renderer leaves it, the console's bar in the lower left corner of what is shown, laid out again. */
function laid(width: number, lines = BAR_LINES, cutX = 0, cutY = 0) {
  const outWidth = width + 2 * cutX;
  const outHeight = lines + 20 + cutY;
  const pixels = new Uint32Array(outWidth * outHeight).fill(GROUND);
  const top = outHeight - cutY - lines;
  for (let y = 0; y < lines; y++) for (let x = 0; x < 320; x++) pixels[(top + y) * outWidth + cutX + x] = mark(x, y);
  const seenWidth = cutX ? width : Infinity;
  const seenHeight = cutY ? outHeight - 2 * cutY : Infinity;
  new StatusBar().draw({ pixels, outWidth, outHeight, seenWidth, seenHeight } as unknown as WideRenderer, lines);
  const row = (y: number) => Array.from(pixels.subarray((top + y) * outWidth + cutX, (top + y) * outWidth + cutX + width));
  return { pixels, outWidth, top, row };
}

const WIDTHS = [...Array.from({ length: 720 - 322 + 1 }, (_, i) => 322 + i), 960];

test("whole borders, whole pieces and even gaps at every width", () => {
  for (const width of WIDTHS) {
    const { pixels, outWidth, top, row } = laid(width);
    const where = `${width} wide`;
    assert.ok(
      pixels.subarray(0, top * outWidth).every((p) => p === GROUND),
      `${where}: above the bar`,
    );
    for (const y of [0, 1, 2, 3, 4, 27, 28, 29, 30, 31]) {
      const border = row(y);
      assert.ok(
        border.every((p) => line(p) === y && column(p) < 16),
        `${where}: border line ${y}`,
      );
      // 0 to 15 over and over; an odd pixel repeats the last column once.
      let twice = 0;
      border.forEach((p, x) => {
        const before = x === 0 ? 15 : column(border[x - 1]);
        if (x > 0 && column(p) === 15 && before === 15) assert.equal(++twice, 1, `${where}: column ${x} of the border`);
        else {
          assert.equal(column(p), (before + 1) % 16, `${where}: column ${x} of the border`);
          twice = 0;
        }
      });
      assert.equal(column(border.at(-1)!), 15, `${where}: the border's last repeat`);
    }
    const text = row(12);
    const at = PIECES.map(([, , from, to]) => {
      const x = text.indexOf(mark(from, 12));
      for (let c = from; c < to; c++) assert.equal(text[x + c - from], mark(c, 12), `${where}: column ${c}`);
      return [x, x + to - from];
    });
    assert.deepEqual([at[0][0], width - at[3][1]], [PIECES[0][2], 320 - PIECES[3][3]], `${where}: the outer two`);
    const gaps = [1, 2, 3].map((i) => at[i][0] - at[i - 1][1]);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `${where}: gaps ${gaps}`);
  }
});

test("the bar follows what a zoom too big for the screen shows, and keeps the empty lines of 50 Hz under it", () => {
  const whole = laid(426, 48);
  const cut = laid(426, 48, 17, 9);
  for (let y = 0; y < 48; y++) assert.deepEqual(cut.row(y), whole.row(y), `line ${y}`);
  for (let y = BAR_LINES; y < 48; y++)
    assert.ok(
      whole.row(y).every((p) => p === mark(0, y)),
      `empty line ${y}`,
    );
});

const found = releases();
if (found.length === 0) test("the status bar in the game", { skip: "no verified Castle of Illusion ROM found" }, () => {});

for (const release of found)
  for (const pal of [false, true]) {
    const lines = pal ? 48 : 32;
    const wide = (viewWidth: number, edges = true, across = true) => {
      const game = inRoom(release, 9, pal);
      const view = wideView(game);
      view.viewWidth = viewWidth;
      view.viewHeight = 270;
      view.panelsAtEdges = edges;
      view.barAcross = across;
      return { game, view };
    };

    test(`${release.name}, ${pal ? 50 : 60} Hz: only the bar's lines change, the game never notices, and the bar is right at once after a loaded state`, () => {
      const plain = inRoom(release, 9, pal);
      const [halves, bar, middle] = [wide(480, true, false), wide(480), wide(480, false)];
      let checked = 0;
      const step = (f: number) => {
        const buttons = f < 50 ? "" : "Right";
        run(plain, 1, buttons);
        for (const { game, view } of [halves, bar, middle]) {
          view.beforeFrame();
          run(game, 1, buttons);
          assert.equal(Buffer.compare(game.ram, plain.ram), 0, `frame ${f}: work RAM differs`);
        }
        const [a, b, m] = [halves, bar, middle].map(({ game }) => wideRenderer(game)!);
        assert.equal(b.mapDrawn, a.mapDrawn, `frame ${f}`);
        if (!b.mapDrawn) return assert.deepEqual(b.pixels, a.pixels, `frame ${f}: the console's own size`);
        const top = (b.outHeight - lines) * b.outWidth;
        assert.deepEqual(b.pixels.subarray(0, top), a.pixels.subarray(0, top), `frame ${f}: above the bar`);
        // The bar the console drew, laid out by the same rule as above.
        const own = wideRenderer(plain)!.pixels;
        laid(b.outWidth, lines)
          .pixels.subarray(20 * b.outWidth)
          .forEach((p, i) => {
            if (b.pixels[top + i] !== own[(192 + line(p)) * 320 + column(p)])
              assert.fail(`frame ${f}: line ${Math.floor(i / b.outWidth)}, column ${i % b.outWidth}`);
          });
        // "In the middle" is the console's own strip.
        for (let y = 192; y < 192 + lines; y++) {
          const at = (m.top + y) * m.outWidth + m.left;
          assert.deepEqual(m.pixels.subarray(at, at + 320), own.subarray(y * 320, (y + 1) * 320), `frame ${f}, in the middle: line ${y}`);
        }
        checked++;
      };
      for (let f = 0; f < 80; f++) step(f);
      const state = bar.game.snapshot();
      for (let f = 80; f < 120; f++) step(f);
      for (const { game } of [{ game: plain }, halves, bar, middle]) game.restore(state);
      const before = checked;
      step(80);
      assert.equal(checked, before + 1, "wide on the first frame after a loaded state");
      assert.ok(checked > 60, `${checked} wide frames`);
    });

    test(`${release.name}, ${pal ? 50 : 60} Hz: one column more than the console's picture leaves the bar whole`, () => {
      const plain = inRoom(release, 9, pal);
      const { game, view } = wide(321);
      for (let f = 0; f < 70; f++) {
        view.beforeFrame();
        run(game, 1);
        run(plain, 1);
      }
      const r = wideRenderer(game)!;
      const own = wideRenderer(plain)!.pixels;
      assert.ok(r.mapDrawn);
      assert.deepEqual([r.outWidth, r.outHeight], [320, 270]);
      const at = (r.top + 192) * 320;
      assert.deepEqual(r.pixels.subarray(at, at + lines * 320), own.subarray(192 * 320, (192 + lines) * 320));
    });
  }
